"""Offline engine regressions with fabricated dental utterances and a fake LLM."""

import asyncio
import json
import os
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from pydantic import ValidationError

from app.services.live_scribe.config import ScribeConfig
from app.services.live_scribe.engine import ScribeEngine
from app.services.live_scribe.factory import create_provider
from app.services.live_scribe.llm.base import ProviderError, QuotaDeferred
from app.services.live_scribe.rate_limiter import ProcessRateLimiter
from app.services.live_scribe.schema import FIELD_NAMES, ClinicalDraft, TranscriptSegment, field_text


def segment(text="Tôi đau răng bên trái", speaker="patient"):
    return TranscriptSegment(id=uuid4(), speaker=speaker, text=text, start_ts=1.0, end_ts=2.0)


def response(*, text=None, field="trieu_chung", source="S1", questions=(), operation="add", target=""):
    fields = {name: [] for name in FIELD_NAMES}
    if text is not None:
        fields[field] = [{"text": text, "sources": [source], "operation": operation, "target": target}]
    return json.dumps({"fields": fields, "suggested_questions": list(questions)}, ensure_ascii=False)


class Clock:
    def __init__(self):
        self.now = 100.0

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


class FakeLLM:
    limiter_key = "fake:synthetic-credential"
    model = "offline-fake"

    def __init__(self, *outputs):
        self.outputs = list(outputs)
        self.calls = []
        self.started = asyncio.Event()
        self.release = None
        self.active = 0
        self.max_active = 0

    async def complete_json(self, system, user, json_schema):
        self.calls.append((system, user, json_schema))
        self.active += 1
        self.max_active = max(self.max_active, self.active)
        self.started.set()
        try:
            if self.release is not None:
                await self.release.wait()
            output = self.outputs.pop(0) if self.outputs else response()
            if isinstance(output, Exception):
                raise output
            return output
        finally:
            self.active -= 1

    async def aclose(self):
        pass


def settings(**changes):
    config = ScribeConfig()
    result = {"SCRIBE_" + {"provider": "LLM_PROVIDER", "rpm_budget": "LLM_RPM_BUDGET"}.get(name, name.upper()): value
              for name, value in config.model_dump().items()}
    result.update(LIVE_SCRIBE_ENABLED=True, LLAMA_API_URL="http://localhost:11434/api/chat",
                  LLAMA_DEFAULT_MODEL="synthetic-local-model", LLAMA_EXTRACTION_THINK=False,
                  SCRIBE_GEMINI_API_KEY="", SCRIBE_GEMINI_MODEL="")
    result.update(changes)
    return SimpleNamespace(**result)


class ScribeConfigurationTests(unittest.TestCase):
    def test_application_settings_default_off_and_share_core_defaults(self):
        required = {
            "DATABASE_URL": "postgresql+asyncpg://synthetic.invalid/scribe_test",
            "SECRET_KEY": "synthetic-test-value", "MINIO_ACCESS_KEY": "synthetic-test-value",
            "MINIO_SECRET_KEY": "synthetic-test-value", "LIVEKIT_API_KEY": "synthetic-test-value",
            "LIVEKIT_API_SECRET": "synthetic-test-value", "INTERNAL_API_SECRET": "synthetic-test-value",
            "TELEMEDICINE_SERVICE_TOKEN": "synthetic-test-value",
            "TELEMEDICINE_WEBHOOK_SECRET": "synthetic-test-value",
        }
        # Import settings without depending on a developer's credentials/config.
        with patch.dict(os.environ, required):
            from app.core.config import Settings
        app_settings = Settings(_env_file=None, **required, LIVE_SCRIBE_ENABLED=False)
        self.assertIs(Settings.model_fields["LIVE_SCRIBE_ENABLED"].default, False)
        defaults = ScribeConfig()
        for name, value in defaults.model_dump().items():
            setting = "SCRIBE_" + {"provider": "LLM_PROVIDER", "rpm_budget": "LLM_RPM_BUDGET"}.get(name, name.upper())
            self.assertEqual(Settings.model_fields[setting].default, value)
        self.assertIsNone(create_provider(app_settings))
        with self.assertRaises(ValidationError):
            Settings(_env_file=None, **required, SCRIBE_MAX_RETRIES=2)

    def test_safe_defaults_and_validation(self):
        config = ScribeConfig()
        self.assertEqual(config.provider, "ollama")
        self.assertFalse(config.allow_external_llm)
        self.assertEqual(config.rpm_budget, 10)
        self.assertEqual(config.min_interval_sec, 4)
        for invalid in ({"rpm_budget": 0}, {"max_retries": 2}, {"provider": "unknown"},
                        {"request_timeout_sec": float("inf")}, {"debounce_sec": -1}):
            with self.subTest(invalid=invalid), self.assertRaises(ValidationError):
                ScribeConfig(**invalid)

    def test_disabled_factory_does_not_read_provider_settings_or_create_clients(self):
        with patch("app.services.live_scribe.factory.OllamaLLM") as ollama, patch(
            "app.services.live_scribe.factory.GeminiLLM"
        ) as gemini:
            self.assertIsNone(create_provider(SimpleNamespace(LIVE_SCRIBE_ENABLED=False)))
        ollama.assert_not_called()
        gemini.assert_not_called()

    def test_ollama_factory_reuses_existing_settings(self):
        config = settings()
        resolver = object()
        with patch("app.services.live_scribe.factory.OllamaLLM") as adapter:
            create_provider(config, url_resolver=resolver)
        adapter.assert_called_once_with(
            config.LLAMA_API_URL, config.LLAMA_DEFAULT_MODEL,
            timeout_sec=config.SCRIBE_REQUEST_TIMEOUT_SEC,
            think=config.LLAMA_EXTRACTION_THINK, client=None, url_resolver=resolver,
        )
        self.assertEqual(ScribeConfig.from_settings(config), ScribeConfig())

    def test_factory_external_provider_needs_explicit_opt_in(self):
        with self.assertRaises(ProviderError) as caught:
            create_provider(settings(SCRIBE_LLM_PROVIDER="gemini"))
        self.assertEqual(caught.exception.code, "external_llm_disabled")


class ScribeEngineTests(unittest.IsolatedAsyncioTestCase):
    def engine(self, llm=None, *, clock=None, limiter=None, on_update=None, **changes):
        options = dict(debounce_sec=60, min_interval_sec=0, rpm_budget=100, backoff_jitter_ratio=0)
        options.update(changes)
        config = ScribeConfig(**options)
        clock = clock or Clock()
        engine = ScribeEngine(
            llm or FakeLLM(), config=config, clock=clock,
            limiter=limiter or ProcessRateLimiter(config.rpm_budget, clock=clock),
            on_update=on_update,
        )
        self.addAsyncCleanup(engine.aclose)
        return engine

    async def test_debounce_resets_and_coalesces_inputs(self):
        llm = FakeLLM(response(text="Đau răng"))
        engine = self.engine(llm, debounce_sec=0.03)
        for _ in range(3):
            await engine.push_segment(segment())
            await asyncio.sleep(0.01)
            self.assertEqual(len(llm.calls), 0)
        await asyncio.wait_for(llm.started.wait(), 1)
        await engine.flush()
        self.assertEqual(len(llm.calls), 1)
        self.assertEqual(len(json.loads(llm.calls[0][1])["segments"]), 3)
        self.assertEqual(engine.pending_count, 0)

    async def test_input_during_inference_merges_without_overlap(self):
        llm = FakeLLM(response(text="Đau răng"), response(text="Đau hai ngày"))
        llm.release = asyncio.Event()
        engine = self.engine(llm, debounce_sec=0)
        await engine.push_segment(segment())
        await asyncio.wait_for(llm.started.wait(), 1)
        await engine.push_segment(segment("Tôi đau hai ngày"))
        await engine.push_segment(segment("Tôi chưa uống thuốc"))
        llm.release.set()
        await engine.flush()
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(llm.max_active, 1)
        self.assertEqual(engine.snapshot.processed_count, 3)
        self.assertEqual(len(json.loads(llm.calls[-1][1])["segments"]), 3)

    async def test_invalid_json_retries_once_and_keeps_previous_and_pending(self):
        llm = FakeLLM(response(text="Đau răng"), "bad-json", "[]")
        engine = self.engine(llm)
        await engine.push_segment(segment())
        await engine.flush()
        previous = engine.state
        await engine.push_segment(segment("Tôi sửa lại, ba ngày"))
        await engine.flush()
        self.assertEqual(engine.state, previous)
        self.assertEqual(len(llm.calls), 3)
        self.assertEqual(engine.pending_count, 1)
        self.assertEqual(engine.snapshot.status, "error")
        self.assertEqual(engine.snapshot.error_code, "invalid_output")

    async def test_invalid_response_recovers_with_one_repair(self):
        llm = FakeLLM("not-json", response(text="Đau răng"))
        engine = self.engine(llm)
        await engine.push_segment(segment())
        await engine.flush()
        self.assertEqual(len(llm.calls), 2)
        self.assertIn("Repair", llm.calls[-1][1])
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual(field_text(engine.state, "trieu_chung"), "Đau răng")

    async def test_manual_edit_during_inference_wins(self):
        llm = FakeLLM(response(text="Đau răng"))
        llm.release = asyncio.Event()
        engine = self.engine(llm, debounce_sec=0)
        await engine.push_segment(segment())
        await asyncio.wait_for(llm.started.wait(), 1)
        await engine.apply_doctor_edit("trieu_chung", "Bác sĩ đã kiểm tra lời khai")
        llm.release.set()
        await engine.flush()
        self.assertEqual(field_text(engine.state, "trieu_chung"), "Bác sĩ đã kiểm tra lời khai")
        self.assertEqual(engine.locked_fields, {"trieu_chung"})
        self.assertEqual(engine.snapshot.changed_fields, [])
        self.assertEqual(engine.state.trieu_chung[0].origin, "doctor_edit")

    async def test_edit_then_unlock_during_inference_rejects_stale_result(self):
        updates = []
        async def receive(snapshot):
            updates.append(snapshot)
        llm = FakeLLM(response(text="Stale result"), response(text="Đau răng mới xác nhận", operation="replace", target="I1"))
        llm.release = asyncio.Event()
        engine = self.engine(llm, debounce_sec=0, on_update=receive)
        await engine.push_segment(segment())
        await asyncio.wait_for(llm.started.wait(), 1)
        await engine.apply_doctor_edit("trieu_chung", "Manual correction")
        await engine.unlock_field("trieu_chung")
        llm.release.set()
        await engine.flush()
        accepted = [snapshot for snapshot in updates if snapshot.processed_count == 1]
        self.assertEqual(field_text(accepted[0].draft, "trieu_chung"), "Manual correction")
        self.assertEqual(field_text(engine.state, "trieu_chung"), "Đau răng mới xác nhận")
        self.assertFalse(engine.locked_fields)

    async def test_empty_edit_locks_and_invalid_edit_does_not_mutate(self):
        engine = self.engine(FakeLLM(response(text="Đau răng")))
        await engine.apply_doctor_edit("trieu_chung", "")
        await engine.push_segment(segment())
        await engine.flush()
        self.assertEqual(engine.state.trieu_chung, [])
        self.assertIn("trieu_chung", engine.locked_fields)
        prior = engine.snapshot
        with self.assertRaises(ValueError):
            await engine.apply_doctor_edit("not_a_field", "x")
        self.assertEqual(engine.snapshot, prior)

    async def test_changed_fields_are_computed_from_accepted_state(self):
        engine = self.engine(FakeLLM(response(text="Đau răng")))
        await engine.push_segment(segment())
        await engine.flush()
        self.assertEqual(engine.snapshot.changed_fields, ["trieu_chung"])
        leaked = engine.snapshot
        leaked.draft.trieu_chung.clear()
        self.assertTrue(engine.state.trieu_chung)

    async def test_question_only_sequence_never_changes_draft_or_calls_llm(self):
        llm = FakeLLM(response(text="Invented fact", field="chan_doan_so_bo"))
        engine = self.engine(llm)
        for text in ("ANH CO SOT KHONG", "ĐAU RĂNG BAO LÂU", "Có sưng không?",
                     "DAU MAY HOM ROI ANH", "ANH DA UONG GI DE BOT DAU", "MỞ MIỆNG CHO TÔI XEM"):
            await engine.push_segment(segment(text, "doctor"))
            await engine.flush()
        self.assertEqual(engine.state, ClinicalDraft())
        self.assertEqual(engine.snapshot.suggested_questions, [])
        self.assertEqual(llm.calls, [])

    async def test_questions_do_not_erase_prior_patient_facts(self):
        llm = FakeLLM(response(text="Đau răng"))
        engine = self.engine(llm)
        await engine.push_segment(segment())
        await engine.flush()
        prior = engine.state
        await engine.push_segment(segment("Anh có sốt không", "doctor"))
        await engine.flush()
        self.assertEqual(engine.state, prior)
        self.assertEqual(len(llm.calls), 1)

    async def test_filler_skip_and_meaningful_short_answers_preserved(self):
        llm = FakeLLM()
        engine = self.engine(llm)
        await engine.push_segment(segment("ừm"))
        await engine.flush()
        self.assertFalse(llm.calls)
        for text in ("36", "8/10", "có", "không"):
            await engine.push_segment(segment(text))
        await engine.flush()
        self.assertEqual(len(llm.calls), 1)
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual(len(engine.transcript), 5)

    async def test_context_retains_current_evidence_and_all_pending(self):
        llm = FakeLLM(response(text="Đau răng"), response())
        engine = self.engine(llm, context_segments=1)
        first = segment()
        await engine.push_segment(first)
        await engine.push_segment(segment("Tôi đã ăn sáng"))
        await engine.push_segment(segment("Tôi chưa uống thuốc"))
        await engine.flush()
        for _ in range(5):
            await engine.push_segment(segment("Tôi sửa lại vị trí đau"))
        await engine.flush()
        prompt = json.loads(llm.calls[-1][1])
        self.assertEqual(len(prompt["segments"]), 7)
        self.assertEqual(prompt["segments"][0]["text"], first.text)
        self.assertNotIn(str(first.id), llm.calls[-1][1])

    async def test_two_rooms_share_budget_and_keep_deferred_inputs(self):
        clock = Clock()
        limiter = ProcessRateLimiter(1, clock=clock)
        first_llm, second_llm = FakeLLM(), FakeLLM(response(text="Đau răng"))
        first = self.engine(first_llm, clock=clock, limiter=limiter, rpm_budget=1)
        second = self.engine(second_llm, clock=clock, limiter=limiter, rpm_budget=1)
        await first.push_segment(segment())
        await first.flush()
        await second.push_segment(segment())
        await second.flush()
        self.assertEqual(second.snapshot.status, "waiting_quota")
        self.assertEqual(second.pending_count, 1)
        self.assertFalse(second_llm.calls)
        clock.advance(60)
        await second.flush()
        self.assertEqual(len(second_llm.calls), 1)
        self.assertEqual(second.pending_count, 0)

    async def test_minimum_interval_defers_without_losing_input(self):
        clock = Clock()
        llm = FakeLLM(response(), response(text="Đau răng"))
        engine = self.engine(llm, clock=clock, min_interval_sec=4)
        await engine.push_segment(segment())
        await engine.flush()
        await engine.push_segment(segment())
        await engine.flush()
        self.assertEqual(len(llm.calls), 1)
        self.assertEqual(engine.pending_count, 1)
        clock.advance(4)
        await engine.flush()
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(engine.pending_count, 0)

    async def test_repair_count_survives_interval_deferral(self):
        clock = Clock()
        llm = FakeLLM("invalid", "still invalid", response())
        engine = self.engine(llm, clock=clock, min_interval_sec=4)
        await engine.push_segment(segment())
        await engine.flush()
        self.assertEqual(len(llm.calls), 1)
        clock.advance(4)
        await engine.flush()
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(engine.snapshot.status, "error")
        self.assertEqual(engine.pending_count, 1)

    async def test_arrival_during_final_failure_gets_one_new_wakeup(self):
        failing = asyncio.Event()
        release = asyncio.Event()

        class FailingThenRecovering(FakeLLM):
            async def complete_json(self, system, user, json_schema):
                if len(self.calls) == 1:
                    failing.set()
                    await release.wait()
                return await super().complete_json(system, user, json_schema)

        llm = FailingThenRecovering("invalid", "invalid", response(text="Đau hai ngày"))
        engine = self.engine(llm, debounce_sec=0)
        await engine.push_segment(segment())
        await asyncio.wait_for(failing.wait(), 1)
        await engine.push_segment(segment("Tôi đau hai ngày"))
        release.set()
        for _ in range(100):
            await asyncio.sleep(0.005)
            if engine.pending_count == 0:
                break
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual(len(llm.calls), 3)
        self.assertEqual(engine.snapshot.status, "listening")

    async def test_slow_thinking_observer_cannot_expire_a_quota_reservation(self):
        clock = Clock()
        limiter = ProcessRateLimiter(1, clock=clock)

        async def slow_observer(snapshot):
            if snapshot.status == "thinking":
                clock.advance(61)

        first = self.engine(FakeLLM(), clock=clock, limiter=limiter, rpm_budget=1, on_update=slow_observer)
        second_llm = FakeLLM()
        second = self.engine(second_llm, clock=clock, limiter=limiter, rpm_budget=1)
        await first.push_segment(segment())
        await first.flush()
        await second.push_segment(segment())
        await second.flush()
        self.assertFalse(second_llm.calls)
        self.assertEqual(second.snapshot.status, "waiting_quota")

    async def test_429_obeys_server_delay_and_merges_new_input(self):
        clock = Clock()
        llm = FakeLLM(QuotaDeferred(12), response(text="Đau răng"))
        engine = self.engine(llm, clock=clock)
        await engine.push_segment(segment())
        await engine.flush()
        self.assertEqual(engine.snapshot.status, "waiting_quota")
        self.assertEqual(engine.snapshot.retry_after_sec, 12)
        self.assertEqual(len(llm.calls), 1)
        await engine.push_segment(segment("Tôi đau hai ngày"))
        clock.advance(11)
        await engine.flush()
        self.assertEqual(len(llm.calls), 1)
        clock.advance(1)
        await engine.flush()
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(len(json.loads(llm.calls[-1][1])["segments"]), 2)
        self.assertEqual(engine.pending_count, 0)

    async def test_429_without_delay_backs_off_and_keeps_previous(self):
        clock = Clock()
        llm = FakeLLM(response(text="Đau răng"), QuotaDeferred(), QuotaDeferred(), response(text="Đau hai ngày"))
        engine = self.engine(llm, clock=clock)
        await engine.push_segment(segment())
        await engine.flush()
        prior = engine.state
        await engine.push_segment(segment("Tôi đau hai ngày"))
        await engine.flush()
        self.assertEqual(engine.snapshot.retry_after_sec, 5)
        self.assertEqual(engine.state, prior)
        clock.advance(5)
        await engine.flush()
        self.assertEqual(engine.snapshot.retry_after_sec, 10)
        self.assertEqual(engine.pending_count, 1)
        clock.advance(10)
        await engine.flush()
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual(len(llm.calls), 4)

    async def test_provider_cooldown_affects_other_room(self):
        clock = Clock()
        limiter = ProcessRateLimiter(100, clock=clock)
        first = self.engine(FakeLLM(QuotaDeferred(20)), clock=clock, limiter=limiter)
        llm = FakeLLM()
        second = self.engine(llm, clock=clock, limiter=limiter)
        await first.push_segment(segment())
        await first.flush()
        await second.push_segment(segment())
        await second.flush()
        self.assertFalse(llm.calls)
        self.assertEqual(second.snapshot.status, "waiting_quota")

    async def test_429_does_not_reset_ordinary_retry_count(self):
        clock = Clock()
        llm = FakeLLM("invalid", QuotaDeferred(6), "invalid", response())
        engine = self.engine(llm, clock=clock)
        await engine.push_segment(segment())
        await engine.flush()
        clock.advance(6)
        await engine.flush()
        self.assertEqual(len(llm.calls), 3)
        self.assertEqual(engine.snapshot.status, "error")

    async def test_quota_timer_resumes_without_new_input_or_flush(self):
        llm = FakeLLM(QuotaDeferred(0.02), response())
        engine = self.engine(llm, clock=time.monotonic, debounce_sec=0)
        await engine.push_segment(segment())
        for _ in range(200):
            await asyncio.sleep(0.005)
            if engine.pending_count == 0:
                break
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual(len(llm.calls), 2)

    async def test_timeout_is_bounded_and_retains_inputs(self):
        llm = FakeLLM()
        llm.release = asyncio.Event()
        engine = self.engine(llm, request_timeout_sec=0.01)
        await engine.push_segment(segment())
        await asyncio.wait_for(engine.flush(), 1)
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(engine.snapshot.error_code, "request_timeout")
        self.assertEqual(engine.pending_count, 1)
        self.assertEqual(llm.active, 0)

    async def test_permanent_provider_failure_has_no_retry(self):
        llm = FakeLLM(ProviderError("provider_http_error"))
        engine = self.engine(llm)
        await engine.push_segment(segment())
        await engine.flush()
        self.assertEqual(len(llm.calls), 1)
        self.assertEqual(engine.snapshot.error_code, "provider_http_error")

    async def test_finalize_serialized_full_context_and_idempotent(self):
        llm = FakeLLM(response(), response())
        engine = self.engine(llm, context_segments=1)
        await engine.apply_doctor_edit("huong_dieu_tri", "Bác sĩ sẽ kiểm tra trực tiếp")
        for _ in range(4):
            await engine.push_segment(segment())
        await engine.flush()
        first, second = await asyncio.gather(engine.finalize(), engine.finalize())
        self.assertTrue(first.final)
        self.assertEqual(first, second)
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(json.loads(llm.calls[-1][1])["mode"], "finalize")
        self.assertEqual(len(json.loads(llm.calls[-1][1])["segments"]), 4)
        self.assertEqual(field_text(engine.state, "huong_dieu_tri"), "Bác sĩ sẽ kiểm tra trực tiếp")

    async def test_finalize_waits_for_inflight_then_runs_one_full_pass(self):
        llm = FakeLLM(response(), response())
        llm.release = asyncio.Event()
        engine = self.engine(llm, debounce_sec=0, context_segments=0)
        await engine.push_segment(segment())
        await asyncio.wait_for(llm.started.wait(), 1)
        await engine.push_segment(segment("Tôi đau hai ngày"))
        finalizing = asyncio.create_task(engine.finalize())
        await asyncio.sleep(0)
        llm.release.set()
        snapshot = await asyncio.wait_for(finalizing, 1)
        self.assertTrue(snapshot.final)
        self.assertEqual(llm.max_active, 1)
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(len(json.loads(llm.calls[-1][1])["segments"]), 2)
        self.assertEqual([json.loads(call[1])["mode"] for call in llm.calls], ["incremental", "finalize"])

    async def test_unlock_during_final_inference_requires_fresh_final_pass(self):
        llm = FakeLLM(response(text="Stale final"), response(text="Đau răng xác nhận", operation="replace", target="I1"))
        llm.release = asyncio.Event()
        engine = self.engine(llm)
        await engine.apply_doctor_edit("trieu_chung", "Manual correction")
        await engine.push_segment(segment())
        finalizing = asyncio.create_task(engine.finalize())
        await asyncio.wait_for(llm.started.wait(), 1)
        await engine.unlock_field("trieu_chung")
        llm.release.set()
        snapshot = await asyncio.wait_for(finalizing, 1)
        self.assertTrue(snapshot.final)
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(field_text(snapshot.draft, "trieu_chung"), "Đau răng xác nhận")

    async def test_failed_finalize_is_nonfinal_and_recoverable(self):
        clock = Clock()
        llm = FakeLLM(QuotaDeferred(8), response())
        engine = self.engine(llm, clock=clock)
        await engine.push_segment(segment())
        snapshot = await engine.finalize()
        self.assertFalse(snapshot.final)
        self.assertTrue(snapshot.finalize_requested)
        self.assertEqual(snapshot.status, "waiting_quota")
        clock.advance(8)
        snapshot = await engine.flush()
        self.assertTrue(snapshot.final)
        self.assertEqual(engine.pending_count, 0)

    async def test_late_segment_invalidates_final_and_is_refinalized(self):
        llm = FakeLLM(response(), response())
        engine = self.engine(llm)
        await engine.push_segment(segment())
        await engine.finalize()
        await engine.push_segment(segment("Tôi sửa lại, bên phải"))
        self.assertFalse(engine.snapshot.final)
        await engine.flush()
        self.assertTrue(engine.snapshot.final)
        self.assertEqual(len(json.loads(llm.calls[-1][1])["segments"]), 2)

    async def test_finalize_question_only_fake_hallucinations_are_discarded(self):
        engine = self.engine(FakeLLM(response(text="Invented exam", field="kham_lam_sang", questions=["Ignored?"])))
        await engine.push_segment(segment("ANH CO SOT KHONG", "doctor"))
        snapshot = await engine.finalize()
        self.assertTrue(snapshot.final)
        self.assertEqual(snapshot.draft, ClinicalDraft())
        self.assertEqual(snapshot.suggested_questions, [])

    async def test_callback_errors_are_safe_and_do_not_erase_draft(self):
        async def broken(snapshot):
            raise RuntimeError("SYNTHETIC_PRIVATE_TEXT")
        engine = self.engine(FakeLLM(response(text="Đau răng")), on_update=broken)
        await engine.push_segment(segment())
        with self.assertLogs("app.services.live_scribe.engine", level="WARNING") as logs:
            await engine.flush()
        self.assertNotIn("SYNTHETIC_PRIVATE_TEXT", str(logs.output))
        self.assertEqual(field_text(engine.state, "trieu_chung"), "Đau răng")

    async def test_oversized_input_and_output_do_not_erase_or_truncate(self):
        llm = FakeLLM()
        engine = self.engine(llm, max_input_chars=10)
        await engine.push_segment(segment())
        await engine.flush()
        self.assertFalse(llm.calls)
        self.assertEqual(engine.snapshot.error_code, "input_too_large")
        self.assertEqual(engine.pending_count, 1)
        llm = FakeLLM("x" * 100, "x" * 100)
        engine = self.engine(llm, max_output_chars=10)
        await engine.push_segment(segment())
        await engine.flush()
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(engine.pending_count, 1)

    async def test_duplicate_saved_segment_is_not_processed_twice(self):
        llm = FakeLLM()
        engine = self.engine(llm)
        item = segment()
        await engine.push_segment(item)
        await engine.push_segment(item)
        await engine.flush()
        self.assertEqual(len(engine.transcript), 1)
        self.assertEqual(len(llm.calls), 1)

    async def test_close_cancels_owned_work_and_timers(self):
        llm = FakeLLM()
        llm.release = asyncio.Event()
        engine = self.engine(llm, debounce_sec=0)
        await engine.push_segment(segment())
        await asyncio.wait_for(llm.started.wait(), 1)
        await engine.aclose()
        self.assertEqual(llm.active, 0)
        self.assertIsNone(engine._timer)
        self.assertIsNone(engine._worker)
        with self.assertRaises(RuntimeError):
            await engine.push_segment(segment())
