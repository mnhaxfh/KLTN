"""Offline Gemini-only selection, stop behavior, isolation and operation audit."""

import argparse
from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from app.services.live_scribe.config import ScribeConfig
from app.services.live_scribe.grounding import make_aliases
from app.services.live_scribe.llm.base import ProviderError, ProviderUnavailable, QuotaDeferred
from app.services.live_scribe.rate_limiter import ProcessRateLimiter
from app.services.live_scribe.schema import CandidateDraft, ClinicalDraft, DraftItem, FIELD_NAMES, LLMItem
from scripts.live_scribe_evaluation import audit_operations
from scripts.live_scribe_smoke import (
    DEFAULT_FIXTURE, SECOND_FIXTURE, MeteredLimiter, MeteredProvider, QuotaSkip, SmokeRun,
    EvaluationFailure, compare, run,
)
from tests import test_live_scribe_core as helpers


class OperationAuditTests(unittest.TestCase):
    def test_audit_counts_only_accepted_operations_with_original_target_ids(self):
        patient = helpers.segment("Tôi sửa lại và không sốt")
        previous = ClinicalDraft(trieu_chung=[DraftItem(text="Sốt", source_segment_ids=[patient.id])],
                                 tien_su=[DraftItem(text="Thuốc cũ", source_segment_ids=[patient.id])])
        values = {name: [] for name in FIELD_NAMES}
        values["trieu_chung"] = [LLMItem(text="Không sốt", sources=["S1"], operation="replace", target="I1"),
                                 LLMItem(text="Invalid source", sources=["S999"])]
        values["tien_su"] = [LLMItem(text="Rút thuốc", sources=["S1"], operation="remove", target="I2"),
                            LLMItem(text="Thuốc mới", sources=["S1"])]
        operations = audit_operations(CandidateDraft(**values), make_aliases([patient]), previous)
        self.assertEqual([item["operation"] for item in operations], ["replace", "remove", "add"])
        self.assertEqual(operations[0]["before_text"], "Sốt")
        self.assertIsNone(operations[1]["after_text"])
        self.assertEqual(operations[1]["target"], "I2")
        self.assertEqual(audit_operations(CandidateDraft(**values), make_aliases([patient]), previous,
                                         ["trieu_chung", "tien_su"]), [])


class SelectionTests(unittest.IsolatedAsyncioTestCase):
    async def test_gemini_filter_never_contacts_ollama_and_runs_both_fixtures(self):
        config = ScribeConfig(allow_external_llm=True)
        settings = helpers.settings(SCRIBE_GEMINI_API_KEY="fake-key", SCRIBE_GEMINI_MODEL="fake-model")
        with tempfile.TemporaryDirectory() as folder:
            args = argparse.Namespace(provider="gemini", env_file=Path("unused"), output_dir=Path(folder))
            with patch("scripts.live_scribe_smoke.load_settings", return_value=(config, settings)), patch(
                "scripts.live_scribe_smoke.httpx.AsyncClient"
            ) as client, patch("scripts.live_scribe_smoke.run", new_callable=AsyncMock,
                               return_value={"http_429_count": 0, "final": True, "run_error": None}) as replay:
                self.assertEqual(await compare(args), 0)
            client.assert_not_called()
            self.assertEqual([call.args[0].fixture for call in replay.await_args_list], [DEFAULT_FIXTURE, SECOND_FIXTURE])
            self.assertTrue(all(call.kwargs["configured"][0].provider == "gemini" for call in replay.await_args_list))

    async def test_first_failure_stops_remaining_fixture_without_network(self):
        config = ScribeConfig(provider="gemini", allow_external_llm=True)
        settings = helpers.settings(SCRIBE_GEMINI_API_KEY="fake-key", SCRIBE_GEMINI_MODEL="fake-model")
        with tempfile.TemporaryDirectory() as folder:
            args = argparse.Namespace(provider="gemini", env_file=Path("unused"), output_dir=Path(folder))
            with patch("scripts.live_scribe_smoke.load_settings", return_value=(config, settings)), patch(
                "scripts.live_scribe_smoke.run", new_callable=AsyncMock,
                return_value={"http_429_count": 1, "final": False, "run_error": "external_quota_exhausted_skip"},
            ) as replay:
                self.assertEqual(await compare(args), 1)
            self.assertEqual(replay.await_count, 1)
            rows = json.loads((Path(folder) / "comparison.json").read_text(encoding="utf-8"))
            self.assertEqual(rows[1]["http_attempts"], 0)
            self.assertEqual(rows[1]["skipped"], "stopped_after_first_request_failure")


class ReplayTests(unittest.IsolatedAsyncioTestCase):
    engine = helpers.ScribeEngineTests.engine

    async def test_health_deferrals_are_counted_separately_from_quota(self):
        clock = helpers.Clock()
        limiter = MeteredLimiter(ProcessRateLimiter(100, clock=clock))
        llm = helpers.FakeLLM(ProviderUnavailable())
        engine = self.engine(llm, clock=clock, limiter=limiter)
        await engine.push_segment(helpers.segment())
        await engine.flush()
        self.assertEqual(limiter.provider_cooldown_events, 1)
        self.assertEqual(limiter.quota_cooldown_events, 0)
        self.assertEqual(limiter.admission_deferrals, 0)
        self.assertEqual(limiter.acquire(llm.limiter_key).reason, "provider")
        self.assertEqual(limiter.provider_admission_deferrals, 1)

    async def test_first_429_and_503_stop_replay_after_one_real_attempt(self):
        for failure, expected in ((QuotaDeferred(15), QuotaSkip), (ProviderUnavailable(), EvaluationFailure)):
            with self.subTest(failure=type(failure).__name__):
                provider = MeteredProvider(helpers.FakeLLM(failure), ScribeConfig(), stop_on_failure=True)
                limiter = MeteredLimiter(ProcessRateLimiter(100))
                observer = SmokeRun(provider, limiter, stop_on_quota=True, stop_on_failure=True)
                engine = self.engine(provider, limiter=limiter, on_update=observer.on_update)
                await engine.push_segment(helpers.segment())
                with redirect_stdout(StringIO()), self.assertRaises(expected):
                    await observer.settle(engine)
                self.assertEqual(len(provider.attempts), 1)
                self.assertEqual(engine.pending_count, 1)
                self.assertEqual(engine.snapshot.status, "waiting_quota" if expected is QuotaSkip else "waiting_provider")

    async def test_evaluation_gate_prevents_a_second_http_attempt_after_invalid_json(self):
        inner = helpers.FakeLLM("not-json", helpers.response())
        provider = MeteredProvider(inner, ScribeConfig(), stop_on_failure=True)
        engine = self.engine(provider)
        await engine.push_segment(helpers.segment())
        await engine.flush()
        self.assertEqual(len(inner.calls), 1)
        self.assertEqual(len(provider.attempts), 1)

    async def test_accepted_operations_are_counted_only_after_matching_snapshot(self):
        provider = MeteredProvider(helpers.FakeLLM(helpers.response(text="Đau")), ScribeConfig())
        limiter = MeteredLimiter(ProcessRateLimiter(100))
        observer = SmokeRun(provider, limiter)
        engine = self.engine(provider, limiter=limiter, on_update=observer.on_update)
        await engine.push_segment(helpers.segment())
        with redirect_stdout(StringIO()):
            await observer.settle(engine)
        self.assertTrue(provider.attempts[0].operations_verified_against_snapshot)
        self.assertEqual(provider.attempts[0].applied_operations[0]["operation"], "add")

    async def test_successful_fake_replay_has_an_isolated_question_stretch(self):
        config = ScribeConfig(provider="gemini", allow_external_llm=True, min_interval_sec=0.001,
                              debounce_sec=0.001, rpm_budget=100)
        settings = helpers.settings(SCRIBE_GEMINI_API_KEY="fake-key")
        llm = helpers.FakeLLM()
        args = argparse.Namespace(env_file=Path("unused"), fixture=DEFAULT_FIXTURE, batch_size=4,
                                  max_runtime_sec=5, capture_raw=False, output=None)
        with patch("scripts.live_scribe_smoke.create_provider", return_value=llm), patch(
            "scripts.live_scribe_smoke.get_process_limiter", return_value=ProcessRateLimiter(100)
        ), redirect_stdout(StringIO()):
            summary = await run(args, configured=(config, settings))
        self.assertTrue(summary["final"])
        self.assertTrue(summary["doctor_question_stretch"]["isolated"])
        self.assertEqual(summary["doctor_question_stretch"]["provider_attempts"], 0)
        self.assertFalse(summary["doctor_question_stretch"]["draft_changed"])
