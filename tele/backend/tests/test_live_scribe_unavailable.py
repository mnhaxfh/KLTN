"""Offline health deferrals: separate from quota, preserving input and state."""

import asyncio
import json
import time
import unittest

from app.services.live_scribe.llm.base import ProviderUnavailable, QuotaDeferred
from app.services.live_scribe.rate_limiter import ProcessRateLimiter
from app.services.live_scribe.schema import ScribeSnapshot
from tests import test_live_scribe_core as helpers


class ProviderAdmissionTests(unittest.TestCase):
    def test_health_and_quota_reasons_are_independent_and_never_reserve_while_waiting(self):
        now = [100.0]
        limiter = ProcessRateLimiter(1, clock=lambda: now[0])
        self.assertEqual(limiter.acquire("key").delay, 0)
        limiter.defer("key", 10, reason="provider")
        self.assertEqual(limiter.provider_delay("key"), 10)
        admission = limiter.acquire("key")
        self.assertEqual((admission.delay, admission.reason), (60, "quota"))
        limiter.defer("key", 90, reason="provider")
        limiter.defer("key", 1, reason="provider")
        admission = limiter.acquire("key")
        self.assertEqual((admission.delay, admission.reason), (90, "provider"))
        self.assertEqual(limiter.acquire("another-key").delay, 0)
        now[0] += 90
        self.assertEqual(limiter.acquire("key").delay, 0)
        self.assertEqual(limiter.try_acquire("key"), 60)

    def test_public_snapshot_exposes_waiting_provider(self):
        snapshot = ScribeSnapshot(status="waiting_provider", error_code="provider_unavailable", retry_after_sec=5)
        self.assertEqual(ScribeSnapshot.model_validate_json(snapshot.model_dump_json()), snapshot)
        self.assertIn("waiting_provider", ScribeSnapshot.model_json_schema()["properties"]["status"]["enum"])


class ProviderDeferralTests(unittest.IsolatedAsyncioTestCase):
    engine = helpers.ScribeEngineTests.engine

    async def test_keeps_previous_draft_and_merges_input_without_immediate_retry(self):
        clock = helpers.Clock()
        llm = helpers.FakeLLM(helpers.response(text="Đau"), ProviderUnavailable(), helpers.response())
        engine = self.engine(llm, clock=clock, min_interval_sec=4)
        await engine.push_segment(helpers.segment())
        await engine.flush()
        before = engine.state
        clock.advance(4)
        await engine.push_segment(helpers.segment("Tôi vẫn đau"))
        await engine.flush()
        self.assertEqual(engine.snapshot.status, "waiting_provider")
        self.assertEqual(engine.snapshot.error_code, "provider_unavailable")
        self.assertEqual(engine.snapshot.retry_after_sec, 5)
        self.assertEqual(engine.state, before)
        await engine.push_segment(helpers.segment("Tôi chưa uống thuốc"))
        await engine.flush()
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(engine.snapshot.status, "waiting_provider")
        self.assertEqual(engine.pending_count, 2)
        clock.advance(4)
        await engine.flush()
        self.assertEqual(len(llm.calls), 2)
        clock.advance(1)
        await engine.flush()
        self.assertEqual(len(llm.calls), 3)
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual(len(json.loads(llm.calls[-1][1])["segments"]), 3)
        self.assertEqual(engine.state, before)

    async def test_exponential_backoff_uses_configured_jitter_and_cap(self):
        clock = helpers.Clock()
        llm = helpers.FakeLLM(ProviderUnavailable(), ProviderUnavailable(), helpers.response())
        engine = self.engine(llm, clock=clock, backoff_jitter_ratio=0.2, backoff_max_sec=8)
        engine._jitter = lambda: 0.5
        await engine.push_segment(helpers.segment())
        await engine.flush()
        self.assertEqual(engine.snapshot.retry_after_sec, 5.5)
        clock.advance(5.5)
        await engine.flush()
        self.assertEqual(engine.snapshot.retry_after_sec, 8)
        self.assertEqual(len(llm.calls), 2)
        clock.advance(8)
        await engine.flush()
        self.assertEqual(engine.pending_count, 0)

    async def test_server_hint_can_extend_but_never_shorten_configured_backoff(self):
        for hint, expected in ((1, 5), (19, 19)):
            with self.subTest(hint=hint):
                engine = self.engine(helpers.FakeLLM(ProviderUnavailable(hint)))
                await engine.push_segment(helpers.segment())
                await engine.flush()
                self.assertEqual(engine.snapshot.retry_after_sec, expected)

    async def test_health_cooldown_is_shared_across_rooms_but_not_credentials(self):
        clock = helpers.Clock()
        limiter = ProcessRateLimiter(100, clock=clock)
        first = self.engine(helpers.FakeLLM(ProviderUnavailable()), clock=clock, limiter=limiter)
        other_llm = helpers.FakeLLM()
        other = self.engine(other_llm, clock=clock, limiter=limiter)
        await first.push_segment(helpers.segment())
        await first.flush()
        await other.push_segment(helpers.segment())
        await other.flush()
        self.assertEqual(other.snapshot.status, "waiting_provider")
        self.assertFalse(other_llm.calls)
        self.assertEqual(other.pending_count, 1)
        independent_llm = helpers.FakeLLM()
        independent_llm.limiter_key = "fake:independent-credential"
        independent = self.engine(independent_llm, clock=clock, limiter=limiter)
        await independent.push_segment(helpers.segment())
        await independent.flush()
        self.assertEqual(len(independent_llm.calls), 1)

    async def test_unavailability_does_not_reset_or_spend_the_ordinary_retry_cap(self):
        clock = helpers.Clock()
        llm = helpers.FakeLLM("invalid", ProviderUnavailable(), "invalid", helpers.response())
        engine = self.engine(llm, clock=clock)
        await engine.push_segment(helpers.segment())
        await engine.flush()
        self.assertEqual(engine.snapshot.status, "waiting_provider")
        self.assertEqual(len(llm.calls), 2)
        clock.advance(5)
        await engine.flush()
        self.assertEqual(len(llm.calls), 3)
        self.assertEqual(engine.snapshot.error_code, "invalid_output")
        self.assertEqual(engine.pending_count, 1)

    async def test_quota_and_health_backoff_counters_are_separate(self):
        clock = helpers.Clock()
        llm = helpers.FakeLLM(QuotaDeferred(), ProviderUnavailable(), QuotaDeferred())
        engine = self.engine(llm, clock=clock)
        await engine.push_segment(helpers.segment())
        await engine.flush()
        self.assertEqual(engine.snapshot.retry_after_sec, 5)
        clock.advance(5)
        await engine.flush()
        self.assertEqual(engine.snapshot.retry_after_sec, 5)
        clock.advance(5)
        await engine.flush()
        self.assertEqual(engine.snapshot.status, "waiting_quota")
        self.assertEqual(engine.snapshot.retry_after_sec, 10)

    async def test_finalize_stays_nonfinal_until_health_timer_recovers(self):
        llm = helpers.FakeLLM(ProviderUnavailable(), helpers.response())
        engine = self.engine(llm, clock=time.monotonic, backoff_base_sec=0.02, backoff_max_sec=0.04)
        await engine.push_segment(helpers.segment())
        snapshot = await engine.finalize()
        self.assertEqual(snapshot.status, "waiting_provider")
        self.assertFalse(snapshot.final)
        self.assertTrue(snapshot.finalize_requested)
        for _ in range(100):
            await asyncio.sleep(0.005)
            if engine.snapshot.final:
                break
        self.assertTrue(engine.snapshot.final)
        self.assertEqual(len(llm.calls), 2)
