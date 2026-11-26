"""Offline circuit, recovery, cursor, transport and cost regression checks."""

import asyncio
from contextlib import redirect_stdout
from io import StringIO
import json
import unittest
from unittest.mock import patch

import httpx

from app.services.live_scribe.factory import create_provider
from app.services.live_scribe.llm.base import ProviderError, ProviderUnavailable, QuotaDeferred
from app.services.live_scribe.llm.failover import FailoverLLM
from app.services.live_scribe.llm.gemini import GeminiLLM
from app.services.live_scribe.rate_limiter import ProcessRateLimiter
from app.services.live_scribe_service import LiveScribeSessionManager, session_context
from scripts.live_scribe_costs import token_costs
from scripts.live_scribe_diagnostics import usage_counts
from tests import test_live_scribe_core as core
from tests import live_scribe_fixtures as fixtures


class ProbeLLM(core.FakeLLM):
    def __init__(self, *outputs, name="gemini", probes=()):
        super().__init__(*outputs)
        self.limiter_key = name + ":synthetic-budget"
        self.probes = list(probes)
        self.probe_calls = []

    async def probe(self, *, timeout_sec):
        self.probe_calls.append({"timeout_sec": timeout_sec})
        result = self.probes.pop(0) if self.probes else True
        if isinstance(result, Exception):
            raise result
        return result


class FailoverTests(unittest.IsolatedAsyncioTestCase):
    engine = core.ScribeEngineTests.engine

    def controller(self, primary=None, fallback=None, **changes):
        clock = changes.pop("clock", core.Clock())
        router = FailoverLLM(primary or ProbeLLM(), fallback or ProbeLLM(name="groq"),
                             primary_name="gemini", fallback_name="groq", clock=clock, **changes)
        self.addAsyncCleanup(router.aclose)
        return router, clock

    async def open_circuit(self, router):
        for _ in range(router.failure_threshold):
            attempt = router.select_provider()
            router.record_failure(attempt, ProviderUnavailable(http_status=503))

    async def test_seven_primary_503s_switch_after_two_and_drain_ten_in_order_once(self):
        primary = ProbeLLM(*(ProviderUnavailable(http_status=503) for _ in range(7)))
        fallback = ProbeLLM(name="groq")
        router, clock = self.controller(primary, fallback)
        progress = []
        async def updated(snapshot):
            progress.append(snapshot.processed_count)
        engine = self.engine(router, clock=clock, on_update=updated)
        segments = [core.segment("Tôi đau răng số " + str(i)) for i in range(10)]
        for segment in segments + segments:
            await engine.push_segment(segment)
        await engine.flush()
        self.assertFalse(router.circuit_open)
        self.assertEqual(engine.snapshot.retry_after_sec, 5)
        clock.advance(5)
        await engine.flush()
        self.assertTrue(router.circuit_open)
        self.assertEqual(engine.snapshot.retry_after_sec, 0)
        await engine.flush()
        self.assertEqual(len(primary.calls), 2)
        self.assertEqual(len(primary.outputs), 5)
        self.assertEqual(len(fallback.calls), 3)
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual([segment.id for segment in engine.transcript], [segment.id for segment in segments])
        self.assertEqual(sorted(set(progress)), [0, 4, 8, 10])
        contexts = [json.JSONDecoder().raw_decode(call[1])[0]["segments"] for call in fallback.calls]
        self.assertEqual([len(items) for items in contexts], [4, 8, 10])
        self.assertEqual([entry["text"] for entry in contexts[-1]], [segment.text for segment in segments])
        self.assertGreater(engine.limiter.provider_delay(primary.limiter_key), 0)
        self.assertEqual(engine.limiter.provider_delay(fallback.limiter_key), 0)

    async def test_two_probe_successes_sixty_seconds_apart_close_circuit(self):
        primary = ProbeLLM(probes=[True, True])
        router, clock = self.controller(primary)
        await self.open_circuit(router)
        self.assertFalse(await router.probe_once())
        clock.advance(60)
        self.assertTrue(await router.probe_once())
        self.assertTrue(router.circuit_open)
        self.assertFalse(await router.probe_once())
        clock.advance(60)
        self.assertTrue(await router.probe_once())
        self.assertFalse(router.circuit_open)
        self.assertIs(router.select_provider().inner, primary)
        self.assertEqual(primary.probe_calls, [{"timeout_sec": 10.0}, {"timeout_sec": 10.0}])

    async def test_probe_failure_resets_success_streak_and_respects_retry_after(self):
        primary = ProbeLLM(probes=[True, ProviderUnavailable(90, http_status=503), True, True])
        router, clock = self.controller(primary)
        await self.open_circuit(router)
        clock.advance(60)
        await router.probe_once()
        clock.advance(60)
        await router.probe_once()
        self.assertEqual(router.probe_streak, 0)
        clock.advance(60)
        self.assertFalse(await router.probe_once())
        clock.advance(30)
        await router.probe_once()
        self.assertTrue(router.circuit_open)
        clock.advance(60)
        await router.probe_once()
        self.assertFalse(router.circuit_open)

    async def test_schema_or_quota_errors_do_not_open_circuit(self):
        primary = ProbeLLM("not-json", "[]")
        router, clock = self.controller(primary)
        engine = self.engine(router, clock=clock)
        await engine.push_segment(core.segment())
        await engine.flush()
        self.assertEqual(engine.snapshot.status, "error")
        self.assertFalse(router.circuit_open)
        self.assertEqual(router.primary_failures, 0)
        attempt = router.select_provider()
        router.record_failure(attempt, ProviderUnavailable(http_status=503))
        router.record_failure(attempt, QuotaDeferred())
        self.assertEqual(router.primary_failures, 0)

    async def test_primary_total_timeouts_open_circuit_then_next_attempt_is_fallback(self):
        primary = ProbeLLM()
        primary.release = asyncio.Event()
        router, clock = self.controller(primary)
        engine = self.engine(router, clock=clock, request_timeout_sec=0.01)
        await engine.push_segment(core.segment())
        await engine.flush()
        clock.advance(5)
        await engine.flush()
        self.assertTrue(router.circuit_open)
        await engine.flush()
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual(len(primary.calls), 2)
        self.assertEqual(len(router.fallback.calls), 1)

    async def test_both_providers_fail_keep_previous_draft_and_backlog_waiting(self):
        primary = ProbeLLM(core.response(text="Đau răng"), ProviderUnavailable(http_status=503),
                           ProviderUnavailable(http_status=503))
        fallback = ProbeLLM(ProviderUnavailable(http_status=503), name="groq")
        router, clock = self.controller(primary, fallback)
        engine = self.engine(router, clock=clock)
        await engine.push_segment(core.segment())
        await engine.flush()
        before = engine.state
        await engine.push_segment(core.segment("Tôi đau hai ngày"))
        await engine.flush()
        clock.advance(5)
        await engine.flush()
        await engine.flush()
        self.assertEqual(engine.state, before)
        self.assertEqual(engine.pending_count, 1)
        self.assertEqual(engine.snapshot.status, "waiting_provider")
        self.assertEqual(engine.snapshot.provider_status, "waiting")
        self.assertEqual(engine.snapshot.provider_active, "groq")
        self.assertLessEqual(engine.snapshot.retry_after_sec, 30)

    async def test_backoff_cap_jitter_and_server_hint_are_applied_to_actual_provider(self):
        primary = ProbeLLM(*(ProviderUnavailable(http_status=503) for _ in range(10)))
        router, clock = self.controller(primary, failure_threshold=20)
        engine = self.engine(router, clock=clock, backoff_jitter_ratio=0.2)
        engine._jitter = lambda: 1
        await engine.push_segment(core.segment())
        delays = []
        for _ in range(5):
            await engine.flush()
            delays.append(engine.snapshot.retry_after_sec)
            clock.advance(delays[-1])
        self.assertEqual(delays, [6, 12, 24, 30, 30])
        primary.outputs = [ProviderUnavailable(90, http_status=503)]
        await engine.flush()
        self.assertEqual(engine.snapshot.retry_after_sec, 90)

    async def test_switch_preserves_existing_draft_in_fallback_prompt(self):
        primary = ProbeLLM(core.response(text="Đau răng"), ProviderUnavailable(http_status=503),
                           ProviderUnavailable(http_status=503))
        router, clock = self.controller(primary)
        engine = self.engine(router, clock=clock)
        await engine.push_segment(core.segment())
        await engine.flush()
        await engine.push_segment(core.segment("Tôi vẫn đau"))
        await engine.flush()
        clock.advance(5)
        await engine.flush()
        await engine.flush()
        prompt = json.JSONDecoder().raw_decode(router.fallback.calls[0][1])[0]
        self.assertEqual(prompt["current_draft"]["trieu_chung"][0]["text"], "Đau răng")
        self.assertEqual(engine.state.trieu_chung[0].text, "Đau răng")

    async def test_inflight_attempt_stays_bound_when_another_room_opens_circuit(self):
        router, _ = self.controller()
        first = router.select_provider()
        await self.open_circuit(router)
        self.assertIs(first.inner, router.primary)
        self.assertIs(router.select_provider().inner, router.fallback)
        await first.complete_json("policy", "synthetic", {})
        self.assertTrue(router.circuit_open)

    async def test_doctor_only_stretch_does_not_call_either_provider(self):
        router, clock = self.controller()
        await self.open_circuit(router)
        engine = self.engine(router, clock=clock)
        await engine.push_segment(core.segment("Anh đau răng bên nào?", speaker="doctor"))
        await engine.flush()
        self.assertFalse(router.primary.calls)
        self.assertFalse(router.fallback.calls)
        self.assertEqual(engine.pending_count, 0)

    async def test_safe_attempt_logs_and_probe_task_cleanup(self):
        router, _ = self.controller()
        with self.assertLogs("app.services.live_scribe.llm.failover", level="INFO") as logs:
            await self.open_circuit(router)
            await router.complete_json("PRIVATE_INPUT", "PRIVATE_KEY", {})
        content = "\n".join(logs.output)
        self.assertIn("provider=gemini", content)
        self.assertIn("provider=groq", content)
        self.assertIn("circuit=open", content)
        self.assertIn("duration_ms=", content)
        self.assertNotIn("PRIVATE_", content)
        task = router._probe_task
        await router.aclose()
        self.assertTrue(task.done())

    async def test_transport_status_refresh_is_versioned_and_persisted_without_migration(self):
        store = fixtures.MemoryStore()
        router, clock = self.controller()
        manager = LiveScribeSessionManager(store.sessions, fixtures.settings(), provider=router,
                                            repository_factory=store.repositories)
        self.addAsyncCleanup(manager.aclose)
        context = session_context(store.appointment, store.room)
        first = await manager.snapshot(context)
        self.assertEqual(first["provider_active"], "gemini")
        await self.open_circuit(router)
        changed = await manager.snapshot(context, first["version"])
        self.assertNotIn("unchanged", changed)
        self.assertEqual(changed["provider_active"], "groq")
        self.assertEqual(changed["provider_status"], "failover")
        self.assertEqual(changed["provider_reason"], "provider_overloaded")
        self.assertEqual(changed["pending_count"], 0)
        self.assertEqual(await manager.snapshot(context, changed["version"]),
                         {"version": changed["version"], "unchanged": True})
        clock.advance(60)
        await router.probe_once()
        clock.advance(60)
        await router.probe_once()
        recovered = await manager.snapshot(context, changed["version"])
        self.assertEqual(recovered["provider_active"], "gemini")
        self.assertEqual(recovered["provider_status"], "ok")

    async def test_gemini_probe_payload_contains_only_fixed_synthetic_text(self):
        seen = []
        def handle(request):
            seen.append(json.loads(request.content))
            return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {
                "parts": [{"text": "OK."}]}}]})
        client = httpx.AsyncClient(transport=httpx.MockTransport(handle))
        primary = GeminiLLM("synthetic-key", "synthetic-model", timeout_sec=20,
                            allow_external=True, client=client)
        self.addAsyncCleanup(primary.aclose)
        self.assertTrue(await primary.probe())
        self.assertEqual(seen, [{"contents": [{"role": "user", "parts": [{"text": "Reply OK."}]}],
                                 "generationConfig": {"temperature": 0, "maxOutputTokens": 16}}])

    async def test_recovery_wakes_capped_backlog_without_new_input_or_poll(self):
        primary = ProbeLLM(ProviderUnavailable(http_status=503))
        fallback = ProbeLLM(ProviderUnavailable(http_status=503), name="groq")
        router, clock = self.controller(primary, fallback, failure_threshold=1)
        engine = self.engine(router, clock=clock, max_consecutive_deferrals=2)
        await engine.push_segment(core.segment())
        await engine.flush()
        await engine.flush()
        self.assertTrue(engine.snapshot.deferral_limit_reached)
        clock.advance(60)
        await router.probe_once()
        clock.advance(60)
        await router.probe_once()
        for _ in range(20):
            if engine.pending_count == 0:
                break
            await asyncio.sleep(0.01)
        self.assertEqual(engine.pending_count, 0)
        self.assertFalse(engine.snapshot.deferral_limit_reached)
        self.assertEqual(engine.snapshot.provider_active, "gemini")

    async def test_other_room_switch_bypasses_its_existing_primary_backoff(self):
        primary = ProbeLLM(ProviderUnavailable(http_status=503))
        router, clock = self.controller(primary)
        engine = self.engine(router, clock=clock)
        await engine.push_segment(core.segment())
        await engine.flush()
        self.assertEqual(engine.pending_count, 1)
        self.assertGreater(engine.snapshot.retry_after_sec, 0)
        router.record_failure(router.select_provider(), ProviderUnavailable(http_status=503))
        for _ in range(20):
            if engine.pending_count == 0:
                break
            await asyncio.sleep(0.01)
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual(len(primary.calls), 1)
        self.assertEqual(len(router.fallback.calls), 1)

    async def test_factory_opt_in_wraps_primary_and_disabled_keeps_original(self):
        settings = core.settings(SCRIBE_LLM_PROVIDER="gemini", SCRIBE_ALLOW_EXTERNAL_LLM=True,
                                 SCRIBE_GEMINI_API_KEY="fake", SCRIBE_GEMINI_MODEL="gemini-3.1-flash-lite",
                                 LLM_FALLBACK_ENABLED=True, LLM_FALLBACK_PROVIDER="groq")
        primary, fallback = ProbeLLM(), ProbeLLM(name="groq")
        with patch("app.services.live_scribe.factory._create_primary", return_value=primary), patch(
            "app.services.live_scribe.factory.create_fallback_provider", return_value=fallback):
            router = create_provider(settings)
            self.addAsyncCleanup(router.aclose)
            self.assertIs(router.primary, primary)
            self.assertIs(router.fallback, fallback)
            self.assertEqual(router.model, primary.model)
            settings.LLM_FALLBACK_ENABLED = False
            self.assertIs(create_provider(settings), primary)


class CostTests(unittest.TestCase):
    def test_openai_usage_allowlists_counts_only_and_reasoning_is_not_double_billed(self):
        usage = usage_counts({"usage": {"prompt_tokens": 100, "completion_tokens": 20,
            "completion_tokens_details": {"reasoning_tokens": 7, "private": "PRIVATE"},
            "prompt_tokens_details": {"cached_tokens": 10}, "text": "PRIVATE"}})
        self.assertNotIn("PRIVATE", str(usage))
        result = token_costs([{"usage_counts": usage}], {
            "input_usd_per_million": "1", "output_usd_per_million": "2",
            "cached_input_usd_per_million": "0.5", "usd_to_vnd": "25000"})
        self.assertEqual(result["output_tokens_known"], 20)
        self.assertEqual(result["estimated_usd"], 0.000135)

    def test_missing_usage_or_price_is_unknown_and_gemini_thoughts_are_counted_once(self):
        prices = {"input_usd_per_million": "1", "output_usd_per_million": "2", "usd_to_vnd": "25000"}
        attempts = [{"usage_counts": {"promptTokenCount": 100, "candidatesTokenCount": 20,
                                      "thoughtsTokenCount": 7, "totalTokenCount": 127}}]
        result = token_costs(attempts, prices)
        self.assertEqual(result["output_tokens_known"], 27)
        self.assertIsNone(token_costs(attempts, {})["estimated_usd"])
        self.assertIsNone(token_costs(attempts + [{"usage_counts": {}}], prices)["estimated_usd"])
