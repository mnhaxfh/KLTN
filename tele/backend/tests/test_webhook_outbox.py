"""Durability regressions against isolated PostgreSQL schemas."""
import asyncio
import hashlib
import hmac
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4
from app.utils.datetime import as_utc_datetime
import httpx
from sqlalchemy import select, text, update, func, event
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy.pool import NullPool
import app.models
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.receptionist import Receptionist
from app.db.database import Base
from app.core.config import settings
from app.models.appointment import Appointment, AppointmentStatus
from app.models.medical_record import MedicalRecord
from app.models.user import User, UserRole
from app.models.patient import Patient
from app.models.doctor import Doctor, ApprovalStatus
from app.models.webhook_outbox import WebhookOutbox, SyncCheckpoint
from app.models.notification import Notification
from app.services.dentai_webhook import DentAIWebhookService, lock_appointment, fingerprint
from app.services.webhook_worker import claim, deliver, finish
from app.services.webhook_reconcile import reconcile_batch, retry_event, repair_appointment
from app.services.doctor_service import DoctorService
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.medical_record_repository import MedicalRecordRepository


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class WebhookOutboxTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = "webhook_test_" + uuid4().hex
        self.engine = create_async_engine(os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
                                         connect_args={"server_settings": {"search_path": self.schema}})
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        self.patient_id, self.doctor_id, self.appt_id = uuid4(), uuid4(), uuid4()
        self.service = DentAIWebhookService()
        async with self.factory() as db:
            db.add_all([User(id=self.patient_id, email=f"{self.patient_id}@test.invalid", hashed_password="test",
                             role=UserRole.patient, identity_source="dentai", external_user_id="dentai_patient"),
                        User(id=self.doctor_id, email=f"{self.doctor_id}@test.invalid", hashed_password="test",
                             role=UserRole.doctor, identity_source="dentai", external_user_id="dentai_doctor")])
            await db.flush()
            db.add_all([Patient(patient_id=self.patient_id, full_name="Test patient"),
                        Doctor(doctor_id=self.doctor_id, full_name="Test doctor", approval_status=ApprovalStatus.approved)])
            await db.flush()
            db.add(Appointment(id=self.appt_id, doctor_id=self.doctor_id, patient_id=self.patient_id,
                               scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed))
            await db.commit()

    async def asyncTearDown(self):
        async with self.engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        await self.engine.dispose()

    async def enqueue(self, appointment_id=None):
        async with self.factory() as db:
            appt = await lock_appointment(db, appointment_id or self.appt_id)
            event = await self.service.emit_appointment_updated(appt, db)
            await db.commit()
            return event.event_id

    async def events(self):
        async with self.factory() as db:
            return list((await db.execute(select(WebhookOutbox).order_by(WebhookOutbox.sequence))).scalars())

    async def test_diagnose_replay_does_not_repeat_events_or_notifications(self):
        notifications = SimpleNamespace(publish=AsyncMock())
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            first = await service.diagnose(self.doctor_id, self.appt_id, "Kết luận đã lưu", None)
            original_id, updated = first.id, first.consultation_updated_at
            count = await db.scalar(select(func.count()).select_from(WebhookOutbox))
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            replay = await service.diagnose(self.doctor_id, self.appt_id, "Kết luận đã lưu", None)
            self.assertEqual(replay.id, original_id)
            self.assertEqual(replay.consultation_updated_at, updated)
            self.assertEqual(await db.scalar(select(func.count()).select_from(WebhookOutbox)), count)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Notification)), 1)
        notifications.publish.assert_awaited_once()

    async def test_diagnose_replay_preserves_omitted_prescription_without_duplicate_events(self):
        notifications = SimpleNamespace(publish=AsyncMock())
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            await service.diagnose(self.doctor_id, self.appt_id, "Kết luận cũ", "Lời dặn đã có")
        notifications.publish.reset_mock()
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            first = await service.diagnose(self.doctor_id, self.appt_id, "Kết luận đã sửa", None)
            record_id, timestamp = first.id, first.consultation_updated_at
            self.assertEqual(first.prescription, "Lời dặn đã có")
            count = await db.scalar(select(func.count()).select_from(WebhookOutbox))
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            replay = await service.diagnose(self.doctor_id, self.appt_id, "Kết luận đã sửa", None)
            self.assertEqual((replay.id, replay.prescription, replay.consultation_updated_at),
                             (record_id, "Lời dặn đã có", timestamp))
            self.assertEqual(await db.scalar(select(func.count()).select_from(WebhookOutbox)), count)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Notification)), 2)
        notifications.publish.assert_awaited_once()

    async def test_diagnose_explicit_prescription_edits_and_empty_value_are_not_skipped(self):
        notifications = SimpleNamespace(publish=AsyncMock())
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            for index, prescription in enumerate(("Lời dặn đầu", "Lời dặn mới", ""), start=1):
                first = await service.diagnose(self.doctor_id, self.appt_id, "Cùng kết luận", prescription)
                timestamp = first.consultation_updated_at
                self.assertEqual(first.prescription, prescription)
                replay = await service.diagnose(self.doctor_id, self.appt_id, "Cùng kết luận", prescription)
                self.assertEqual(replay.consultation_updated_at, timestamp)
                self.assertEqual(await db.scalar(select(func.count()).select_from(WebhookOutbox)), index * 2)
                self.assertEqual(await db.scalar(select(func.count()).select_from(Notification)), index)
        self.assertEqual(notifications.publish.await_count, 3)

    async def test_diagnose_concurrent_replays_commit_one_result_notification(self):
        notifications = SimpleNamespace(publish=AsyncMock())
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            await service.diagnose(self.doctor_id, self.appt_id, "Kết luận cũ", "Giữ lời dặn")
        notifications.publish.reset_mock()

        async def save():
            async with self.factory() as db:
                service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
                result = await service.diagnose(self.doctor_id, self.appt_id, "Kết luận đồng thời", None)
                return result.id, result.consultation_updated_at

        first, second = await asyncio.gather(save(), save())
        self.assertEqual(first, second)
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(WebhookOutbox)), 4)
            rows = list((await db.scalars(select(Notification))).all())
            self.assertEqual(len(rows), 2)
            self.assertEqual(len({row.data["result_version"] for row in rows}), 2)
        notifications.publish.assert_awaited_once()

    async def test_diagnose_notification_write_failure_rolls_back_result_and_can_retry(self):
        notifications = SimpleNamespace(publish=AsyncMock())

        def reject_notification(*_):
            raise RuntimeError("Không ghi được hộp thư thử nghiệm")

        event.listen(Notification, "before_insert", reject_notification)
        try:
            async with self.factory() as db:
                service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
                with self.assertRaisesRegex(RuntimeError, "Không ghi được hộp thư"):
                    await service.diagnose(self.doctor_id, self.appt_id, "Kết luận cần thử lại", None)
                await db.rollback()
        finally:
            event.remove(Notification, "before_insert", reject_notification)
        async with self.factory() as db:
            self.assertEqual((await db.get(Appointment, self.appt_id)).status, AppointmentStatus.confirmed)
            for model in (MedicalRecord, WebhookOutbox, Notification):
                self.assertEqual(await db.scalar(select(func.count()).select_from(model)), 0)
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            await service.diagnose(self.doctor_id, self.appt_id, "Kết luận cần thử lại", None)
            self.assertEqual((await db.get(Appointment, self.appt_id)).status, AppointmentStatus.completed)
            self.assertEqual(await db.scalar(select(func.count()).select_from(WebhookOutbox)), 2)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Notification)), 1)
        notifications.publish.assert_awaited_once()

    async def test_diagnose_publish_failure_keeps_durable_notification_and_replay_is_safe(self):
        notifications = SimpleNamespace(publish=AsyncMock(side_effect=RuntimeError("WS/push thử nghiệm không sẵn sàng")))
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            with self.assertLogs("app.services.doctor_service", level="WARNING"):
                saved = await service.diagnose(self.doctor_id, self.appt_id, "Kết luận đã commit", None)
            timestamp = saved.consultation_updated_at
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db), notifications)
            replay = await service.diagnose(self.doctor_id, self.appt_id, "Kết luận đã commit", None)
            self.assertEqual(replay.consultation_updated_at, timestamp)
            self.assertEqual(await db.scalar(select(func.count()).select_from(WebhookOutbox)), 2)
            row = (await db.scalars(select(Notification))).one()
            self.assertEqual(row.user_id, self.patient_id)
            self.assertEqual(row.content, "Kết luận đã commit")
            self.assertEqual(row.data["record_id"], str(replay.id))
            self.assertEqual(row.data["result_version"], timestamp.isoformat())
        notifications.publish.assert_awaited_once()

    async def test_http_record_edit_serializes_updated_at_after_outbox_flush(self):
        from fastapi import FastAPI
        from app.api.medical_record import router
        from app.core.dependencies import get_current_user
        from app.db.session import get_db

        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db))
            record = await service.diagnose(self.doctor_id, self.appt_id, "Initial diagnosis", "Initial prescription")
            record_id = str(record.id)

        actor = SimpleNamespace(id=self.patient_id, role=UserRole.patient)
        async def current_user():
            return actor
        async def session():
            async with self.factory() as db:
                yield db
        app = FastAPI()
        app.include_router(router, prefix="/api/v1")
        app.dependency_overrides[get_db] = session
        app.dependency_overrides[get_current_user] = current_user
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False), base_url="http://test") as client:
            response = await client.put(f"/api/v1/medical-records/{record_id}", json={"doctor_diagnosis": "Forbidden"})
            self.assertEqual(response.status_code, 403)
            self.assertEqual(len(await self.events()), 2)
            actor = SimpleNamespace(id=self.doctor_id, role=UserRole.doctor)
            for prescription in ("First edit", "Second edit"):
                response = await client.put(f"/api/v1/medical-records/{record_id}",
                                            json={"doctor_diagnosis": "  Edited diagnosis\n", "prescription": prescription})
                self.assertEqual(response.status_code, 200, response.text)
                body = response.json()
                self.assertEqual(body["id"], record_id)
                self.assertTrue(body["updated_at"])
                self.assertEqual(body["prescription"], prescription)
        events = await self.events()
        self.assertEqual([event.sequence for event in events], [1, 2, 3, 4])
        self.assertEqual(json.loads(events[-1].raw_body)["data"]["prescription"], "Second edit")

    async def test_two_workers_order_and_expired_lease_fencing(self):
        await self.enqueue(); await self.enqueue()
        first, second = await asyncio.gather(claim(self.factory), claim(self.factory))
        jobs = first + second
        self.assertEqual(len(jobs), 1)
        old = jobs[0]
        reclaimed = (await claim(self.factory, now=datetime.now(timezone.utc) + timedelta(seconds=61)))[0]
        self.assertNotEqual(old.lease_token, reclaimed.lease_token)
        self.assertFalse(await finish(old, "delivered", factory=self.factory))
        self.assertTrue(await finish(reclaimed, "delivered", factory=self.factory))
        self.assertEqual(len(await claim(self.factory)), 1)

    async def test_concurrent_source_updates_allocate_unique_sequence(self):
        await asyncio.gather(self.enqueue(), self.enqueue(), self.enqueue())
        self.assertEqual([event.sequence for event in await self.events()], [1, 2, 3])

    async def test_lost_ack_reuses_exact_body_with_fresh_signature(self):
        event_id = await self.enqueue()
        async with self.factory() as db:
            event = await db.get(WebhookOutbox, event_id)
            payload = json.loads(event.raw_body)
            payload["occurred_at"] = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
            event.raw_body = json.dumps(payload)
            event.payload_hash = hashlib.sha256(event.raw_body.encode()).hexdigest()
            await db.commit()
        requests = []
        def handler(request):
            requests.append(request)
            if len(requests) == 1:
                raise httpx.ReadTimeout("ACK lost", request=request)
            return httpx.Response(200, json={"received": True, "duplicate": True, "event_id": event_id})
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            await deliver((await claim(self.factory))[0], self.factory, client)
            jobs = await claim(self.factory, now=datetime.now(timezone.utc) + timedelta(minutes=20))
            await deliver(jobs[0], self.factory, client)
        self.assertEqual(requests[0].content, requests[1].content)
        self.assertNotEqual(requests[0].headers["X-Telemedicine-Timestamp"], requests[1].headers["X-Telemedicine-Timestamp"])
        for request in requests:
            stamp = request.headers["X-Telemedicine-Timestamp"]
            expected = "sha256=" + hmac.new(settings.TELEMEDICINE_WEBHOOK_SECRET.encode(), stamp.encode()+b"."+request.content, hashlib.sha256).hexdigest()
            self.assertEqual(request.headers["X-Telemedicine-Signature"], expected)
        self.assertEqual((await self.events())[0].status, "delivered")

    async def test_http_classification_and_explicit_retry(self):
        event_id = await self.enqueue()
        for code, expected in [(503, "pending"), (429, "pending"), (400, "blocked"), (401, "blocked"), (403, "blocked"), (404, "blocked"), (409, "blocked")]:
            async with self.factory() as db:
                await db.execute(update(WebhookOutbox).values(status="pending", next_attempt_at=datetime.now(timezone.utc)))
                await db.commit()
            async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(code, headers={"Retry-After": "600"}))) as client:
                await deliver((await claim(self.factory))[0], self.factory, client)
            row = (await self.events())[0]
            self.assertEqual(row.status, expected)
            if code == 429:
                self.assertGreater((row.next_attempt_at - datetime.now(timezone.utc)).total_seconds(), 590)
            if expected == "blocked":
                self.assertTrue(await retry_event(event_id, self.factory))

    async def test_invalid_ack_and_corrupt_payload_never_delivered(self):
        await self.enqueue()
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"received": True, "duplicate": False, "event_id": "wrong"}))) as client:
            await deliver((await claim(self.factory))[0], self.factory, client)
        row = (await self.events())[0]
        self.assertEqual(row.error_code, "invalid_ack")
        async with self.factory() as db:
            await db.execute(update(WebhookOutbox).values(raw_body="tampered", next_attempt_at=datetime.now(timezone.utc)))
            await db.commit()
        await deliver((await claim(self.factory))[0], self.factory)
        self.assertEqual((await self.events())[0].error_code, "payload_corrupt")

    async def test_blocked_appointment_does_not_block_another(self):
        await self.enqueue(); await self.enqueue()
        async with self.factory() as db:
            other = Appointment(id=uuid4(), patient_id=self.patient_id, doctor_id=self.doctor_id,
                                scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed)
            db.add(other); await db.commit()
        first = (await claim(self.factory))[0]
        await finish(first, "blocked", "invalid_event", factory=self.factory)
        other_id = await self.enqueue(other.id)
        self.assertEqual([job.event_id for job in await claim(self.factory)], [other_id])

    async def test_diagnosis_and_outbox_rollback_together(self):
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db))
            with patch.object(DentAIWebhookService, "emit_consultation_completed", AsyncMock(side_effect=RuntimeError("outbox failed"))):
                with self.assertRaises(RuntimeError):
                    await service.diagnose(self.doctor_id, self.appt_id, "Diagnosis", "Prescription")
            await db.rollback()
        async with self.factory() as db:
            self.assertEqual((await db.get(Appointment, self.appt_id)).status, AppointmentStatus.confirmed)
            self.assertEqual((await db.execute(select(func.count()).select_from(MedicalRecord))).scalar_one(), 0)
            self.assertEqual(await self.events(), [])

    async def test_creation_rolls_back_slot_record_link_and_outbox(self):
        from app.repositories.slot_repository import SlotRepository
        from app.services.appointment_service import AppointmentService
        async with self.factory() as db:
            start = (datetime.now(timezone.utc) + timedelta(days=1)).replace(tzinfo=None, second=0, microsecond=0)
            schedule = DoctorSchedule(doctor_id=self.doctor_id, work_date=start.date())
            db.add(schedule); await db.flush()
            slot = DoctorTimeSlot(schedule_id=schedule.id, doctor_id=self.doctor_id, start_time=start,
                                 end_time=start+timedelta(minutes=30), status="AVAILABLE")
            record = MedicalRecord(id=uuid4(), patient_id=self.patient_id, source="dentai")
            db.add_all([slot, record]); await db.commit()
            slot_id, record_id = slot.id, record.id
            service = AppointmentService(AppointmentRepository(db), SlotRepository(db), db)
            original = DentAIWebhookService.emit_appointment_created
            async def fail_after_enqueue(webhook, appointment, session):
                await original(webhook, appointment, session)
                raise RuntimeError("crash before commit")
            with patch.object(DentAIWebhookService, "emit_appointment_created", fail_after_enqueue):
                with self.assertRaises(RuntimeError):
                    await service.create_from_time(self.patient_id, start, "Test", medical_record_id=record_id,
                                                   doctor_id=self.doctor_id, idempotency_key=uuid4())
            await db.rollback()
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
            self.assertIsNone((await db.get(MedicalRecord, record_id)).appointment_id)
            self.assertEqual((await db.execute(select(func.count()).select_from(Appointment))).scalar_one(), 1)
            self.assertEqual(await self.events(), [])

    async def prepare_booking(self, db):
        start = (datetime.now(timezone.utc) + timedelta(days=1)).replace(tzinfo=None, second=0, microsecond=0)
        schedule = DoctorSchedule(doctor_id=self.doctor_id, work_date=start.date())
        db.add(schedule); await db.flush()
        slot = DoctorTimeSlot(schedule_id=schedule.id, doctor_id=self.doctor_id, start_time=start,
                             end_time=start+timedelta(minutes=30), status="AVAILABLE")
        record = MedicalRecord(id=uuid4(), patient_id=self.patient_id, source="dentai", ai_result_metadata={"images": [
            {"case_ref": "case_first", "image_ref": "image_first"}, {"case_ref": "case_selected", "image_ref": "image_selected"}]})
        db.add_all([slot, record]); await db.commit()
        return start, slot.id, record.id

    async def test_booking_preserves_selected_image_reference(self):
        from app.repositories.slot_repository import SlotRepository
        from app.services.appointment_service import AppointmentService
        async with self.factory() as db:
            start, _, record_id = await self.prepare_booking(db)
            context = {"case_ref": "case_selected", "image_ref": "image_selected"}
            with patch("app.services.notification_service.NotificationService.publish", AsyncMock()):
                appointment = await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).create_from_time(
                    self.patient_id, start, "Test", medical_record_id=record_id, context_ref=context,
                    doctor_id=self.doctor_id, idempotency_key=uuid4())
            self.assertEqual(appointment.sync_context, context)
        self.assertEqual(json.loads((await self.events())[0].raw_body)["data"]["context_ref"], context)

    async def test_foreign_image_reference_rejected_and_slot_released_by_rollback(self):
        from fastapi import HTTPException
        from app.repositories.slot_repository import SlotRepository
        from app.services.appointment_service import AppointmentService
        async with self.factory() as db:
            start, slot_id, record_id = await self.prepare_booking(db)
            with self.assertRaises(HTTPException) as error:
                await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).create_from_time(
                    self.patient_id, start, "Test", medical_record_id=record_id,
                    context_ref={"case_ref": "other_case", "image_ref": "other_image"},
                    doctor_id=self.doctor_id, idempotency_key=uuid4())
            self.assertEqual(error.exception.status_code, 400)
            await db.rollback()
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
            self.assertIsNone((await db.get(MedicalRecord, record_id)).appointment_id)
        self.assertEqual(await self.events(), [])

    async def test_legacy_reused_ai_keeps_first_consultation_unchanged(self):
        from app.repositories.slot_repository import SlotRepository
        from app.services.appointment_service import AppointmentService
        from app.services.medical_record_service import MedicalRecordService
        async with self.factory() as db:
            start, _, record_id = await self.prepare_booking(db)
            original = await db.get(MedicalRecord, record_id)
            original.appointment_id = self.appt_id
            await db.commit()
            doctor = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db))
            first = await doctor.diagnose(self.doctor_id, self.appt_id, "First result", "First prescription")
            await MedicalRecordRepository(db).update_pdf_url(first, "medical-pdfs/first.pdf")
            first_time = first.consultation_completed_at
            context = {"case_ref": "case_selected", "image_ref": "image_selected"}
            # Legacy appointment already accepted before reusing a case was prohibited.
            second = Appointment(id=uuid4(), patient_id=self.patient_id, doctor_id=self.doctor_id,
                scheduled_at=as_utc_datetime(start), status=AppointmentStatus.confirmed, sync_context=context)
            db.add(second)
            second.status = AppointmentStatus.confirmed
            await db.commit()
            result = await doctor.diagnose(self.doctor_id, second.id, "Second result", "Second prescription")
            self.assertNotEqual(result.id, record_id)
            self.assertEqual(second.sync_context, context)
            await db.refresh(original)
            self.assertEqual(original.appointment_id, self.appt_id)
            self.assertEqual(original.doctor_diagnosis, "First result")
            self.assertEqual(original.pdf_url, "medical-pdfs/first.pdf")
            self.assertEqual(original.consultation_completed_at, first_time)
            await MedicalRecordService(MedicalRecordRepository(db)).update(record_id,
                SimpleNamespace(id=self.doctor_id, role=UserRole.doctor), {"doctor_diagnosis": "Edited first result"})
            await db.refresh(result)
            self.assertEqual(result.doctor_diagnosis, "Second result")
            self.assertEqual(result.appointment_id, second.id)
        consultations = [json.loads(e.raw_body)["data"] for e in await self.events() if e.event_type.startswith("consultation.")]
        self.assertEqual({e["consultation_id"] for e in consultations if e["appointment_id"] == str(self.appt_id)}, {str(record_id)})
        self.assertEqual({e["consultation_id"] for e in consultations if e["appointment_id"] == str(second.id)}, {str(result.id)})

    async def test_concurrent_bookings_preserve_single_owner_and_distinct_results(self):
        from app.repositories.slot_repository import SlotRepository
        from app.services.appointment_service import AppointmentService
        async with self.factory() as db:
            start, _, record_id = await self.prepare_booking(db)
            schedule = (await db.execute(select(DoctorSchedule))).scalar_one()
            db.add(DoctorTimeSlot(schedule_id=schedule.id, doctor_id=self.doctor_id,
                start_time=start+timedelta(minutes=30), end_time=start+timedelta(minutes=60), status="AVAILABLE"))
            await db.commit()
        async def book(target):
            async with self.factory() as db:
                return await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).create_from_time(
                    self.patient_id, target, "Concurrent booking", medical_record_id=record_id,
                    doctor_id=self.doctor_id, idempotency_key=uuid4())
        with patch("app.services.notification_service.NotificationService.publish", AsyncMock()):
            outcomes = await asyncio.gather(book(start), book(start+timedelta(minutes=30)), return_exceptions=True)
        from fastapi import HTTPException
        booked = [item for item in outcomes if isinstance(item, Appointment)]
        rejected = [item for item in outcomes if isinstance(item, HTTPException)]
        self.assertEqual(len(booked), 1)
        self.assertEqual([item.status_code for item in rejected], [409])
        async with self.factory() as db:
            record = await db.get(MedicalRecord, record_id)
            self.assertIn(record.appointment_id, {a.id for a in booked})
            owner = record.appointment_id
            for appointment in booked:
                saved = await db.get(Appointment, appointment.id)
                saved.status = AppointmentStatus.confirmed
                self.assertEqual(saved.sync_context, {"case_ref": "case_first", "image_ref": "image_first"})
            await db.commit()
        async def diagnose(appointment):
            async with self.factory() as db:
                return await DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db)).diagnose(
                    self.doctor_id, appointment.id, "Result "+str(appointment.id), None)
        results = await asyncio.gather(*(diagnose(a) for a in booked))
        self.assertEqual(len({r.id for r in results}), 1)
        async with self.factory() as db:
            self.assertEqual((await db.get(MedicalRecord, record_id)).appointment_id, owner)

    async def test_unlinked_clinical_result_is_not_claimed_by_new_booking(self):
        from fastapi import HTTPException
        from app.repositories.slot_repository import SlotRepository
        from app.services.appointment_service import AppointmentService
        async with self.factory() as db:
            start, _, record_id = await self.prepare_booking(db)
            record = await db.get(MedicalRecord, record_id)
            record.doctor_id = self.doctor_id
            record.doctor_diagnosis = "Standalone result"
            await db.commit()
            with self.assertRaises(HTTPException) as error:
                await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).create_from_time(
                    self.patient_id, start, "Test", medical_record_id=record_id,
                    doctor_id=self.doctor_id, idempotency_key=uuid4())
            await db.refresh(record)
            self.assertIsNone(record.appointment_id)
            self.assertEqual(record.doctor_diagnosis, "Standalone result")
            self.assertEqual(error.exception.status_code, 409)

    async def test_diagnosis_does_not_revive_a_deleted_attached_ai_record(self):
        async with self.factory() as db:
            _, _, record_id = await self.prepare_booking(db)
            original = await db.get(MedicalRecord, record_id)
            original.appointment_id = self.appt_id
            original.deleted_at = datetime.now(timezone.utc)
            await db.commit()
            result = await DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db)).diagnose(
                self.doctor_id, self.appt_id, "Current result", None)
            self.assertNotEqual(result.id, record_id)
            await db.refresh(original)
            self.assertIsNotNone(original.deleted_at)
            self.assertIsNone(original.doctor_diagnosis)
            self.assertEqual(result.appointment_id, self.appt_id)

    async def test_used_record_without_ai_reference_rejects_booking_atomically(self):
        from fastapi import HTTPException
        from app.repositories.slot_repository import SlotRepository
        from app.services.appointment_service import AppointmentService
        async with self.factory() as db:
            start, slot_id, record_id = await self.prepare_booking(db)
            record = await db.get(MedicalRecord, record_id)
            record.appointment_id = self.appt_id
            record.ai_result_metadata = {}
            await db.commit()
            with self.assertRaises(HTTPException) as error:
                await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).create_from_time(
                    self.patient_id, start, "Test", medical_record_id=record_id,
                    doctor_id=self.doctor_id, idempotency_key=uuid4())
            self.assertEqual(error.exception.status_code, 409)
            await db.rollback()
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
            self.assertEqual((await db.get(MedicalRecord, record_id)).appointment_id, self.appt_id)
        self.assertEqual(await self.events(), [])

    async def test_consultation_conflict_is_blocked_and_survives_worker_restart(self):
        await self.enqueue()
        job = (await claim(self.factory))[0]
        original = job.raw_body
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(409,
                     json={"code": "consultation_id_conflict", "detail": "Needs reconciliation"}))) as client:
            await deliver(job, self.factory, client)
        await self.engine.dispose()
        row = (await self.events())[0]
        self.assertEqual((row.status, row.error_code), ("blocked", "consultation_id_conflict"))
        self.assertEqual(row.raw_body, original)
        self.assertEqual(await claim(self.factory, now=datetime.now(timezone.utc)+timedelta(days=1)), [])

    async def test_diagnose_edit_pdf_keep_completion_time_and_export_prescription(self):
        from app.services.medical_record_service import MedicalRecordService
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db))
            record = await service.diagnose(self.doctor_id, self.appt_id, "First diagnosis", "First prescription")
            completed = record.consultation_completed_at
            await MedicalRecordService(MedicalRecordRepository(db)).update(record.id, SimpleNamespace(id=self.doctor_id, role=UserRole.doctor), {"doctor_diagnosis": "Edited", "prescription": "Edited prescription"})
            await MedicalRecordRepository(db).update_pdf_url(record, "medical-pdfs/private.pdf")
        rows = await self.events()
        self.assertEqual(len(rows), 4)
        data = [json.loads(row.raw_body)["data"] for row in rows[1:]]
        self.assertTrue(all(value["completed_at"] == completed.isoformat() for value in data))
        self.assertEqual(data[-1]["prescription"], "Edited prescription")
        self.assertNotEqual(data[-1]["report_version"], data[-2]["report_version"])
        self.assertEqual(data[-1]["report_download_url"], "")

    async def test_pdf_for_legacy_completed_record_initializes_timestamp_without_lazy_io(self):
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appt_id)
            appointment.status = AppointmentStatus.completed
            record = await MedicalRecordRepository(db).create(
                patient_id=self.patient_id, doctor_id=self.doctor_id,
                appointment_id=self.appt_id, doctor_diagnosis="Kết luận ca cũ",
            )
            self.assertIsNone(record.consultation_completed_at)
            await MedicalRecordRepository(db).update_pdf_url(record, "medical-pdfs/first.pdf")
            completed = record.consultation_completed_at
            self.assertIsNotNone(completed)
            await MedicalRecordRepository(db).update_pdf_url(record, "medical-pdfs/second.pdf")
            self.assertEqual(record.consultation_completed_at, completed)
            self.assertEqual(record.pdf_url, "medical-pdfs/second.pdf")
        events = await self.events()
        self.assertEqual(len(events), 2)
        first, second = [json.loads(event.raw_body)["data"] for event in events]
        self.assertEqual(first["completed_at"], second["completed_at"])
        self.assertEqual(first["summary"], "Kết luận ca cũ")
        self.assertNotEqual(first["report_version"], second["report_version"])

    async def test_pdf_only_is_not_a_completed_consultation(self):
        async with self.factory() as db:
            record = await MedicalRecordRepository(db).create(patient_id=self.patient_id, doctor_id=self.doctor_id, appointment_id=self.appt_id)
            await MedicalRecordRepository(db).update_pdf_url(record, "medical-pdfs/private.pdf")
        self.assertEqual(await self.events(), [])

    async def test_native_tele_identity_is_recorded_not_applicable(self):
        async with self.factory() as db:
            user = await db.get(User, self.patient_id); user.identity_source = None; user.external_user_id = None
            await db.commit()
        await self.enqueue()
        self.assertEqual((await self.events())[0].status, "not_applicable")
        self.assertEqual(await claim(self.factory), [])

    async def test_reconcile_dry_run_checkpoint_and_repeat(self):
        remote = {}
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"appointments": remote}))) as client:
            preview = await reconcile_batch(factory=self.factory, client=client)
            self.assertEqual(preview["differences"], 1)
            self.assertEqual(await self.events(), [])
            first = await reconcile_batch(apply=True, factory=self.factory, client=client)
            self.assertEqual(first["queued"], 1)
            second = await reconcile_batch(apply=True, factory=self.factory, client=client)
            self.assertFalse(second["more"])
            third = await reconcile_batch(apply=True, factory=self.factory, client=client)
            self.assertEqual(third["busy"], 1)
        async with self.factory() as db:
            self.assertIsNotNone(await db.get(SyncCheckpoint, "manual"))
        self.assertEqual(len(await self.events()), 1)

    async def test_reconcile_never_overwrites_a_remote_version_ahead_of_restored_source(self):
        remote = {str(self.appt_id): {"sequence": 100}}
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"appointments": remote}))) as client:
            result = await reconcile_batch(apply=True, factory=self.factory, client=client)
        self.assertEqual(result["unresolved"][0]["code"], "remote_version_ahead")
        self.assertEqual(await self.events(), [])

    async def test_operator_repair_retains_blocked_events_until_snapshot_ack(self):
        await self.enqueue()
        await finish((await claim(self.factory))[0], "blocked", "reconcile_required", factory=self.factory)
        queued = await repair_appointment(self.appt_id, self.factory)
        self.assertEqual((await self.events())[0].status, "blocked")
        job = (await claim(self.factory))[0]
        self.assertEqual(job.event_id, queued[0])
        await finish(job, "delivered", factory=self.factory)
        self.assertEqual([row.status for row in await self.events()], ["superseded", "delivered"])

    async def test_stale_repair_ack_cannot_supersede_blocked_history(self):
        await self.enqueue()
        await finish((await claim(self.factory))[0], "blocked", "reconcile_required", factory=self.factory)
        queued = await repair_appointment(self.appt_id, self.factory)
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200,
                     json={"received": True, "duplicate": True, "ignored_stale": True, "event_id": queued[0]}))) as client:
            await deliver((await claim(self.factory))[0], self.factory, client)
        self.assertEqual([row.status for row in await self.events()], ["blocked", "blocked"])
        self.assertEqual((await self.events())[-1].error_code, "repair_source_stale")
