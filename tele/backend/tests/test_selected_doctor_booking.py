"""Đặt đúng bác sĩ và xác nhận nguyên tử trên PostgreSQL kiểm thử riêng."""
import asyncio
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.models
from app.core.config import settings
from app.db.database import Base
from app.models.appointment import Appointment, AppointmentStatus
from app.models.chat_session import ChatSession
from app.models.doctor import ApprovalStatus, Doctor
from app.models.doctor_digital_twin import DoctorDigitalTwin
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.medical_record import MedicalRecord
from app.models.notification import Notification
from app.models.patient import Patient
from app.models.receptionist import Receptionist
from app.models.user import User, UserRole
from app.models.webhook_outbox import WebhookOutbox
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.slot_repository import SlotRepository
from app.services.appointment_service import AppointmentService
from app.services.appointment_booking import AppointmentBookingService
from app.services.dentai_webhook import DentAIWebhookService
from app.services.notification_service import NotificationService
from app.utils.datetime import as_utc_datetime


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class SelectedDoctorBookingTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.policy = patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False)
        self.policy.start()
        self.addCleanup(self.policy.stop)
        self.now = datetime(2030, 11, 2, 2, 55, tzinfo=timezone.utc)  # 09:55 Việt Nam
        self.start = datetime(2030, 11, 2, 10)
        self.clock = patch("app.services.appointment_service.booking_window",
                           return_value=(self.now, self.now + timedelta(minutes=5)))
        self.clock_mock = self.clock.start()
        self.addCleanup(self.clock.stop)
        self.publisher = patch.object(NotificationService, "publish", new_callable=AsyncMock)
        self.publish_mock = self.publisher.start()
        self.addCleanup(self.publisher.stop)
        self.schema = "selected_booking_test_" + uuid4().hex
        self.engine = create_async_engine(os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema}})
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        self.patients = [uuid4(), uuid4()]
        self.doctors = [uuid4(), uuid4()]
        self.receptionist, self.inactive_receptionist = uuid4(), uuid4()
        async with self.factory() as db:
            for index, patient_id in enumerate(self.patients):
                db.add(User(id=patient_id, email=f"patient{index}@example.test", hashed_password="test",
                    role=UserRole.patient, is_active=True, identity_source="dentai", external_user_id=f"patient{index}"))
            for index, doctor_id in enumerate(self.doctors):
                db.add(User(id=doctor_id, email=f"doctor{index}@example.test", hashed_password="test",
                    role=UserRole.doctor, is_active=True, identity_source="dentai", external_user_id=f"doctor{index}"))
            for uid, active in ((self.receptionist, True), (self.inactive_receptionist, False)):
                db.add(User(id=uid, email=f"{uid}@example.test", hashed_password="test", is_active=active,
                    role=UserRole.receptionist, identity_source="dentai", external_user_id=str(uid)))
            await db.flush()
            db.add_all([Patient(patient_id=uid, full_name=f"Bệnh nhân {index}")
                        for index, uid in enumerate(self.patients)])
            db.add_all([Doctor(doctor_id=uid, full_name=f"Bác sĩ {index}", approval_status=ApprovalStatus.approved)
                        for index, uid in enumerate(self.doctors)])
            db.add_all([Receptionist(receptionist_id=uid, full_name="Lễ tân kiểm thử")
                        for uid in (self.receptionist, self.inactive_receptionist)])
            await db.commit()

    async def asyncTearDown(self):
        async with self.engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        await self.engine.dispose()

    async def slot(self, doctor_id=None, start=None, status="AVAILABLE"):
        doctor_id = doctor_id or self.doctors[0]
        start = start or self.start
        async with self.factory() as db:
            schedule = await db.scalar(select(DoctorSchedule).where(
                DoctorSchedule.doctor_id == doctor_id, DoctorSchedule.work_date == start.date()))
            if schedule is None:
                schedule = DoctorSchedule(doctor_id=doctor_id, work_date=start.date(), is_active=True)
                db.add(schedule)
                await db.flush()
            slot = DoctorTimeSlot(doctor_id=doctor_id, schedule_id=schedule.id, start_time=start,
                                 end_time=start + timedelta(minutes=30), status=status)
            db.add(slot)
            await db.commit()
            return slot.id

    async def record(self, **overrides):
        values = {"id": uuid4(), "patient_id": self.patients[0], "source": "dentai",
                  "ai_result_metadata": {"images": [{"case_ref": "case1", "image_ref": "image1"}]}}
        values.update(overrides)
        async with self.factory() as db:
            record = MedicalRecord(**values)
            db.add(record)
            await db.commit()
            return record.id

    async def book(self, *, patient_id=None, doctor_id=None, start=None, key=None, reason="Tư vấn", **kwargs):
        async with self.factory() as db:
            try:
                return await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).create_from_time(
                    patient_id or self.patients[0], start or self.start, reason,
                    doctor_id=doctor_id or self.doctors[0], idempotency_key=key or uuid4(), **kwargs)
            except Exception:
                await db.rollback()
                raise

    async def counts(self):
        async with self.factory() as db:
            counts = [await db.scalar(select(func.count()).select_from(model))
                      for model in (Appointment, WebhookOutbox, Notification)]
            counts.append(await db.scalar(text("SELECT count(*) FROM appointment_booking_requests")))
            return tuple(counts)

    async def test_confirms_selected_doctor_and_notifies_three_roles_in_one_commit(self):
        slot_id = await self.slot()
        await self.slot(doctor_id=self.doctors[1])
        key = uuid4()
        appointment = await self.book(key=key)
        self.assertEqual(appointment.status, AppointmentStatus.confirmed)
        self.assertEqual(appointment.doctor_id, self.doctors[0])
        self.assertEqual(appointment.slot_id, slot_id)
        self.assertEqual(appointment.scheduled_at, as_utc_datetime(self.start))
        self.assertEqual(appointment.duration_minutes, 30)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))
        async with self.factory() as db:
            booked = await db.get(DoctorTimeSlot, slot_id)
            self.assertEqual(booked.status, "BOOKED")
            self.assertEqual(booked.reserved_by_patient_id, self.patients[0])
            notifications = (await db.scalars(select(Notification))).all()
            self.assertEqual({n.user_id for n in notifications},
                             {self.patients[0], self.doctors[0], self.receptionist})
            self.assertTrue(all(n.data["appointment_id"] == str(appointment.id) for n in notifications))
            self.assertTrue(all(n.data["status"] == "confirmed" for n in notifications))
            event = await db.scalar(select(WebhookOutbox))
            data = json.loads(event.raw_body)["data"]
            self.assertEqual(event.event_type, "appointment.created")
            self.assertEqual(data["status"], "confirmed")
            self.assertEqual(data["doctor_external_id"], "doctor0")
            request = (await db.execute(text("SELECT patient_id, request_key, payload_hash, appointment_id "
                                            "FROM appointment_booking_requests"))).mappings().one()
            self.assertEqual(request["patient_id"], self.patients[0])
            self.assertEqual(request["request_key"], key)
            self.assertEqual(request["appointment_id"], appointment.id)
            self.assertEqual(len(request["payload_hash"]), 64)
        self.assertEqual(self.publish_mock.await_count, 3)

    async def test_new_booking_requires_at_least_five_minutes_including_exact_boundary(self):
        early = self.start - timedelta(seconds=1)
        early_id = await self.slot(start=early)
        await self.slot()
        with self.assertRaises(HTTPException) as raised:
            await self.book(start=early)
        self.assertEqual(raised.exception.status_code, 400)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        appointment = await self.book()
        self.assertEqual(appointment.status, AppointmentStatus.confirmed)
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, early_id)).status, "AVAILABLE")

    async def test_busy_selected_doctor_never_falls_back_to_another_doctor(self):
        await self.slot(status="BOOKED")
        other_slot = await self.slot(doctor_id=self.doctors[1])
        with self.assertRaises(HTTPException) as raised:
            await self.book()
        self.assertEqual(raised.exception.status_code, 409)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, other_slot)).status, "AVAILABLE")

    async def test_locked_unlinked_unapproved_doctor_and_missing_exact_slot_are_rejected(self):
        await self.slot()
        async with self.factory() as db:
            await db.execute(update(User).where(User.id == self.doctors[0]).values(is_active=False))
            await db.commit()
        for change in (None, {"is_active": True, "external_user_id": None}):
            if change:
                async with self.factory() as db:
                    await db.execute(update(User).where(User.id == self.doctors[0]).values(**change))
                    await db.commit()
            with self.assertRaises(HTTPException) as raised:
                await self.book()
            self.assertEqual(raised.exception.status_code, 409)
        async with self.factory() as db:
            await db.execute(update(User).where(User.id == self.doctors[0]).values(external_user_id="doctor0"))
            await db.execute(update(Doctor).where(Doctor.doctor_id == self.doctors[0])
                             .values(approval_status=ApprovalStatus.pending))
            await db.commit()
        with self.assertRaises(HTTPException) as raised:
            await self.book()
        self.assertEqual(raised.exception.status_code, 409)
        async with self.factory() as db:
            await db.execute(update(Doctor).where(Doctor.doctor_id == self.doctors[0])
                             .values(approval_status=ApprovalStatus.approved))
            await db.commit()
        for doctor_id, start in ((self.doctors[1], self.start), (uuid4(), self.start),
                                 (self.doctors[0], self.start + timedelta(minutes=1))):
            with self.assertRaises(HTTPException) as raised:
                await self.book(doctor_id=doctor_id, start=start)
            self.assertEqual(raised.exception.status_code, 409)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))

    async def test_two_patients_racing_for_same_doctor_and_time_get_only_one_appointment(self):
        await self.slot()
        results = await asyncio.gather(*(self.book(patient_id=patient) for patient in self.patients),
                                       return_exceptions=True)
        winners = [result for result in results if isinstance(result, Appointment)]
        conflicts = [result for result in results if isinstance(result, HTTPException)]
        self.assertEqual(len(winners), 1, results)
        self.assertEqual([error.status_code for error in conflicts], [409], results)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))

    async def test_concurrent_retries_with_same_key_create_exactly_one_business_event(self):
        await self.slot()
        key = uuid4()
        results = await asyncio.gather(*(self.book(key=key) for _ in range(3)))
        self.assertEqual(len({appointment.id for appointment in results}), 1)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))
        self.assertEqual(self.publish_mock.await_count, 3)

    async def test_retry_after_cutoff_replays_original_normalized_payload_without_side_effects(self):
        await self.slot()
        key = uuid4()
        first = await self.book(key=key, reason="  Tư vấn  ")
        self.clock_mock.return_value = (self.now + timedelta(days=1), self.now + timedelta(days=1, hours=1))
        repeated = await self.book(key=key, start=as_utc_datetime(self.start), reason="Tư vấn")
        self.assertEqual(repeated.id, first.id)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))
        self.assertEqual(self.publish_mock.await_count, 3)

    async def test_replaying_cancelled_booking_does_not_revive_appointment_or_reserve_slot_again(self):
        slot_id = await self.slot()
        key = uuid4()
        first = await self.book(key=key)
        async with self.factory() as db:
            # Tạo trạng thái sau hủy; luồng hủy đầy đủ có bộ kiểm thử riêng.
            await db.execute(update(Appointment).where(Appointment.id == first.id)
                             .values(status=AppointmentStatus.cancelled))
            await db.execute(update(DoctorTimeSlot).where(DoctorTimeSlot.id == slot_id)
                             .values(status="AVAILABLE", reserved_by_patient_id=None, reserved_until=None))
            await db.commit()
        self.clock_mock.return_value = (self.now + timedelta(days=1), self.now + timedelta(days=1, hours=1))
        replayed = await self.book(key=key)
        self.assertEqual(replayed.id, first.id)
        self.assertEqual(replayed.status, AppointmentStatus.cancelled)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))
        async with self.factory() as db:
            slot = await db.get(DoctorTimeSlot, slot_id)
            self.assertEqual(slot.status, "AVAILABLE")
            self.assertIsNone(slot.reserved_by_patient_id)
            self.assertEqual((await db.get(Appointment, first.id)).status, AppointmentStatus.cancelled)
        self.assertEqual(self.publish_mock.await_count, 3)

    async def test_same_key_with_changed_payload_is_conflict_for_every_booking_field(self):
        await self.slot()
        key = uuid4()
        await self.book(key=key)
        variants = [
            {"doctor_id": self.doctors[1]}, {"start": self.start + timedelta(minutes=30)},
            {"reason": "Khác"}, {"chat_session_id": uuid4()}, {"twin_id": uuid4()},
            {"medical_record_id": uuid4()}, {"context_ref": {"case_ref": "other", "image_ref": "other"}},
        ]
        for changed in variants:
            with self.subTest(changed=changed), self.assertRaises(HTTPException) as raised:
                await self.book(key=key, **changed)
            self.assertEqual(raised.exception.status_code, 409)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))

    async def test_idempotency_key_is_scoped_to_patient(self):
        await self.slot()
        await self.slot(doctor_id=self.doctors[1])
        key = uuid4()
        first, second = await asyncio.gather(
            self.book(key=key),
            self.book(key=key, patient_id=self.patients[1], doctor_id=self.doctors[1]),
        )
        self.assertNotEqual(first.id, second.id)
        self.assertEqual(await self.counts(), (2, 2, 6, 2))

    async def test_different_keys_do_not_allow_second_booking_of_same_slot(self):
        await self.slot()
        await self.book()
        with self.assertRaises(HTTPException) as raised:
            await self.book()
        self.assertEqual(raised.exception.status_code, 409)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))

    async def test_failure_after_outbox_enqueue_rolls_back_slot_record_request_and_notifications(self):
        slot_id = await self.slot()
        record_id = await self.record()
        original = DentAIWebhookService.emit_appointment_created

        async def fail_after_enqueue(webhook, appointment, db):
            await original(webhook, appointment, db)
            raise RuntimeError("Mất kết nối trước commit")

        with patch.object(DentAIWebhookService, "emit_appointment_created", fail_after_enqueue):
            with self.assertRaises(RuntimeError):
                await self.book(medical_record_id=record_id)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
            self.assertIsNone((await db.get(MedicalRecord, record_id)).appointment_id)
        self.publish_mock.assert_not_awaited()

    async def test_realtime_failure_after_commit_preserves_success_and_saved_notifications(self):
        await self.slot()
        self.publish_mock.side_effect = RuntimeError("Realtime không sẵn sàng")
        appointment = await self.book()
        self.assertEqual(appointment.status, AppointmentStatus.confirmed)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))

    async def test_changed_security_version_or_locked_patient_is_rechecked_after_authentication(self):
        slot_id = await self.slot()
        async with self.factory() as db:
            # Cố ý giữ ORM phiên bản cũ như request đã qua xác thực.
            cached = await db.get(User, self.patients[0])
            self.assertEqual(cached.security_version, 0)
            async with self.factory() as other:
                await other.execute(update(User).where(User.id == self.patients[0]).values(security_version=1))
                await other.commit()
            service = AppointmentService(AppointmentRepository(db), SlotRepository(db), db)
            with self.assertRaises(HTTPException) as raised:
                await service.create_from_time(self.patients[0], self.start, "Tư vấn",
                    doctor_id=self.doctors[0], idempotency_key=uuid4(), expected_security_version=0)
            self.assertEqual(raised.exception.status_code, 401)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        async with self.factory() as db:
            await db.execute(update(User).where(User.id == self.patients[0]).values(is_active=False))
            await db.commit()
        with self.assertRaises(HTTPException) as raised:
            await self.book(expected_security_version=1)
        self.assertEqual(raised.exception.status_code, 401)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
        self.publish_mock.assert_not_awaited()

    async def test_waiting_for_slot_lock_cannot_cross_five_minute_cutoff(self):
        slot_id = await self.slot()
        self.clock_mock.side_effect = [
            (self.now, self.now + timedelta(minutes=5)),
            (self.now + timedelta(seconds=1), self.now + timedelta(minutes=5, seconds=1)),
        ]
        with self.assertRaises(HTTPException) as raised:
            await self.book()
        self.assertEqual(raised.exception.status_code, 400)
        self.assertEqual(self.clock_mock.call_count, 2)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
        self.publish_mock.assert_not_awaited()

    async def test_final_cutoff_after_ai_record_and_notification_flush_rolls_back_everything(self):
        slot_id = await self.slot()
        record_id = await self.record()
        self.clock_mock.side_effect = [
            (self.now, self.now + timedelta(minutes=5)),
            (self.now, self.now + timedelta(minutes=5)),
            (self.now + timedelta(seconds=1), self.now + timedelta(minutes=5, seconds=1)),
        ]
        with self.assertRaises(HTTPException) as raised:
            await self.book(medical_record_id=record_id)
        self.assertEqual(raised.exception.status_code, 400)
        self.assertEqual(self.clock_mock.call_count, 3)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
            self.assertIsNone((await db.get(MedicalRecord, record_id)).appointment_id)
        self.publish_mock.assert_not_awaited()

    async def test_flushed_notifications_rollback_with_booking_when_commit_has_not_happened(self):
        slot_id = await self.slot()
        record_id = await self.record()
        original = AppointmentBookingService.create_notifications

        async def fail_after_notification_flush(service, appointment):
            await original(service, appointment)
            await service.db.flush()
            # Bảo đảm lỗi xảy ra sau khi PostgreSQL thật đã nhận đủ ba thông báo.
            self.assertEqual(await service.db.scalar(select(func.count()).select_from(Notification)), 3)
            raise RuntimeError("Lỗi trước khi chốt giao dịch")

        with patch.object(AppointmentBookingService, "create_notifications", fail_after_notification_flush):
            with self.assertRaises(RuntimeError):
                await self.book(medical_record_id=record_id)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
            self.assertIsNone((await db.get(MedicalRecord, record_id)).appointment_id)
        self.publish_mock.assert_not_awaited()

    async def test_only_new_booking_is_confirmed_and_visible_to_selected_doctor(self):
        await self.slot()
        old_id = uuid4()
        async with self.factory() as db:
            db.add(Appointment(id=old_id, patient_id=self.patients[0], doctor_id=self.doctors[0],
                scheduled_at=as_utc_datetime(self.start + timedelta(hours=1)), status=AppointmentStatus.pending))
            await db.commit()
        new = await self.book()
        async with self.factory() as db:
            self.assertEqual((await db.get(Appointment, old_id)).status, AppointmentStatus.pending)
            selected = await AppointmentRepository(db).list_for_user(
                SimpleNamespace(id=self.doctors[0], role=UserRole.doctor))
            other = await AppointmentRepository(db).list_for_user(
                SimpleNamespace(id=self.doctors[1], role=UserRole.doctor))
            self.assertEqual([appointment.id for appointment in selected], [new.id])
            self.assertEqual(other, [])

    async def test_missing_foreign_or_deleted_ai_record_is_not_silently_ignored(self):
        slot_id = await self.slot()
        foreign = await self.record(patient_id=self.patients[1])
        deleted = await self.record(deleted_at=self.now)
        for record_id in (uuid4(), foreign, deleted):
            with self.subTest(record=record_id), self.assertRaises(HTTPException) as raised:
                await self.book(medical_record_id=record_id)
            self.assertEqual(raised.exception.status_code, 404)
            self.assertEqual(await self.counts(), (0, 0, 0, 0))
            async with self.factory() as db:
                self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")

    async def test_context_must_belong_to_patient_owned_ai_record(self):
        slot_id = await self.slot()
        record_id = await self.record()
        for kwargs in (
            {"medical_record_id": record_id, "context_ref": {"case_ref": "other", "image_ref": "image1"}},
            {"context_ref": {"case_ref": "case1", "image_ref": "image1"}},
        ):
            with self.subTest(kwargs=kwargs), self.assertRaises(HTTPException) as raised:
                await self.book(**kwargs)
            self.assertEqual(raised.exception.status_code, 400)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
            self.assertIsNone((await db.get(MedicalRecord, record_id)).appointment_id)

    async def test_used_clinical_record_is_rejected_without_moving_doctor_result(self):
        await self.slot()
        old_id = uuid4()
        async with self.factory() as db:
            db.add(Appointment(id=old_id, patient_id=self.patients[0], doctor_id=self.doctors[1],
                scheduled_at=as_utc_datetime(self.start - timedelta(days=1)), status=AppointmentStatus.completed))
            await db.commit()
        record_id = await self.record(appointment_id=old_id, doctor_id=self.doctors[1],
            doctor_diagnosis="Kết quả bác sĩ đã sửa", prescription="Đơn cũ", pdf_url="medical-pdfs/old.pdf",
            consultation_completed_at=self.now - timedelta(days=1))
        context = {"case_ref": "case1", "image_ref": "image1"}
        with self.assertRaises(HTTPException) as error:
            await self.book(medical_record_id=record_id, context_ref=context)
        self.assertEqual(error.exception.status_code, 409)
        async with self.factory() as db:
            record = await db.get(MedicalRecord, record_id)
            self.assertEqual(record.appointment_id, old_id)
            self.assertEqual(record.doctor_id, self.doctors[1])
            self.assertEqual(record.doctor_diagnosis, "Kết quả bác sĩ đã sửa")
            self.assertEqual(record.prescription, "Đơn cũ")
            self.assertEqual(record.pdf_url, "medical-pdfs/old.pdf")

    async def test_ai_bound_to_unfinished_appointment_cannot_be_booked_again(self):
        slot_id = await self.slot()
        old_id = uuid4()
        async with self.factory() as db:
            db.add(Appointment(id=old_id, patient_id=self.patients[0], doctor_id=self.doctors[1],
                scheduled_at=as_utc_datetime(self.start - timedelta(days=1)), status=AppointmentStatus.confirmed))
            await db.commit()
        record_id = await self.record(appointment_id=old_id)
        with self.assertRaises(HTTPException) as error:
            await self.book(medical_record_id=record_id)
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(await self.counts(), (1, 0, 0, 0))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, slot_id)).status, "AVAILABLE")
            self.assertEqual((await db.get(MedicalRecord, record_id)).appointment_id, old_id)

    async def test_missing_or_foreign_chat_session_is_rejected_without_booking(self):
        await self.slot()
        async with self.factory() as db:
            foreign_id = uuid4()
            db.add(ChatSession(id=foreign_id, patient_id=self.patients[1]))
            await db.commit()
        for session_id in (uuid4(), foreign_id):
            with self.subTest(session=session_id), self.assertRaises(HTTPException) as raised:
                await self.book(chat_session_id=session_id)
            self.assertEqual(raised.exception.status_code, 404)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))

    async def test_twin_must_match_chat_session_but_can_belong_to_other_eligible_doctor(self):
        await self.slot()
        async with self.factory() as db:
            twin_ids = [uuid4(), uuid4()]
            db.add_all([DoctorDigitalTwin(id=tid, doctor_id=doctor_id, twin_name="Tư vấn kiểm thử", is_active=True)
                        for tid, doctor_id in zip(twin_ids, self.doctors)])
            await db.flush()
            session_id = uuid4()
            db.add(ChatSession(id=session_id, patient_id=self.patients[0], twin_id=twin_ids[1]))
            await db.commit()
        with self.assertRaises(HTTPException) as raised:
            await self.book(chat_session_id=session_id, twin_id=twin_ids[0])
        self.assertEqual(raised.exception.status_code, 400)
        self.assertEqual(await self.counts(), (0, 0, 0, 0))
        booked = await self.book(chat_session_id=session_id, twin_id=twin_ids[1])
        self.assertEqual(booked.doctor_id, self.doctors[0])
        self.assertEqual(booked.twin_id, twin_ids[1])
        self.assertEqual(booked.chat_session_id, session_id)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))


if __name__ == "__main__":
    unittest.main()
