"""Doctor-only ASGI contracts, with existing auth dependencies and fake storage."""

import asyncio
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI

from app.api import live_scribe
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.core.security import create_access_token
from app.db.session import get_db
from app.models.user import UserRole
from app.services.live_scribe.llm.base import ProviderUnavailable, QuotaDeferred
from app.services.live_scribe_service import LiveScribeService, LiveScribeSessionManager
from tests import live_scribe_fixtures as fixtures
from tests import test_live_scribe_core as core


class LiveScribeApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.store = fixtures.MemoryStore()
        self.llm = core.FakeLLM()
        singleton = patch("app.services.live_scribe.rate_limiter._process_limiter", None)
        singleton.start()
        self.addCleanup(singleton.stop)
        enabled = patch.object(settings, "LIVE_SCRIBE_ENABLED", True)
        enabled.start()
        self.addCleanup(enabled.stop)
        self.manager = LiveScribeSessionManager(self.store.sessions, fixtures.settings(), provider=self.llm,
                                                repository_factory=self.store.repositories)
        self.addAsyncCleanup(self.manager.aclose)
        self.service = LiveScribeService(self.store.repositories(), self.manager)
        self.app = FastAPI()
        self.app.include_router(live_scribe.router, prefix="/api/v1")
        self.app.dependency_overrides[live_scribe.get_live_scribe_service] = lambda: self.service
        self.app.dependency_overrides[get_current_user] = lambda: self.store.doctor
        self.app.dependency_overrides[get_db] = lambda: AsyncMock()
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test.invalid")
        self.addAsyncCleanup(self.client.aclose)
        self.path = f"/api/v1/calls/{self.store.appointment.id}/live-scribe"
        self.room = self.store.room.room_id

    async def get(self, **params):
        return await self.client.get(self.path, params={"room_name": self.room, **params})

    async def test_capability_off_is_false_and_disabled_routes_do_no_scribe_work(self):
        self.app.dependency_overrides.pop(live_scribe.get_live_scribe_service)
        with patch.object(settings, "LIVE_SCRIBE_ENABLED", False), patch(
            "app.api.live_scribe.get_live_scribe_manager"
        ) as factory:
            capability = await self.client.get("/api/v1/calls/live-scribe/config")
            self.assertEqual(capability.json(), {"enabled": False})
            self.assertEqual((await self.get()).status_code, 404)
            self.assertEqual((await self.client.patch(self.path, json={"room_name": self.room,
                "operation": "edit", "field": "ket_luan", "value": "x", "expected_version": 0})).status_code, 404)
            self.assertEqual((await self.client.post(self.path + "/finalize", json={"room_name": self.room})).status_code, 404)
        factory.assert_not_called()
        self.assertFalse(self.store.drafts)
        self.assertFalse(self.llm.calls)

    async def test_get_full_snapshot_and_since_version_envelope(self):
        first = await self.get()
        self.assertEqual(first.status_code, 200)
        data = first.json()
        for name in ("draft", "locked_fields", "version", "status", "error_code", "retry_after_sec",
                     "processed_cursor", "pending_count", "deferral_limit_reached"):
            self.assertIn(name, data)
        unchanged = await self.get(since_version=data["version"])
        self.assertEqual(unchanged.json(), {"version": data["version"], "unchanged": True})
        self.assertEqual((await self.get(since_version=-1)).status_code, 422)

    async def test_storage_or_validation_exception_never_exposes_draft_values(self):
        with patch.object(self.manager, "snapshot", side_effect=ValueError("SYNTHETIC_PRIVATE_TEXT")), self.assertLogs(
            "app.api.live_scribe", level="WARNING") as logs:
            response = await self.get()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {"detail": "live_scribe_unavailable"})
        self.assertNotIn("SYNTHETIC_PRIVATE_TEXT", str(logs.output))

    async def test_source_ids_survive_full_json_response_and_reassignment_denies_cached_draft(self):
        source = self.store.add_source()
        self.llm.outputs.append(core.response(text="Đau răng"))
        await self.get()
        await self.manager._sessions[self.room].engine.flush()
        data = (await self.get()).json()
        self.assertEqual(data["draft"]["trieu_chung"][0]["source_segment_ids"], [str(source.id)])
        self.store.appointment.doctor_id = uuid4()
        self.assertEqual((await self.get()).status_code, 403)
        self.app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(
            id=self.store.appointment.doctor_id, role=UserRole.doctor, is_active=True)
        self.assertEqual((await self.get()).status_code, 403)

    async def test_transcript_route_retains_201_when_after_commit_scheduling_fails(self):
        from app.api import transcript
        from tests.test_live_scribe_service import IngestIsolationTests
        ingestion, db, payload, events = IngestIsolationTests.ingest(self)
        self.app.include_router(transcript.router, prefix="/api/v1")
        self.app.dependency_overrides[transcript.get_transcript_service] = lambda: ingestion
        with patch("app.services.live_scribe_service.get_live_scribe_manager", side_effect=RuntimeError("SYNTHETIC_PRIVATE_TEXT")), self.assertLogs(
            "app.services.transcript_service", level="WARNING") as logs:
            response = await self.client.post("/api/v1/calls/transcript-segments", json=vars(payload),
                                              headers={"X-Internal-Secret": settings.INTERNAL_API_SECRET})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json(), {"status": "ok"})
        self.assertEqual(events, ["add", "commit", "refresh"])
        db.rollback.assert_not_called()
        self.assertNotIn("SYNTHETIC_PRIVATE_TEXT", str(logs.output))

    async def test_patients_other_doctors_receptionists_and_admins_are_denied(self):
        for role in UserRole:
            actor = SimpleNamespace(id=uuid4(), role=role, is_active=True)
            self.app.dependency_overrides[get_current_user] = lambda actor=actor: actor
            self.assertEqual((await self.get()).status_code, 403)
            self.assertEqual((await self.client.patch(self.path, json={"room_name": self.room,
                "operation": "edit", "field": "ket_luan", "value": "x", "expected_version": 0})).status_code, 403)
            self.assertEqual((await self.client.post(self.path + "/finalize", json={"room_name": self.room})).status_code, 403)
        self.assertFalse(self.store.drafts)

    async def test_foreign_ambiguous_and_previous_doctor_rooms_are_denied(self):
        self.assertEqual((await self.get(room_name="foreign-room")).status_code, 404)
        self.store.rooms.append(self.store.room)
        self.assertEqual((await self.get()).status_code, 404)
        self.store.rooms.pop()
        self.store.room.doctor_user_id = uuid4()
        self.assertEqual((await self.get()).status_code, 403)

    async def test_edit_unlock_conflict_and_reject_unknown_field(self):
        first = (await self.get()).json()
        payload = {"room_name": self.room, "operation": "edit", "expected_version": first["version"],
                   "field": "ket_luan", "value": "Bác sĩ chỉnh sửa"}
        edited = await self.client.patch(self.path, json=payload)
        self.assertEqual(edited.status_code, 200)
        data = edited.json()
        self.assertIn("ket_luan", data["locked_fields"])
        self.assertEqual(data["draft"]["ket_luan"][0]["origin"], "doctor_edit")
        self.assertEqual((await self.client.patch(self.path, json=payload)).status_code, 409)
        self.assertEqual((await self.client.patch(self.path, json={**payload, "field": "doctor_diagnosis"})).status_code, 422)
        self.assertEqual((await self.client.patch(self.path, json={**payload, "extra": "ignored?"})).status_code, 422)
        unlocked = await self.client.patch(self.path, json={"room_name": self.room, "operation": "unlock",
                                          "expected_version": data["version"], "field": "ket_luan"})
        self.assertEqual(unlocked.status_code, 200)
        self.assertNotIn("ket_luan", unlocked.json()["locked_fields"])

    async def test_waiting_provider_and_quota_fields_round_trip_in_get(self):
        self.store.add_source()
        for failure, status in ((QuotaDeferred(60), "waiting_quota"), (ProviderUnavailable(), "waiting_provider")):
            await self.manager.aclose()
            self.store.drafts.clear()
            provider = core.FakeLLM(failure)
            provider.limiter_key = f"fake:{status}"
            self.manager = LiveScribeSessionManager(self.store.sessions, fixtures.settings(), provider=provider,
                                                    repository_factory=self.store.repositories)
            self.addAsyncCleanup(self.manager.aclose)
            self.service.manager = self.manager
            await self.get()
            engine = self.manager._sessions[self.room].engine
            await engine.flush()
            response = await self.get()
            self.assertEqual(response.status_code, 200)
            data = response.json()
            self.assertEqual(data["status"], status)
            self.assertGreater(data["retry_after_sec"], 0)
            self.assertEqual(data["processed_cursor"]["count"], 0)
            self.assertEqual(data["pending_count"], 1)
            if status == "waiting_provider":
                self.assertEqual(data["error_code"], "provider_unavailable")

    async def test_finalize_active_room_is_409_and_closed_room_is_202_without_clinical_save(self):
        active = await self.client.post(self.path + "/finalize", json={"room_name": self.room})
        self.assertEqual(active.status_code, 409)
        self.store.room.ended_at = self.store.start
        closed = await self.client.post(self.path + "/finalize", json={"room_name": self.room})
        self.assertEqual(closed.status_code, 202)
        self.assertTrue(closed.json()["finalize_requested"])
        self.assertEqual(self.store.appointment.status, "confirmed")

    async def test_existing_jwt_dependency_rejects_missing_inactive_and_revoked_credentials(self):
        self.app.dependency_overrides.pop(get_current_user)
        self.assertEqual((await self.get()).status_code, 401)
        actor = self.store.doctor
        actor.identity_source, actor.external_user_id = "dentai", "fake-doctor"
        db = AsyncMock()
        db.scalar.return_value = actor.id
        self.app.dependency_overrides[get_db] = lambda: db
        token = create_access_token(str(actor.id), "doctor", actor.security_version)
        with patch("app.core.dependencies.UserRepository", return_value=SimpleNamespace(get_by_id=AsyncMock(return_value=actor))), patch(
            "app.core.dependencies.DentAIClient", return_value=SimpleNamespace(get_account_state=AsyncMock(
                return_value=SimpleNamespace(active=True, version=actor.security_version, role="doctor")))):
            self.client.headers["Authorization"] = f"Bearer {token}"
            self.assertEqual((await self.get()).status_code, 200)
            db.scalar.assert_awaited_once()
            actor.is_active = False
            self.assertEqual((await self.get()).status_code, 401)
            actor.is_active = True
            actor.security_version += 1
            self.assertEqual((await self.get()).status_code, 401)

    async def test_linked_account_authority_is_not_bypassed(self):
        self.app.dependency_overrides.pop(get_current_user)
        actor = self.store.doctor
        actor.identity_source, actor.external_user_id = "dentai", "fake-doctor"
        self.client.headers["Authorization"] = "Bearer " + create_access_token(str(actor.id), "doctor", actor.security_version)
        with patch("app.core.dependencies.UserRepository", return_value=SimpleNamespace(get_by_id=AsyncMock(return_value=actor))), patch(
            "app.core.dependencies.DentAIClient", return_value=SimpleNamespace(get_account_state=AsyncMock(
                return_value=SimpleNamespace(active=False, version=actor.security_version, role="doctor")))):
            self.assertEqual((await self.get()).status_code, 401)
