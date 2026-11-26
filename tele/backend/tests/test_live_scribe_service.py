"""No real provider/DB: post-commit safety, durable restart and session ownership."""

import asyncio
from copy import deepcopy
from datetime import timedelta
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

from fastapi import HTTPException

from app.core.config import settings as app_settings
from app.repositories.transcript_repository import TranscriptRepository
from app.services.transcript_service import TranscriptService
from app.services.live_scribe_service import LiveScribeService, LiveScribeSessionManager, session_context
from app.schemas.live_scribe import EditRequest, UnlockRequest
from app.services.live_scribe.llm.base import ProviderUnavailable
from tests import live_scribe_fixtures as fixtures
from tests import test_live_scribe_core as core


class LiveSessionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.store = fixtures.MemoryStore()
        limiter = patch("app.services.live_scribe.rate_limiter._process_limiter", None)
        limiter.start()
        self.addCleanup(limiter.stop)

    def manager(self, llm=None, **options):
        manager = LiveScribeSessionManager(self.store.sessions, fixtures.settings(**options),
                                            provider=llm or core.FakeLLM(), repository_factory=self.store.repositories)
        self.addAsyncCleanup(manager.aclose)
        return manager

    def context(self):
        return session_context(self.store.appointment, self.store.room)

    async def test_empty_read_does_not_infer_and_unchanged_poll_is_compact(self):
        llm = core.FakeLLM()
        manager = self.manager(llm)
        first = await manager.snapshot(self.context())
        self.assertEqual(first["version"], 0)
        self.assertEqual(first["processed_cursor"]["count"], 0)
        self.assertFalse(llm.calls)
        self.assertEqual(await manager.snapshot(self.context(), 0), {"version": 0, "unchanged": True})
        self.assertEqual(len(self.store.drafts), 1)

    async def test_handoff_recovers_prior_missed_segments_and_keeps_rooms_separate(self):
        first = self.store.add_source()
        second = self.store.add_source("Tôi chưa uống thuốc")
        llm = core.FakeLLM(core.response(text="Đau răng"))
        manager = self.manager(llm)
        manager.offer(self.store.appointment.id, self.store.room.room_id)
        await fixtures.finish_handoffs(manager)
        entry = manager._sessions[self.store.room.room_id]
        await entry.engine.flush()
        self.assertEqual({item.id for item in entry.engine.transcript}, {first.id, second.id})
        self.assertEqual(entry.engine.snapshot.processed_count, 2)
        other_room = deepcopy(self.store.room)
        other_room.room_id = f"appointment-{self.store.appointment.id}-session-{uuid4().hex}"
        self.store.rooms.append(other_room)
        other = await manager.snapshot(session_context(self.store.appointment, other_room))
        self.assertNotEqual(other["room_name"], self.store.room.room_id)
        self.assertEqual(len(manager._sessions), 2)
        self.assertIs(manager._sessions[other_room.room_id].engine.llm, entry.engine.llm)

    async def test_restarts_restore_locks_cursor_and_new_earlier_sorting_input(self):
        first = self.store.add_source()
        manager = self.manager(core.FakeLLM(core.response(text="Đau răng")))
        initial = await manager.snapshot(self.context())
        engine = manager._sessions[self.store.room.room_id].engine
        await engine.flush()
        edited = await manager.patch(self.context(), EditRequest(room_name=self.store.room.room_id, operation="edit",
                                  field="trieu_chung", value="Bác sĩ đã sửa", expected_version=engine.snapshot.version))
        self.assertIn("trieu_chung", edited["locked_fields"])
        await manager.aclose()
        late = self.store.add_source("Thông tin đến muộn", created_at=first.created_at - timedelta(seconds=1))
        resumed = self.manager(core.FakeLLM(core.response(text="Không được ghi đè")))
        restored = await resumed.snapshot(self.context())
        self.assertEqual(restored["processed_count"], 1)
        self.assertEqual(restored["pending_count"], 1)
        engine = resumed._sessions[self.store.room.room_id].engine
        self.assertEqual([item.id for item in engine.transcript], [first.id, late.id])
        await engine.flush()
        self.assertEqual(engine.state.trieu_chung[0].text, "Bác sĩ đã sửa")
        self.assertEqual(engine.snapshot.processed_count, 2)
        self.assertEqual(self.store.drafts[self.store.room.room_id].processed_cursor, [str(first.id), str(late.id)])

    async def test_stale_patch_is_409_and_empty_edit_is_locked(self):
        manager = self.manager()
        await manager.snapshot(self.context())
        edited = await manager.patch(self.context(), EditRequest(room_name=self.store.room.room_id, operation="edit",
                                      field="ket_luan", value="", expected_version=0))
        self.assertIn("ket_luan", edited["locked_fields"])
        with self.assertRaises(HTTPException) as error:
            await manager.patch(self.context(), EditRequest(room_name=self.store.room.room_id, operation="edit",
                                 field="ket_luan", value="stale", expected_version=0))
        self.assertEqual(error.exception.status_code, 409)
        unlocked = await manager.patch(self.context(), UnlockRequest(room_name=self.store.room.room_id, operation="unlock",
                                        field="ket_luan", expected_version=edited["version"]))
        self.assertNotIn("ket_luan", unlocked["locked_fields"])

    async def test_manual_edit_during_inference_is_authoritative(self):
        self.store.add_source()
        llm = core.FakeLLM(core.response(text="Cũ"))
        llm.release = asyncio.Event()
        manager = self.manager(llm)
        await manager.snapshot(self.context())
        engine = manager._sessions[self.store.room.room_id].engine
        task = asyncio.create_task(engine.flush())
        await asyncio.wait_for(llm.started.wait(), 1)
        await manager.patch(self.context(), EditRequest(room_name=self.store.room.room_id, operation="edit",
                              field="trieu_chung", value="Bác sĩ sửa", expected_version=engine.snapshot.version))
        llm.release.set()
        await task
        self.assertEqual(engine.state.trieu_chung[0].text, "Bác sĩ sửa")
        self.assertEqual(self.store.drafts[self.store.room.room_id].content["draft"]["trieu_chung"][0]["text"], "Bác sĩ sửa")

    async def test_finalize_requires_room_closure_and_returns_without_slow_llm(self):
        self.store.add_source()
        llm = core.FakeLLM(core.response(text="Đau răng"))
        llm.release = asyncio.Event()
        manager = self.manager(llm)
        service = LiveScribeService(self.store.repositories(), manager)
        with self.assertRaises(HTTPException) as error:
            await service.finalize(self.store.appointment.id, self.store.room.room_id, self.store.doctor)
        self.assertEqual(error.exception.status_code, 409)
        self.assertFalse(self.store.drafts)
        self.store.room.ended_at = self.store.start + timedelta(seconds=10)
        result = await asyncio.wait_for(service.finalize(self.store.appointment.id, self.store.room.room_id, self.store.doctor), 0.5)
        self.assertTrue(result["finalize_requested"])
        self.assertFalse(result["final"])
        await asyncio.wait_for(llm.started.wait(), 1)
        llm.release.set()
        engine = manager._sessions[self.store.room.room_id].engine
        await engine.flush()
        self.assertTrue(engine.snapshot.final)
        count = len(llm.calls)
        await service.finalize(self.store.appointment.id, self.store.room.room_id, self.store.doctor)
        self.assertEqual(len(llm.calls), count)
        self.assertEqual(self.store.appointment.status, "confirmed")

    async def test_finalization_recovers_approved_scope_and_late_segments(self):
        self.store.add_source("Too old", created_at=self.store.start - timedelta(seconds=1))
        included = self.store.add_source("Later or overlapping session: approved scope limitation")
        self.store.room.revoked_at = self.store.start + timedelta(seconds=30)
        self.store.room.end_reason = "completed"
        manager = self.manager(core.FakeLLM(core.response(), core.response()))
        service = LiveScribeService(self.store.repositories(), manager)
        await service.finalize(self.store.appointment.id, self.store.room.room_id, self.store.doctor)
        engine = manager._sessions[self.store.room.room_id].engine
        await engine.flush()
        self.assertEqual([item.id for item in engine.transcript], [included.id])
        self.assertTrue(engine.snapshot.final)
        self.store.add_source("Delayed segment after end")
        manager.offer(self.store.appointment.id, self.store.room.room_id)
        await fixtures.finish_handoffs(manager)
        await engine.flush()
        self.assertTrue(engine.snapshot.final)
        self.assertEqual(engine.snapshot.processed_count, 2)

    async def test_failed_storage_is_visible_and_never_acknowledges_a_saved_edit(self):
        manager = self.manager()
        await manager.snapshot(self.context())
        self.store.fail_save = True
        with self.assertLogs("app.services.live_scribe_service", level="WARNING") as logs:
            with self.assertRaises(HTTPException) as error:
                await manager.patch(self.context(), EditRequest(room_name=self.store.room.room_id, operation="edit",
                                     field="ket_luan", value="SYNTHETIC_PRIVATE_TEXT", expected_version=0))
        self.assertEqual(error.exception.status_code, 503)
        self.assertNotIn("SYNTHETIC_PRIVATE_TEXT", str(logs.output))
        failed = await manager.snapshot(self.context())
        self.assertEqual(failed["storage_error"], "persistence_unavailable")
        self.store.fail_save = False
        recovered = await manager.snapshot(self.context(), failed["version"])
        self.assertIsNone(recovered["storage_error"])
        self.assertIn("ket_luan", self.store.drafts[self.store.room.room_id].locked_fields)

    async def test_shutdown_cancels_engines_before_closing_shared_provider(self):
        self.store.add_source()
        llm = core.FakeLLM()
        llm.release = asyncio.Event()
        manager = self.manager(llm)
        await manager.snapshot(self.context())
        engine = manager._sessions[self.store.room.room_id].engine
        task = asyncio.create_task(engine.flush())
        await asyncio.wait_for(llm.started.wait(), 1)
        closed = []
        async def close():
            self.assertEqual(llm.active, 0)
            self.assertTrue(engine._closed)
            closed.append(True)
        llm.aclose = close
        await manager.aclose()
        await asyncio.gather(task, return_exceptions=True)
        self.assertEqual(closed, [True])
        self.assertIsNone(engine._timer)
        await manager.aclose()
        self.assertEqual(closed, [True])

    async def test_deferral_ceiling_is_durable_and_still_accepts_new_segments(self):
        self.store.add_source()
        manager = self.manager(core.FakeLLM(ProviderUnavailable()), SCRIBE_MAX_CONSECUTIVE_DEFERRALS=1)
        await manager.snapshot(self.context())
        engine = manager._sessions[self.store.room.room_id].engine
        await engine.flush()
        self.assertTrue(engine.snapshot.deferral_limit_reached)
        version = engine.snapshot.version
        self.store.add_source("New stored input after limit")
        manager.offer(self.store.appointment.id, self.store.room.room_id)
        await fixtures.finish_handoffs(manager)
        response = await manager.snapshot(self.context(), version)
        self.assertEqual(response["pending_count"], 2)
        self.assertTrue(response["deferral_limit_reached"])
        self.assertEqual(response["status"], "waiting_provider")
        await manager.aclose()
        resumed_llm = core.FakeLLM()
        resumed = self.manager(resumed_llm)
        restored = await resumed.snapshot(self.context())
        self.assertTrue(restored["deferral_limit_reached"])
        self.assertEqual(restored["pending_count"], 2)
        self.assertFalse(resumed_llm.calls)

    async def test_idle_cache_eviction_closes_engine_and_reuses_provider(self):
        manager = self.manager(SCRIBE_MAX_SESSIONS=1)
        await manager.snapshot(self.context())
        first_engine = manager._sessions[self.store.room.room_id].engine
        room = deepcopy(self.store.room)
        room.room_id = f"appointment-{self.store.appointment.id}-session-{uuid4().hex}"
        self.store.rooms.append(room)
        await manager.snapshot(session_context(self.store.appointment, room))
        self.assertTrue(first_engine._closed)
        self.assertEqual(len(manager._sessions), 1)
        self.assertEqual(len(self.store.drafts), 2)

    async def test_busy_cache_is_not_evicted_and_persisted_input_remains_recoverable(self):
        self.store.add_source()
        manager = self.manager(SCRIBE_MAX_SESSIONS=1)
        await manager.snapshot(self.context())
        room = deepcopy(self.store.room)
        room.room_id = "another-recorded-room"
        with self.assertRaises(HTTPException) as error:
            await manager.snapshot(session_context(self.store.appointment, room))
        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(manager._sessions[self.store.room.room_id].engine.pending_count, 1)
        self.assertEqual(len(self.store.sources), 1)

    async def test_offers_coalesce_while_source_loading_is_slow(self):
        self.store.add_source()
        manager = self.manager()
        release, started = asyncio.Event(), asyncio.Event()
        original = fixtures.MemoryRepository.session_segments
        async def slow(repository, *args):
            started.set()
            await release.wait()
            return await original(repository, *args)
        with patch.object(fixtures.MemoryRepository, "session_segments", slow):
            manager.offer(self.store.appointment.id, self.store.room.room_id)
            await asyncio.wait_for(started.wait(), 1)
            self.store.add_source("Second segment during slow read")
            for _ in range(20):
                manager.offer(self.store.appointment.id, self.store.room.room_id)
            self.assertEqual(len(manager._handoffs), 1)
            release.set()
            await fixtures.finish_handoffs(manager)
        self.assertEqual(manager._sessions[self.store.room.room_id].engine.pending_count, 2)

    async def test_older_failed_notification_cannot_downgrade_latest_state(self):
        manager = self.manager()
        await manager.snapshot(self.context())
        entry = manager._sessions[self.store.room.room_id]
        old = entry.engine.snapshot
        await entry.engine.apply_doctor_edit("ket_luan", "Newest edit")
        latest = entry.engine.snapshot
        entry.storage_error = "persistence_unavailable"
        await manager._persist(entry, old)
        row = self.store.drafts[self.store.room.room_id]
        self.assertEqual(row.version, latest.version)
        self.assertEqual(row.content["draft"]["ket_luan"][0]["text"], "Newest edit")


class IngestIsolationTests(unittest.IsolatedAsyncioTestCase):
    setUp = LiveSessionTests.setUp
    manager = LiveSessionTests.manager
    context = LiveSessionTests.context

    def ingest(self):
        events = []
        db = SimpleNamespace(scalar=AsyncMock(return_value=self.store.room),
                             commit=AsyncMock(), refresh=AsyncMock(), rollback=AsyncMock())
        def add(row):
            events.append("add")
            row.id = uuid4()
            saved = self.store.add_source(row.text, row.speaker, source_id=row.id)
            row.created_at = saved.created_at
        async def commit():
            events.append("commit")
        async def refresh(row):
            events.append("refresh")
        db.add, db.commit.side_effect, db.refresh.side_effect = add, commit, refresh
        service = TranscriptService(TranscriptRepository(db), SimpleNamespace())
        payload = SimpleNamespace(room_name=self.store.room.room_id, speaker="patient", text="SYNTHETIC_PRIVATE_TEXT",
                                  start_ts=1.0, end_ts=2.0)
        return service, db, payload, events

    async def test_flag_off_keeps_commit_path_and_creates_no_scribe_work(self):
        service, db, payload, events = self.ingest()
        with patch.object(app_settings, "LIVE_SCRIBE_ENABLED", False), patch(
            "app.services.live_scribe_service.get_live_scribe_manager"
        ) as factory:
            saved = await service.ingest_segment(payload)
        self.assertEqual(events, ["add", "commit", "refresh"])
        factory.assert_not_called()
        self.assertEqual(saved.text, payload.text)
        db.commit.assert_awaited_once()
        db.rollback.assert_not_called()

    async def test_scheduling_failure_cannot_rollback_or_fail_ingest(self):
        service, db, payload, events = self.ingest()
        manager = SimpleNamespace(offer=Mock(side_effect=RuntimeError("SYNTHETIC_PRIVATE_TEXT")))
        with patch.object(app_settings, "LIVE_SCRIBE_ENABLED", True), patch(
            "app.services.live_scribe_service.get_live_scribe_manager", return_value=manager
        ), self.assertLogs("app.services.transcript_service", level="WARNING") as logs:
            await service.ingest_segment(payload)
        self.assertEqual(events, ["add", "commit", "refresh"])
        self.assertNotIn("SYNTHETIC_PRIVATE_TEXT", str(logs.output))
        db.rollback.assert_not_called()

    async def test_failed_handoff_logging_cannot_fail_committed_ingest(self):
        service, db, payload, events = self.ingest()
        with patch.object(app_settings, "LIVE_SCRIBE_ENABLED", True), patch(
            "app.services.live_scribe_service.get_live_scribe_manager", side_effect=RuntimeError("handoff failed")
        ), patch("app.services.transcript_service.logger.warning", side_effect=RuntimeError("logger failed")):
            saved = await service.ingest_segment(payload)
        self.assertEqual(saved.text, payload.text)
        self.assertEqual(events, ["add", "commit", "refresh"])
        db.rollback.assert_not_called()

    async def test_ingest_returns_before_blocked_provider_and_handoff_uses_separate_sessions(self):
        service, db, payload, events = self.ingest()
        llm = core.FakeLLM()
        llm.release = asyncio.Event()
        manager = self.manager(llm, SCRIBE_DEBOUNCE_SEC=0)
        real_offer = manager.offer
        def offer(appointment_id, room_name):
            self.assertEqual(events, ["add", "commit", "refresh"])
            events.append("offer")
            real_offer(appointment_id, room_name)
        with patch.object(app_settings, "LIVE_SCRIBE_ENABLED", True), patch(
            "app.services.live_scribe_service.get_live_scribe_manager", return_value=SimpleNamespace(offer=offer)
        ):
            await asyncio.wait_for(service.ingest_segment(payload), 0.5)
        self.assertEqual(events[-1], "offer")
        await asyncio.wait_for(llm.started.wait(), 1)
        self.assertEqual(llm.active, 1)
        self.assertGreater(self.store.sessions_opened, 0)
        db.commit.assert_awaited_once()
        db.rollback.assert_not_called()

    async def test_failed_scribe_storage_is_recovered_on_next_segment(self):
        service, db, payload, _ = self.ingest()
        manager = self.manager()
        self.store.fail_create = True
        with patch.object(app_settings, "LIVE_SCRIBE_ENABLED", True), patch(
            "app.services.live_scribe_service.get_live_scribe_manager", return_value=manager
        ), self.assertLogs("app.services.live_scribe_service", level="WARNING") as logs:
            await service.ingest_segment(payload)
            await fixtures.finish_handoffs(manager)
        self.assertNotIn("SYNTHETIC_PRIVATE_TEXT", str(logs.output))
        self.assertEqual(len(self.store.sources), 1)
        self.store.fail_create = False
        self.store.add_source("Second persisted segment")
        manager.offer(self.store.appointment.id, self.store.room.room_id)
        await fixtures.finish_handoffs(manager)
        engine = manager._sessions[self.store.room.room_id].engine
        await engine.flush()
        self.assertEqual(engine.snapshot.processed_count, 2)
        db.rollback.assert_not_called()

    async def test_failed_base_commit_never_hands_off(self):
        service, db, payload, _ = self.ingest()
        db.commit.side_effect = RuntimeError("base failure")
        with patch.object(app_settings, "LIVE_SCRIBE_ENABLED", True), patch(
            "app.services.live_scribe_service.get_live_scribe_manager"
        ) as factory, self.assertRaises(RuntimeError):
            await service.ingest_segment(payload)
        factory.assert_not_called()
