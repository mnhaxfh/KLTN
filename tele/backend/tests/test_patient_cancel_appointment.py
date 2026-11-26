"""Patient cancellation, notifications and join races on isolated PostgreSQL."""
import asyncio
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException
from sqlalchemy import select

from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.medical_record import MedicalRecord
from app.models.notification import Notification
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.slot_repository import SlotRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.repositories.video_call_repository import VideoCallRepository
from app.schemas.appointment import AppointmentStatusUpdate
from app.services.appointment_service import AppointmentService
from app.services.dentai_webhook import DentAIWebhookService
from app.services.medical_record_service import MedicalRecordService
from app.services.video_service import VideoService
from tests import test_webhook_outbox as fixtures


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class PatientCancellationTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixtures.WebhookOutboxTests.asyncSetUp
    asyncTearDown = fixtures.WebhookOutboxTests.asyncTearDown
    events = fixtures.WebhookOutboxTests.events

    def patient(self):
        return SimpleNamespace(id=self.patient_id, role=UserRole.patient)

    async def cancel(self, actor=None):
        async with self.factory() as db:
            service = AppointmentService(AppointmentRepository(db), SlotRepository(db), db)
            return await service.update_status(self.appt_id,
                AppointmentStatusUpdate(status="cancelled", cancel_reason="Test cancellation"), actor or self.patient())

    async def add_slot_and_source_record(self, status):
        async with self.factory() as db:
            start = (datetime.now(timezone.utc) + timedelta(days=2)).replace(tzinfo=None, hour=8, minute=0, second=0, microsecond=0)
            schedule = DoctorSchedule(doctor_id=self.doctor_id, work_date=start.date())
            db.add(schedule)
            await db.flush()
            slot = DoctorTimeSlot(schedule_id=schedule.id, doctor_id=self.doctor_id,
                start_time=start, end_time=start + timedelta(minutes=30), status="BOOKED")
            db.add(slot)
            await db.flush()
            appointment = await db.get(Appointment, self.appt_id)
            appointment.slot_id = slot.id
            appointment.status = status
            record = MedicalRecord(patient_id=self.patient_id, appointment_id=self.appt_id,
                source="dentai", dental_case_id=7, ai_diagnosis_text="AI preview")
            db.add(record)
            await db.commit()
            return slot.id, record.id

    async def assert_valid_cancellation(self, status):
        slot_id, record_id = await self.add_slot_and_source_record(status)
        with patch("app.services.notification_service.NotificationService.notify", AsyncMock()):
            await self.cancel()
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appt_id)
            slot = await db.get(DoctorTimeSlot, slot_id)
            record = await db.get(MedicalRecord, record_id)
            self.assertEqual(appointment.status, AppointmentStatus.cancelled)
            self.assertEqual(getattr(slot.status, "value", slot.status), "AVAILABLE")
            self.assertIsNone(record.appointment_id)
            self.assertEqual(record.ai_diagnosis_text, "AI preview")
        events = await self.events()
        self.assertEqual([e.event_type for e in events], ["appointment.updated"])
        self.assertEqual(json.loads(events[0].raw_body)["data"]["status"], "cancelled")

    async def test_pending_cancel_releases_slot_detaches_preview_and_enqueues(self):
        await self.assert_valid_cancellation(AppointmentStatus.pending)

    async def test_confirmed_cancel_releases_slot_detaches_preview_and_enqueues(self):
        await self.assert_valid_cancellation(AppointmentStatus.confirmed)

    async def test_patient_cancel_notifies_assigned_doctor_and_active_receptionists(self):
        active_id, inactive_id = uuid4(), uuid4()
        async with self.factory() as db:
            for uid, active in ((active_id, True), (inactive_id, False)):
                db.add(User(id=uid, email=f"{uid}@test.invalid", hashed_password="test",
                    role=UserRole.receptionist, is_active=active))
            await db.commit()
        with patch("app.services.notification_service.manager.send_to_user", AsyncMock()) as socket:
            await self.cancel()
        expected = {self.patient_id, self.doctor_id, active_id}
        async with self.factory() as db:
            notifications = (await db.scalars(select(Notification))).all()
            self.assertEqual({n.user_id for n in notifications}, expected)
            self.assertEqual(len(notifications), 3)
            self.assertTrue(all(n.type == "APPOINTMENT" and n.data["status"] == "cancelled"
                and n.data["appointment_id"] == str(self.appt_id) for n in notifications))
        self.assertEqual({call.args[0] for call in socket.await_args_list}, {str(uid) for uid in expected})

    async def test_http_permissions_required_reason_and_owner_success(self):
        from app.api.appointment import router
        from app.core.dependencies import get_current_user
        from app.db.session import get_db
        actor = self.patient()
        async def user(): return actor
        async def session():
            async with self.factory() as db: yield db
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_current_user] = user
        app.dependency_overrides[get_db] = session
        url = f"/appointments/{self.appt_id}/status"
        with patch("app.services.notification_service.NotificationService.notify", AsyncMock()) as notify:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                response = await client.put(url, json={"status": "cancelled", "cancel_reason": "   "})
                self.assertEqual(response.status_code, 422)
                for role, uid, action in (
                    (UserRole.patient, uuid4(), "cancelled"),
                    (UserRole.patient, self.patient_id, "confirmed"),
                    (UserRole.patient, self.patient_id, "completed"),
                    (UserRole.doctor, uuid4(), "cancelled"),
                    (UserRole.admin, uuid4(), "cancelled"),
                ):
                    actor = SimpleNamespace(id=uid, role=role)
                    response = await client.put(url, json={"status": action, "cancel_reason": "test"})
                    self.assertEqual(response.status_code, 403, response.text)
                notify.assert_not_awaited()
                self.assertEqual(await self.events(), [])
                actor = self.patient()
                with patch("app.services.appointment_metadata.DentAIClient.get_appointment_metadata",
                           AsyncMock(return_value={})):
                    response = await client.put(url, json={"status": "cancelled", "cancel_reason": "test"})
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["status"], "cancelled")
        self.assertEqual(len(await self.events()), 1)
        async with self.factory() as db:
            self.assertEqual((await db.get(Appointment, self.appt_id)).status, AppointmentStatus.cancelled)

    async def test_started_or_ended_call_blocks_patient_cancel_and_preserves_doctor_access(self):
        async with self.factory() as db:
            log = VideoCallLog(appointment_id=self.appt_id, room_id="review-room",
                started_at=datetime.now(timezone.utc), doctor_user_id=self.doctor_id, patient_user_id=self.patient_id)
            record = MedicalRecord(patient_id=self.patient_id, doctor_id=self.doctor_id,
                appointment_id=self.appt_id, doctor_diagnosis="Draft")
            db.add_all([log, record])
            await db.commit()
            record_id, log_id = record.id, log.id
        for ended in (False, True):
            if ended:
                async with self.factory() as db:
                    log = await db.get(VideoCallLog, log_id)
                    log.ended_at = datetime.now(timezone.utc)
                    await db.commit()
            with patch("app.services.notification_service.NotificationService.notify", AsyncMock()) as notify:
                with self.assertRaises(HTTPException) as error:
                    await self.cancel()
                self.assertEqual(error.exception.status_code, 409)
                notify.assert_not_awaited()
            async with self.factory() as db:
                self.assertEqual((await db.get(Appointment, self.appt_id)).status, AppointmentStatus.confirmed)
                updated = await MedicalRecordService(MedicalRecordRepository(db)).update(record_id,
                    SimpleNamespace(id=self.doctor_id, role=UserRole.doctor), {"doctor_diagnosis": "Final diagnosis"})
                self.assertEqual(updated.doctor_diagnosis, "Final diagnosis")
        self.assertEqual(await self.events(), [])

    async def test_receptionist_can_still_cancel_and_completed_booking_cannot_be_cancelled(self):
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appt_id)
            appointment.status = AppointmentStatus.completed
            await db.commit()
        with self.assertRaises(HTTPException) as error:
            await self.cancel()
        self.assertEqual(error.exception.status_code, 400)
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appt_id)
            appointment.status = AppointmentStatus.confirmed
            db.add(VideoCallLog(appointment_id=self.appt_id, room_id="reception-review",
                started_at=datetime.now(timezone.utc)))
            await db.commit()
        with patch("app.services.notification_service.NotificationService.notify", AsyncMock()):
            await self.cancel(SimpleNamespace(id=uuid4(), role=UserRole.receptionist))
        async with self.factory() as db:
            self.assertEqual((await db.get(Appointment, self.appt_id)).status, AppointmentStatus.cancelled)

    async def join(self):
        async with self.factory() as db:
            actor = await db.get(User, self.doctor_id)
            return await VideoService(AppointmentRepository(db), VideoCallRepository(db)).join(self.appt_id, actor)

    async def test_join_wins_race_cancel_waits_then_is_rejected(self):
        creating, release = asyncio.Event(), asyncio.Event()
        async def ensure_room(_):
            creating.set()
            await release.wait()
        with patch("app.services.video_service.check_linked_user", AsyncMock()), patch(
            "app.services.video_service.ensure_room", side_effect=ensure_room), patch(
            "app.services.video_service.generate_token", return_value="test-token"), patch(
            "app.services.notification_service.NotificationService.notify", AsyncMock()):
            joining = asyncio.create_task(self.join())
            cancelling = None
            try:
                await asyncio.wait_for(creating.wait(), 5)
                cancelling = asyncio.create_task(self.cancel())
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(cancelling), .2)
                release.set()
                await asyncio.wait_for(joining, 5)
                with self.assertRaises(HTTPException) as error:
                    await asyncio.wait_for(cancelling, 5)
                self.assertEqual(error.exception.status_code, 409)
            finally:
                release.set()
                tasks = [joining] + ([cancelling] if cancelling else [])
                await asyncio.gather(*tasks, return_exceptions=True)
        async with self.factory() as db:
            self.assertEqual((await db.get(Appointment, self.appt_id)).status, AppointmentStatus.confirmed)
            self.assertIsNotNone(await db.scalar(select(VideoCallLog.id)))

    async def test_cancel_wins_race_join_waits_then_cannot_create_room(self):
        committing, release = asyncio.Event(), asyncio.Event()
        original_emit = DentAIWebhookService.emit_appointment_updated
        async def pause_emit(service, appointment, db):
            event = await original_emit(service, appointment, db)
            committing.set()
            await release.wait()
            return event
        with patch.object(DentAIWebhookService, "emit_appointment_updated", pause_emit), patch(
            "app.services.video_service.check_linked_user", AsyncMock()), patch(
            "app.services.video_service.ensure_room", AsyncMock()) as create_room, patch(
            "app.services.notification_service.NotificationService.notify", AsyncMock()):
            cancelling = asyncio.create_task(self.cancel())
            joining = None
            try:
                await asyncio.wait_for(committing.wait(), 5)
                joining = asyncio.create_task(self.join())
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(joining), .2)
                release.set()
                await asyncio.wait_for(cancelling, 5)
                with self.assertRaises(HTTPException) as error:
                    await asyncio.wait_for(joining, 5)
                self.assertEqual(error.exception.status_code, 400)
                create_room.assert_not_awaited()
            finally:
                release.set()
                tasks = [cancelling] + ([joining] if joining else [])
                await asyncio.gather(*tasks, return_exceptions=True)
        async with self.factory() as db:
            self.assertEqual((await db.get(Appointment, self.appt_id)).status, AppointmentStatus.cancelled)
            self.assertIsNone(await db.scalar(select(VideoCallLog.id)))
