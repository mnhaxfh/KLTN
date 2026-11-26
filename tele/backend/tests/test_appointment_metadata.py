"""Appointment consistency regressions on disposable PostgreSQL schemas."""
import hashlib
import json
import os
import unittest
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

import httpx
from fastapi import FastAPI, HTTPException
from sqlalchemy import select

from app.models.appointment import Appointment, AppointmentStatus
from app.models.patient import Patient
from app.models.doctor import Doctor
from app.models.user import User, UserRole
from app.repositories.appointment_repository import AppointmentRepository
from app.services.appointment_metadata import appointment_outputs
from app.services.webhook_reconcile import reconcile_batch
from app.services.dentai_webhook import fingerprint
from tests import test_webhook_outbox as fixtures


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class AppointmentMetadataTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixtures.WebhookOutboxTests.asyncSetUp
    asyncTearDown = fixtures.WebhookOutboxTests.asyncTearDown
    events = fixtures.WebhookOutboxTests.events
    enqueue = fixtures.WebhookOutboxTests.enqueue

    def metadata(self, **changes):
        value = {"patient_external_id": "dentai_patient", "doctor_external_id": "dentai_doctor",
                 "patient_display_name": "Quang Minh", "doctor_display_name": "Bác sĩ mới",
                 "has_ai_context": True, "context_ref": {"case_ref": "case_explicit", "image_ref": "image_explicit"}}
        value.update(changes)
        return value

    async def remote(self, **changes):
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            data = await self.service._build_appointment_data(row, db)
        metadata = self.metadata(**changes)
        ref = metadata["context_ref"]
        return {str(self.appt_id): {"sequence": 0, "appointment_hash": fingerprint(data),
                "context_hash": hashlib.sha256(json.dumps(ref, sort_keys=True, separators=(",", ":")).encode()).hexdigest(),
                "display_metadata": metadata}}

    async def outputs(self, remote=None, error=None):
        async with self.factory() as db:
            rows = await AppointmentRepository(db).list_for_user(SimpleNamespace(role=UserRole.receptionist))
            with patch("app.services.appointment_metadata.DentAIClient.get_appointment_metadata",
                       AsyncMock(return_value=remote, side_effect=error)) as fetch:
                result = await appointment_outputs(rows, db)
                await db.commit()
        return result, fetch

    async def test_read_updates_names_and_ai_flag_without_writing_or_changing_business_state(self):
        result, _ = await self.outputs(await self.remote())
        self.assertEqual(result[0].patient_name, "Quang Minh")
        self.assertEqual(result[0].doctor_name, "Bác sĩ mới")
        self.assertTrue(result[0].has_ai_context)
        self.assertFalse(result[0].metadata_sync_pending)
        self.assertEqual(result[0].status, "confirmed")
        self.assertIsNone(result[0].reason)
        async with self.factory() as db:
            self.assertEqual((await db.get(Patient, self.patient_id)).full_name, "Test patient")
            self.assertIsNone((await db.get(Appointment, self.appt_id)).sync_context)
        self.assertEqual(await self.events(), [])

    async def test_outage_malformed_old_server_and_stale_projection_fall_back(self):
        values = [{}, {str(self.appt_id): []}, {str(self.appt_id): {"display_metadata": "invalid"}}]
        stale = await self.remote()
        stale[str(self.appt_id)]["sequence"] = -1
        values.append(stale)
        for remote in values:
            result, _ = await self.outputs(remote)
            self.assertEqual(result[0].patient_name, "Test patient")
            self.assertTrue(result[0].metadata_sync_pending)
        result, _ = await self.outputs(error=HTTPException(503, "unavailable"))
        self.assertEqual(result[0].patient_name, "Test patient")
        self.assertTrue(result[0].metadata_sync_pending)

    async def test_foreign_patient_or_doctor_metadata_is_ignored(self):
        for changes in ({"patient_external_id": "other_patient"}, {"doctor_external_id": "other_doctor"}):
            result, _ = await self.outputs(await self.remote(**changes))
            self.assertEqual(result[0].patient_name, "Test patient")
            self.assertFalse(result[0].has_ai_context)
            self.assertTrue(result[0].metadata_sync_pending)

    async def test_native_tele_accounts_do_not_fetch_linked_metadata(self):
        async with self.factory() as db:
            user = await db.get(User, self.patient_id)
            user.identity_source = None
            user.external_user_id = None
            await db.commit()
        result, fetch = await self.outputs({})
        fetch.assert_not_awaited()
        self.assertEqual(result[0].patient_name, "Test patient")
        self.assertFalse(result[0].metadata_sync_pending)

    async def test_batches_are_bounded_and_receptionist_order_is_descending(self):
        async with self.factory() as db:
            db.add_all([Appointment(id=uuid4(), patient_id=self.patient_id, doctor_id=self.doctor_id,
                scheduled_at=datetime(2026, 10, 1, 18, i % 60, tzinfo=timezone.utc), status=AppointmentStatus.confirmed)
                for i in range(100)])
            await db.commit()
        result, fetch = await self.outputs({})
        self.assertEqual(len(result), 101)
        self.assertEqual(sorted(len(call.args[0]) for call in fetch.await_args_list), [1, 100])
        self.assertEqual([row.scheduled_at for row in result], sorted((row.scheduled_at for row in result), reverse=True))

    async def test_vietnam_date_boundaries_and_patient_doctor_order(self):
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            row.created_at = datetime(2026, 9, 29, tzinfo=timezone.utc)
            row.scheduled_at = datetime(2026, 9, 30, 17, 30, tzinfo=timezone.utc)  # Oct 1 00:30 VN
            second = Appointment(id=uuid4(), patient_id=self.patient_id, doctor_id=self.doctor_id,
                scheduled_at=datetime(2026, 10, 1, 16, 59, tzinfo=timezone.utc), status=AppointmentStatus.confirmed,
                created_at=datetime(2026, 9, 30, tzinfo=timezone.utc))
            outside = Appointment(id=uuid4(), patient_id=self.patient_id, doctor_id=self.doctor_id,
                scheduled_at=datetime(2026, 10, 1, 17, tzinfo=timezone.utc), status=AppointmentStatus.confirmed)
            db.add_all([second, outside]); await db.commit()
            repo = AppointmentRepository(db)
            rows = await repo.list_for_user(SimpleNamespace(role=UserRole.receptionist),
                from_date=date(2026, 10, 1), to_date=date(2026, 10, 1))
            self.assertEqual([r.id for r in rows], [second.id, self.appt_id])
            for role, uid in ((UserRole.patient, self.patient_id), (UserRole.doctor, self.doctor_id)):
                rows = await repo.list_for_user(SimpleNamespace(role=role, id=uid),
                    from_date=date(2026, 10, 1), to_date=date(2026, 10, 1))
                expected = [second.id, self.appt_id] if role == UserRole.patient else [self.appt_id, second.id]
                self.assertEqual([r.id for r in rows], expected)

    async def test_patient_http_lists_newest_booking_first_across_filters_and_reload(self):
        from app.api.appointment import router
        from app.core.dependencies import get_current_user
        from app.db.session import get_db

        now = datetime.now(timezone.utc)
        ids = [UUID(int=index + 1) for index in range(12)]
        async with self.factory() as db:
            old = await db.get(Appointment, self.appt_id)
            old.created_at = now - timedelta(days=20)
            old.scheduled_at = now + timedelta(days=40)
            db.add_all([Appointment(id=uid, patient_id=self.patient_id, doctor_id=self.doctor_id,
                created_at=now - timedelta(days=12 - index),
                scheduled_at=now + timedelta(days=1 if index == 10 else 30 + index),
                status=AppointmentStatus.pending if index % 2 else AppointmentStatus.confirmed)
                for index, uid in enumerate(ids)])
            await db.commit()

        async def user():
            return SimpleNamespace(role=UserRole.patient, id=self.patient_id)
        async def session():
            async with self.factory() as db:
                yield db
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_current_user] = user
        app.dependency_overrides[get_db] = session
        with patch("app.services.appointment_metadata.DentAIClient.get_appointment_metadata", AsyncMock(return_value={})):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                for _ in range(2):
                    response = await client.get("/appointments")
                    self.assertEqual(response.status_code, 200, response.text)
                    self.assertEqual([a["id"] for a in response.json()],
                        [str(uid) for uid in reversed(ids)] + [str(self.appt_id)])
                pending = await client.get("/appointments", params={"status": "pending"})
                self.assertEqual(pending.status_code, 200, pending.text)
                self.assertEqual([a["id"] for a in pending.json()],
                    [str(uid) for uid in reversed(ids[1::2])])
                day = (now + timedelta(days=41, hours=7)).date().isoformat()
                ranged = await client.get("/appointments", params={"from_date": day, "to_date": day})
                self.assertEqual(ranged.status_code, 200, ranged.text)
                self.assertEqual([a["id"] for a in ranged.json()], [str(ids[-1])])

    async def test_patient_equal_created_timestamps_are_stable_and_upcoming_stays_nearest_first(self):
        now = datetime.now(timezone.utc)
        near_id, far_id = UUID(int=1), UUID(int=2)
        async with self.factory() as db:
            old = await db.get(Appointment, self.appt_id)
            old.created_at = now - timedelta(days=1)
            old.scheduled_at = now + timedelta(days=3)
            db.add_all([
                Appointment(id=near_id, patient_id=self.patient_id, doctor_id=self.doctor_id,
                    created_at=now, scheduled_at=now + timedelta(days=1), status=AppointmentStatus.confirmed),
                Appointment(id=far_id, patient_id=self.patient_id, doctor_id=self.doctor_id,
                    created_at=now, scheduled_at=now + timedelta(days=2), status=AppointmentStatus.pending),
            ])
            await db.commit()
        for _ in range(2):
            async with self.factory() as db:
                repo = AppointmentRepository(db)
                rows = await repo.list_for_user(SimpleNamespace(role=UserRole.patient, id=self.patient_id))
                self.assertEqual([a.id for a in rows], [far_id, near_id, self.appt_id])
                upcoming = await repo.get_upcoming(self.patient_id)
                self.assertEqual([a.id for a in upcoming], [near_id, far_id, self.appt_id])

    async def test_http_checks_ownership_and_range_before_reading_metadata(self):
        from app.api.appointment import router
        from app.core.dependencies import get_current_user
        from app.db.session import get_db
        actor = SimpleNamespace(role=UserRole.patient, id=uuid4())
        async def user(): return actor
        async def session():
            async with self.factory() as db: yield db
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_current_user] = user
        app.dependency_overrides[get_db] = session
        with patch("app.services.appointment_metadata.DentAIClient.get_appointment_metadata", AsyncMock()) as fetch:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                self.assertEqual((await client.get(f"/appointments/{self.appt_id}")).status_code, 403)
                self.assertEqual((await client.get("/appointments")).json(), [])
                self.assertEqual((await client.get("/appointments?from_date=2026-10-02&to_date=2026-10-01")).status_code, 400)
            fetch.assert_not_awaited()

    async def test_reconcile_preview_apply_and_repeat_preserve_clinical_fields(self):
        remote = await self.remote(patient_legacy_report_name="Minh Quang")
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"appointments": remote}))) as client:
            preview = await reconcile_batch(factory=self.factory, client=client)
            self.assertEqual(preview["metadata_changes"], 3)
            async with self.factory() as db:
                patient = await db.get(Patient, self.patient_id)
                self.assertEqual(patient.full_name, "Test patient")
                self.assertIsNone(patient.dentai_legacy_report_name)
                patient.medical_history = "Doctor-edited history"
                patient.phone_number = "0123456789"
                await db.commit()
            result = await reconcile_batch(apply=True, factory=self.factory, client=client)
            self.assertEqual(result["metadata_changes"], 3)
            self.assertEqual(result["queued"], 0)
            repeat = await reconcile_batch(apply=True, reset=True, factory=self.factory, client=client)
            self.assertEqual(repeat["metadata_changes"], 0)
        async with self.factory() as db:
            patient = await db.get(Patient, self.patient_id)
            self.assertEqual(patient.full_name, "Quang Minh")
            self.assertEqual(patient.dentai_legacy_report_name, "Minh Quang")
            self.assertEqual(patient.medical_history, "Doctor-edited history")
            self.assertEqual(patient.phone_number, "0123456789")
            self.assertEqual((await db.get(Appointment, self.appt_id)).sync_context, self.metadata()["context_ref"])
        result, _ = await self.outputs(error=HTTPException(503, "unavailable"))
        self.assertTrue(result[0].has_ai_context)

    async def test_reconcile_rejects_foreign_identity_and_conflicting_reference(self):
        for changes in ({"patient_external_id": "other_patient"}, {"doctor_external_id": "other_doctor"}):
            remote = await self.remote(**changes)
            async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"appointments": remote}))) as client:
                result = await reconcile_batch(apply=True, reset=True, factory=self.factory, client=client)
            self.assertEqual(result["unresolved"][0]["code"], "display_identity_mismatch")
            self.assertEqual(result["metadata_changes"], 0)
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            row.sync_context = {"case_ref": "other_case", "image_ref": "other_image"}
            await db.commit()
        remote = await self.remote()
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"appointments": remote}))) as client:
            result = await reconcile_batch(apply=True, reset=True, factory=self.factory, client=client)
        self.assertEqual(result["unresolved"][0]["code"], "conflicting_context_reference")
        self.assertEqual(await self.events(), [])

    async def test_pending_events_defer_metadata_repair(self):
        await self.enqueue()
        remote = await self.remote()
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"appointments": remote}))) as client:
            result = await reconcile_batch(apply=True, factory=self.factory, client=client)
        self.assertEqual(result["busy"], 1)
        self.assertEqual(result["metadata_changes"], 0)

    async def test_old_projection_cannot_backfill_context_but_business_repair_still_runs(self):
        remote = await self.remote()
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            row.sync_sequence = 2
            row.reason = "Updated on Tele"
            await db.commit()
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"appointments": remote}))) as client:
            result = await reconcile_batch(apply=True, factory=self.factory, client=client)
        self.assertEqual(result["metadata_changes"], 0)
        self.assertEqual(result["queued"], 1)
        data = json.loads((await self.events())[0].raw_body)["data"]
        self.assertEqual(data["reason"], "Updated on Tele")
        self.assertIsNone(data["context_ref"])

    async def test_reconcile_never_guesses_missing_or_invalid_image_reference(self):
        for changes, code in (({"context_ref": None}, "historical_context_requires_reference"),
                              ({"has_ai_context": False}, "invalid_context_metadata")):
            remote = await self.remote(**changes)
            async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"appointments": remote}))) as client:
                result = await reconcile_batch(apply=True, reset=True, factory=self.factory, client=client)
            self.assertEqual(result["unresolved"][0]["code"], code)
            self.assertEqual(result["metadata_changes"], 0)
        self.assertEqual(await self.events(), [])
