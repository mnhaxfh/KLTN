"""A visible bounded retry episode never discards accumulated transcript."""

import asyncio
from datetime import datetime, timedelta, timezone
import unittest

from app.services.live_scribe.llm.base import ProviderUnavailable, QuotaDeferred
from app.services.live_scribe.engine import ScribeEngine
from app.services.live_scribe.schema import ScribeSnapshot
from tests import test_live_scribe_core as helpers


class DeferralLimitTests(unittest.IsolatedAsyncioTestCase):
    engine = helpers.ScribeEngineTests.engine

    async def test_count_ceiling_keeps_wait_status_queue_and_previous_draft(self):
        for failure, status in ((ProviderUnavailable(), "waiting_provider"), (QuotaDeferred(10), "waiting_quota")):
            with self.subTest(status=status):
                llm = helpers.FakeLLM(helpers.response(text="Đau"), failure, helpers.response())
                engine = self.engine(llm, max_consecutive_deferrals=1)
                await engine.push_segment(helpers.segment())
                await engine.flush()
                previous = engine.state
                await engine.push_segment(helpers.segment("Thông tin mới"))
                await engine.flush()
                self.assertEqual(engine.snapshot.status, status)
                self.assertTrue(engine.snapshot.deferral_limit_reached)
                self.assertEqual(engine.snapshot.deferral_limit_reason, "count")
                self.assertIsNone(engine._timer)
                await engine.push_segment(helpers.segment("Tiếp tục nhận transcript"))
                await engine.flush()
                self.assertEqual(engine.pending_count, 2)
                self.assertEqual(engine.snapshot.pending_count, 2)
                self.assertEqual(engine.state, previous)
                self.assertEqual(len(llm.calls), 2)

    async def test_minute_ceiling_wakes_before_a_long_server_delay_without_http(self):
        clock = helpers.Clock()
        llm = helpers.FakeLLM(QuotaDeferred(120))
        engine = self.engine(llm, clock=clock, max_deferral_minutes=0.1)
        await engine.push_segment(helpers.segment())
        await engine.flush()
        self.assertEqual(engine.snapshot.retry_after_sec, 120)
        clock.advance(6)
        await engine.flush()
        self.assertTrue(engine.snapshot.deferral_limit_reached)
        self.assertEqual(engine.snapshot.deferral_limit_reason, "duration")
        self.assertEqual(engine.snapshot.status, "waiting_quota")
        self.assertEqual(len(llm.calls), 1)
        self.assertEqual(engine.pending_count, 1)

    async def test_explicit_resume_cannot_bypass_shared_cooldown(self):
        clock = helpers.Clock()
        llm = helpers.FakeLLM(ProviderUnavailable(), helpers.response())
        engine = self.engine(llm, clock=clock, max_consecutive_deferrals=1)
        await engine.push_segment(helpers.segment())
        await engine.flush()
        await engine.resume_deferred()
        await engine.flush()
        self.assertEqual(len(llm.calls), 1)
        self.assertEqual(engine.snapshot.status, "waiting_provider")
        clock.advance(5)
        await engine.resume_deferred()
        await engine.finalize()
        self.assertTrue(engine.snapshot.final)
        self.assertFalse(engine.snapshot.deferral_limit_reached)

    async def test_restore_preserves_ceiling_and_accepts_more_input(self):
        clock = helpers.Clock()
        llm = helpers.FakeLLM()
        engine = self.engine(llm, clock=clock)
        source = helpers.segment()
        snapshot = ScribeSnapshot(status="waiting_provider", error_code="provider_unavailable", version=7,
                                  consecutive_deferrals=12, deferral_limit_reached=True,
                                  deferral_limit_reason="count", deferral_started_at=datetime.now(timezone.utc))
        await engine.restore(snapshot, [source])
        await engine.push_segment(helpers.segment("Thông tin nhận sau khi khởi động lại"))
        await engine.flush()
        self.assertEqual(engine.snapshot.status, "waiting_provider")
        self.assertEqual(engine.pending_count, 2)
        self.assertEqual(llm.calls, [])

    async def test_duration_limit_timer_does_not_depend_on_new_input_or_poll(self):
        import time
        llm = helpers.FakeLLM(QuotaDeferred(100))
        engine = self.engine(llm, clock=time.monotonic, max_deferral_minutes=0.001)
        await engine.push_segment(helpers.segment())
        await engine.flush()
        for _ in range(100):
            if engine.snapshot.deferral_limit_reached:
                break
            await asyncio.sleep(0.005)
        self.assertTrue(engine.snapshot.deferral_limit_reached)
        self.assertEqual(len(llm.calls), 1)
        self.assertIsNone(engine._timer)
