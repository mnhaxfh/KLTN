"""Offline active-call resume, shared admission and doctor-only API contracts."""

import asyncio
from copy import deepcopy
from types import SimpleNamespace
import unittest
from uuid import uuid4

from pydantic import ValidationError

from app.core.config import Settings, settings
from app.core.dependencies import get_current_user
from app.models.user import UserRole
from app.services.live_scribe.engine import ScribeVersionConflict
from app.services.live_scribe.llm.base import ProviderUnavailable, QuotaDeferred
from app.services.live_scribe.rate_limiter import ProcessRateLimiter
from app.services.live_scribe_service import session_context
from tests import test_live_scribe_api as api_tests
from tests import test_live_scribe_core as core


class AdmissionPeekTests(unittest.TestCase):
    def test_inspection_never_spends_an_rpm_reservation(self):
        clock = core.Clock()
        limiter = ProcessRateLimiter(1, clock=clock)
        for _ in range(5):
            self.assertEqual(limiter.peek("synthetic").delay, 0)
        self.assertEqual(limiter.acquire("synthetic").delay, 0)
        self.assertEqual(limiter.peek("synthetic").reason, "quota")
        self.assertEqual(limiter.peek("synthetic").delay, 60)
        clock.advance(60)
        self.assertEqual(limiter.peek("synthetic").delay, 0)
        self.assertEqual(limiter.acquire("synthetic").delay, 0)

    def test_inspection_preserves_both_cooldowns_and_reports_the_longest(self):
        clock = core.Clock()
        limiter = ProcessRateLimiter(100, clock=clock)
        limiter.defer("synthetic", 20, reason="provider")
        limiter.defer("synthetic", 40, reason="quota")
        self.assertEqual(limiter.peek("synthetic").reason, "quota")
        self.assertEqual(limiter.peek("synthetic").delay, 40)
        limiter.defer("synthetic", 50, reason="provider")
        self.assertEqual(limiter.peek("synthetic").reason, "provider")
        self.assertEqual(limiter.acquire("synthetic").delay, 50)
        clock.advance(5)
        self.assertEqual(limiter.provider_delay("synthetic"), 45)
        self.assertEqual(limiter.peek("synthetic").delay, 45)

    def test_resume_setting_is_positive_finite_and_defaults_to_thirty_seconds(self):
        self.assertEqual(Settings.model_fields["SCRIBE_RESUME_INTERVAL_SEC"].default, 30)
        for value in (0, -1, float("inf"), float("nan")):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                Settings(_env_file=None, **(settings.model_dump() | {"SCRIBE_RESUME_INTERVAL_SEC": value}))


class ResumeApiTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = api_tests.LiveScribeApiTests.asyncSetUp
    get = api_tests.LiveScribeApiTests.get

    async def capped(self, failure=None, *, rpm_budget=100):
        self.clock = core.Clock()
        self.manager._clock = self.clock
        self.manager.config = self.manager.config.model_copy(update={
            "max_consecutive_deferrals": 1, "backoff_jitter_ratio": 0,
        })
        self.store.add_source()
        self.llm.outputs.append(failure if failure is not None else ProviderUnavailable())
        initial = (await self.get()).json()
        self.assertFalse(initial["can_resume"])
        self.engine = self.manager._sessions[self.room].engine
        self.engine._clock = self.clock
        self.engine.limiter = ProcessRateLimiter(rpm_budget, clock=self.clock)
        await self.engine.flush()
        capped = (await self.get()).json()
        self.assertTrue(capped["can_resume"])
        self.assertTrue(capped["deferral_limit_reached"])
        return capped

    async def resume(self, version=None, **extra):
        return await self.client.patch(self.path, json={"room_name": self.room,
            "expected_version": self.engine.snapshot.version if version is None else version,
            "operation": "resume", **extra})

    async def test_active_room_resume_drains_queue_and_can_resume_transitions_without_finalizing(self):
        capped = await self.capped()
        self.assertIsNone(self.store.room.ended_at)
        self.assertIsNone(self.store.room.revoked_at)
        self.clock.advance(5)
        self.llm.started.clear()
        self.llm.release = asyncio.Event()
        self.llm.outputs.append(core.response(text="Đau răng"))
        resumed = await asyncio.wait_for(self.resume(capped["version"]), 0.5)
        self.assertEqual(resumed.status_code, 200)
        data = resumed.json()
        self.assertFalse(data["can_resume"])
        self.assertFalse(data["final"])
        self.assertFalse(data["finalize_requested"])
        self.assertEqual(data["consecutive_deferrals"], 0)
        self.assertIsNone(data["deferral_started_at"])
        self.assertEqual(data["deferral_elapsed_sec"], 0)
        self.assertFalse(data["deferral_limit_reached"])
        self.assertIsNone(data["deferral_limit_reason"])
        self.assertGreater(data["version"], capped["version"])
        await asyncio.wait_for(self.llm.started.wait(), 1)
        self.llm.release.set()
        await self.engine.flush()
        self.assertEqual(self.engine.pending_count, 0)
        self.assertEqual(self.engine.state.trieu_chung[0].text, "Đau răng")
        self.assertFalse((await self.get()).json()["can_resume"])
        self.assertNotIn("can_resume", self.store.drafts[self.room].content)
        self.assertEqual(self.store.appointment.status, "confirmed")
        active = await self.client.post(self.path + "/finalize", json={"room_name": self.room})
        self.assertEqual(active.status_code, 409)
        self.store.room.ended_at = self.store.start
        self.assertEqual((await self.client.post(self.path + "/finalize", json={"room_name": self.room})).status_code, 202)
        await self.engine.flush()
        final = (await self.get()).json()
        self.assertTrue(final["final"])
        self.assertFalse(final["can_resume"])

    async def test_resume_keeps_provider_cooldown_status_and_correct_remaining_delay(self):
        capped = await self.capped()
        previous = deepcopy(capped["draft"])
        self.clock.advance(2)
        response = await self.resume(capped["version"])
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "waiting_provider")
        self.assertEqual(data["error_code"], "provider_unavailable")
        self.assertEqual(data["retry_after_sec"], 3)
        self.assertEqual(data["consecutive_deferrals"], 0)
        self.assertFalse(data["can_resume"])
        self.assertEqual(data["draft"], previous)
        self.assertEqual(data["pending_count"], 1)
        self.assertEqual(len(self.llm.calls), 1)
        self.assertEqual(self.engine.limiter.peek(self.llm.limiter_key).delay, 3)
        self.assertIsNotNone(self.engine._timer)

    async def test_resume_keeps_quota_cooldown_and_rpm_budget_without_reservation(self):
        capped = await self.capped(QuotaDeferred(20), rpm_budget=1)
        self.clock.advance(4)
        response = await self.resume(capped["version"])
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "waiting_quota")
        self.assertEqual(data["retry_after_sec"], 56)
        self.assertFalse(data["can_resume"])
        self.assertEqual(data["pending_count"], 1)
        self.assertEqual(len(self.llm.calls), 1)
        self.clock.advance(56)
        await self.engine.flush()
        self.assertEqual(len(self.llm.calls), 2)
        self.assertEqual(self.engine.pending_count, 0)

    async def test_resume_honors_quota_retry_after_without_rpm_exhaustion(self):
        capped = await self.capped(QuotaDeferred(20))
        self.clock.advance(4)
        data = (await self.resume(capped["version"])).json()
        self.assertEqual(data["status"], "waiting_quota")
        self.assertEqual(data["retry_after_sec"], 16)
        self.assertEqual(len(self.llm.calls), 1)

    async def test_resume_preserves_minimum_interval(self):
        await self.capped()
        self.engine.config = self.engine.config.model_copy(update={"min_interval_sec": 10})
        self.clock.advance(5)
        data = (await self.resume()).json()
        self.assertEqual(data["status"], "listening")
        self.assertEqual(data["retry_after_sec"], 5)
        self.assertEqual(len(self.llm.calls), 1)

    async def test_resume_is_throttled_per_room_and_reopens_at_configured_boundary(self):
        await self.capped()
        self.manager.resume_interval_sec = 7
        self.assertEqual((await self.resume()).status_code, 200)
        self.llm.outputs.append(ProviderUnavailable())
        self.clock.advance(5)
        await self.engine.flush()
        self.assertTrue(self.engine.snapshot.deferral_limit_reached)
        capped_version = self.engine.snapshot.version
        limited = await self.resume()
        self.assertEqual(limited.status_code, 429)
        self.assertEqual(limited.headers["retry-after"], "2")
        self.assertEqual(limited.json()["detail"], {"error_code": "live_scribe_resume_rate_limited", "retry_after_sec": 2})
        self.assertEqual(self.engine.snapshot.version, capped_version)
        self.assertTrue((await self.get()).json()["can_resume"])
        self.assertEqual((await self.resume(0)).status_code, 409)
        self.assertEqual(len(self.llm.calls), 2)
        self.clock.advance(2)
        accepted = await self.resume()
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual(accepted.json()["status"], "waiting_provider")
        self.assertEqual(accepted.json()["retry_after_sec"], 8)
        self.assertEqual(len(self.llm.calls), 2)

    async def test_room_throttle_does_not_throttle_another_room(self):
        await self.capped()
        self.assertEqual((await self.resume()).status_code, 200)
        second_room = deepcopy(self.store.room)
        second_room.room_id = "synthetic-second-room"
        self.store.rooms.append(second_room)
        context = session_context(self.store.appointment, second_room)
        await self.manager.snapshot(context)
        engine = self.manager._sessions[second_room.room_id].engine
        engine._clock = self.clock
        engine.limiter = self.engine.limiter
        await engine.flush()
        self.assertTrue(engine.snapshot.deferral_limit_reached)
        response = await self.client.patch(self.path, json={"room_name": second_room.room_id,
            "expected_version": engine.snapshot.version, "operation": "resume"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(self.manager._resume_times), 2)
        self.assertEqual(len(self.llm.calls), 1)

    async def test_room_throttle_survives_idle_engine_cache_eviction(self):
        await self.capped()
        self.manager.max_sessions = 1
        limiter = self.engine.limiter
        self.assertEqual((await self.resume()).status_code, 200)
        self.clock.advance(5)
        await self.engine.flush()
        self.assertTrue(self.engine.idle)
        previous_engine = self.engine
        other_room = deepcopy(self.store.room)
        other_room.room_id = "synthetic-eviction-room"
        self.store.rooms.append(other_room)
        await self.manager.snapshot(session_context(self.store.appointment, other_room))
        self.assertTrue(previous_engine._closed)
        await self.manager._sessions[other_room.room_id].engine.flush()
        await self.get()
        self.engine = self.manager._sessions[self.room].engine
        self.engine._clock, self.engine.limiter = self.clock, limiter
        self.store.add_source("Thông tin mới")
        self.llm.outputs.append(ProviderUnavailable())
        self.manager.offer(self.store.appointment.id, self.room)
        from tests import live_scribe_fixtures as fixtures
        await fixtures.finish_handoffs(self.manager)
        await self.engine.flush()
        self.assertTrue(self.engine.snapshot.deferral_limit_reached)
        self.assertEqual((await self.resume()).status_code, 429)

    async def test_stale_version_returns_409_and_does_not_clear_episode_or_consume_throttle(self):
        capped = await self.capped()
        response = await self.resume(capped["version"] - 1)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["detail"], "live_scribe_stale_version")
        self.assertEqual(self.engine.snapshot.version, capped["version"])
        self.assertTrue(self.engine.snapshot.deferral_limit_reached)
        self.assertFalse(self.manager._resume_times)
        self.assertEqual(len(self.llm.calls), 1)

    async def test_resume_denies_other_doctors_patients_receptionists_and_admins(self):
        await self.capped()
        version = self.engine.snapshot.version
        for role in UserRole:
            with self.subTest(role=role):
                actor = SimpleNamespace(id=uuid4(), role=role, is_active=True)
                self.app.dependency_overrides[get_current_user] = lambda actor=actor: actor
                self.assertEqual((await self.resume(version)).status_code, 403)
        self.assertEqual(self.engine.snapshot.version, version)
        self.assertFalse(self.manager._resume_times)
        self.assertEqual(len(self.llm.calls), 1)

    async def test_resume_requires_ceiling_and_strict_payload(self):
        first = (await self.get()).json()
        self.engine = self.manager._sessions[self.room].engine
        self.assertEqual((await self.resume(first["version"])).status_code, 409)
        self.assertFalse(self.manager._resume_times)
        for extra in ({"field": "ket_luan"}, {"value": "ignored?"}, {"expected_version": "0"}):
            with self.subTest(extra=extra):
                self.assertEqual((await self.resume(**extra)).status_code, 422)

    async def test_edits_and_unlock_keep_ceiling_and_locks_survive_resume(self):
        await self.capped()
        edited = await self.client.patch(self.path, json={"room_name": self.room, "operation": "edit",
            "expected_version": self.engine.snapshot.version, "field": "ket_luan", "value": "Bác sĩ kiểm tra"})
        self.assertTrue(edited.json()["can_resume"])
        self.assertTrue(edited.json()["deferral_limit_reached"])
        self.assertIsNone(self.engine._timer)
        unlocked = await self.client.patch(self.path, json={"room_name": self.room, "operation": "unlock",
            "expected_version": self.engine.snapshot.version, "field": "ket_luan"})
        self.assertTrue(unlocked.json()["can_resume"])
        self.assertIsNone(self.engine._timer)
        await self.client.patch(self.path, json={"room_name": self.room, "operation": "edit",
            "expected_version": self.engine.snapshot.version, "field": "trieu_chung", "value": "Nội dung bác sĩ"})
        self.clock.advance(5)
        resumed = await self.resume()
        self.assertIn("trieu_chung", resumed.json()["locked_fields"])
        await self.engine.flush()
        self.assertEqual(self.engine.state.trieu_chung[0].text, "Nội dung bác sĩ")

    async def test_atomic_expected_version_is_checked_inside_engine_update_lock(self):
        await self.capped()
        version = self.engine.snapshot.version
        async with self.engine._update_lock:
            task = asyncio.create_task(self.engine.request_resume(expected_version=version))
            await asyncio.sleep(0)
            self.engine._change_locked(locked_fields=["ket_luan"])
        with self.assertRaises(ScribeVersionConflict):
            await task
        self.assertTrue(self.engine.snapshot.deferral_limit_reached)

    async def test_resume_waits_for_retiring_capped_worker_without_losing_its_timer(self):
        self.clock = core.Clock()
        self.manager.config = self.manager.config.model_copy(update={"max_consecutive_deferrals": 1})
        self.store.add_source()
        self.llm.outputs.append(ProviderUnavailable(10))
        await self.get()
        self.engine = self.manager._sessions[self.room].engine
        self.engine._clock = self.clock
        self.engine.limiter = ProcessRateLimiter(100, clock=self.clock)
        original = self.engine.on_update
        publishing, release = asyncio.Event(), asyncio.Event()

        async def delayed_publish(snapshot):
            if snapshot.deferral_limit_reached:
                publishing.set()
                await release.wait()
            await original(snapshot)

        self.engine.on_update = delayed_publish
        draining = asyncio.create_task(self.engine.flush())

        async def cancel_drain():
            release.set()
            draining.cancel()
            await asyncio.gather(draining, return_exceptions=True)

        self.addAsyncCleanup(cancel_drain)
        await asyncio.wait_for(publishing.wait(), 1)
        resuming = asyncio.create_task(self.resume())
        await asyncio.sleep(0)
        self.assertFalse(resuming.done())
        release.set()
        response = await asyncio.wait_for(resuming, 1)
        await draining
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["can_resume"])
        self.assertEqual(len(self.llm.calls), 1)
        self.assertIsNotNone(self.engine._timer)
        self.clock.advance(10)
        await self.engine.flush()
        self.assertEqual(self.engine.pending_count, 0)

    async def test_shutdown_cancels_resumed_timer_before_shared_provider(self):
        await self.capped()
        await self.resume()
        self.assertIsNotNone(self.engine._timer)
        closed = []

        async def close_provider():
            self.assertTrue(self.engine._closed)
            self.assertIsNone(self.engine._timer)
            self.assertEqual(self.llm.active, 0)
            closed.append(True)

        self.llm.aclose = close_provider
        await self.manager.aclose()
        await self.manager.aclose()
        self.assertEqual(closed, [True])
        self.assertEqual(len(self.llm.calls), 1)
