"""Đổi bác sĩ nguyên tử bằng PostgreSQL riêng từng schema, gồm tranh chấp thực."""
import asyncio
import importlib.util
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from alembic.migration import MigrationContext
from alembic.operations import Operations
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
from app.schemas.appointment import AppointmentDoctorChange
from app.services.appointment_service import AppointmentService
from app.services.notification_service import NotificationService
from app.utils.datetime import as_utc_datetime


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class DoctorReassignmentPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = "doctor_change_" + uuid4().hex
        self.engine = create_async_engine(os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema, "application_name": self.schema,
                                              "statement_timeout": "8000"}})
        self.addAsyncCleanup(self.drop_schema)
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        self.now = datetime(2035, 11, 2, 2, tzinfo=timezone.utc)
        self.start = datetime(2035, 11, 2, 10)  # 03:00 UTC, luôn giữ nguyên giờ Việt Nam.
        policy = patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False)
        policy.start()
        self.addCleanup(policy.stop)
        clock = patch("app.services.appointment_service.doctor_change_now", side_effect=lambda: self.now)
        self.clock = clock.start()
        self.addCleanup(clock.stop)
        publisher = patch.object(NotificationService, "publish", new_callable=AsyncMock)
        self.publish = publisher.start()
        self.addCleanup(publisher.stop)
        metadata = patch("app.services.dentai_client.DentAIClient.get_appointment_metadata", AsyncMock(return_value={}))
        metadata.start()
        self.addCleanup(metadata.stop)
        self.patients = [uuid4(), uuid4()]
        self.doctors = [uuid4() for _ in range(4)]
        self.receptions = [uuid4() for _ in range(4)]
        self.ident, self.twin_id, self.chat_id, self.record_id = [uuid4() for _ in range(4)]
        self.slots, self.schedules = [], []
        self.context = {"case_ref": "case_keep", "image_ref": "image_keep"}
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        async with self.factory() as db:
            for ident, role in ([(uid, UserRole.patient) for uid in self.patients] +
                                [(uid, UserRole.doctor) for uid in self.doctors] +
                                [(uid, UserRole.receptionist) for uid in self.receptions]):
                db.add(User(id=ident, email=f"{ident}@example.test", hashed_password="test-only",
                    role=role, is_active=ident != self.receptions[2], identity_source="dentai",
                    external_user_id=None if ident == self.receptions[3] else str(ident), security_version=5))
            await db.flush()
            db.add_all([Patient(patient_id=uid, full_name=f"Bệnh nhân {index}")
                        for index, uid in enumerate(self.patients)])
            db.add_all([Doctor(doctor_id=uid, full_name=f"Bác sĩ {index}", specialty="Nha khoa",
                               approval_status=ApprovalStatus.approved)
                        for index, uid in enumerate(self.doctors)])
            db.add_all([Receptionist(receptionist_id=uid, full_name="Lễ tân kiểm thử")
                        for uid in self.receptions])
            await db.flush()
            db.add(DoctorDigitalTwin(id=self.twin_id, doctor_id=self.doctors[0], twin_name="AI giữ nguyên"))
            await db.flush()
            db.add(ChatSession(id=self.chat_id, patient_id=self.patients[0], twin_id=self.twin_id))
            for index, uid in enumerate(self.doctors):
                schedule = DoctorSchedule(doctor_id=uid, work_date=self.start.date(), is_active=True)
                db.add(schedule)
                await db.flush()
                slot = DoctorTimeSlot(schedule_id=schedule.id, doctor_id=uid, start_time=self.start,
                    end_time=self.start + timedelta(minutes=30), status="BOOKED" if index == 0 else "AVAILABLE",
                    reserved_by_patient_id=self.patients[0] if index == 0 else None)
                db.add(slot)
                await db.flush()
                self.schedules.append(schedule.id)
                self.slots.append(slot.id)
            db.add(Appointment(id=self.ident, patient_id=self.patients[0], doctor_id=self.doctors[0],
                slot_id=self.slots[0], scheduled_at=as_utc_datetime(self.start), duration_minutes=30,
                status=AppointmentStatus.confirmed, reason="Khám định kỳ", twin_id=self.twin_id,
                chat_session_id=self.chat_id, sync_context=self.context, schedule_revision=2))
            await db.flush()
            db.add(MedicalRecord(id=self.record_id, patient_id=self.patients[0], appointment_id=self.ident,
                twin_id=self.twin_id, chat_session_id=self.chat_id, source="dentai", dental_case_id=781,
                ai_diagnosis_text="Kết quả AI trước khám", ai_result_metadata={"images": [self.context]}))
            await db.commit()

    async def drop_schema(self):
        try:
            async with self.engine.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{self.schema}" CASCADE'))
        finally:
            await self.engine.dispose()

    async def mutate(self, model, ident, **values):
        async with self.factory() as db:
            key = User.id if model is User else Doctor.doctor_id if model is Doctor else model.id
            await db.execute(update(model).where(key == ident).values(**values))
            await db.commit()

    def payload(self, doctor=None, revision=2, reason="Bác sĩ bận đột xuất"):
        return AppointmentDoctorChange(doctor_id=doctor or self.doctors[1],
            expected_schedule_revision=revision, reason=reason)

    async def change(self, *, ident=None, doctor=None, revision=2, actor=None, reason="Bác sĩ bận đột xuất"):
        async with self.factory() as db:
            user = await db.get(User, actor or self.receptions[0])
            return await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).change_doctor(
                ident or self.ident, self.payload(doctor, revision, reason), user)

    async def options(self):
        async with self.factory() as db:
            user = await db.get(User, self.receptions[0])
            return await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).get_doctor_options(
                self.ident, user)

    async def assert_unchanged(self, notification_count=0):
        async with self.factory() as db:
            appt = await db.get(Appointment, self.ident)
            self.assertEqual((appt.doctor_id, appt.slot_id, appt.schedule_revision, appt.doctor_change_history),
                             (self.doctors[0], self.slots[0], 2, []))
            old, new = await db.get(DoctorTimeSlot, self.slots[0]), await db.get(DoctorTimeSlot, self.slots[1])
            self.assertEqual((old.status, old.reserved_by_patient_id), ("BOOKED", self.patients[0]))
            if new is not None:
                self.assertEqual(new.status, "AVAILABLE")
            self.assertEqual(await db.scalar(select(func.count()).select_from(WebhookOutbox)), 0)
            if notification_count is not None:
                self.assertEqual(await db.scalar(select(func.count()).select_from(Notification)), notification_count)

    async def assert_conflict(self, **kwargs):
        with self.assertRaises(HTTPException) as error:
            await self.change(**kwargs)
        self.assertEqual(error.exception.status_code, 409)
        return error.exception

    async def wait_for_lock(self):
        async def observed():
            for _ in range(80):
                async with self.engine.connect() as conn:
                    waiting = await conn.scalar(text("SELECT count(*) FROM pg_stat_activity "
                        "WHERE application_name=:name AND wait_event_type='Lock' AND pid<>pg_backend_pid()"),
                        {"name": self.schema})
                if waiting:
                    return
                await asyncio.sleep(0.025)
            self.fail("Yêu cầu đổi bác sĩ không đợi khóa PostgreSQL như dự kiến")
        await asyncio.wait_for(observed(), timeout=5)

    async def test_old_direct_mutation_requires_patient_proposal(self):
        # ĐC-02 chuyển các ca ghi lịch/slot sang test_appointment_change_proposals.
        # API cũ vẫn giữ hợp đồng HTTP nhưng không còn được ghi lịch trực tiếp.
        for state in ("confirmed", "pending", "rescheduled", "completed", "cancelled", "no_show"):
            await self.mutate(Appointment, self.ident, status=state)
            await self.assert_conflict()
            await self.assert_unchanged()

    async def test_candidate_list_keeps_exact_available_slot_and_cutoff(self):
        self.assertEqual({d.doctor_id for d in (await self.options()).doctors}, set(self.doctors[1:]))
        await self.mutate(DoctorTimeSlot, self.slots[2], end_time=self.start + timedelta(minutes=60))
        await self.mutate(DoctorTimeSlot, self.slots[3], status="RESERVED",
                          reserved_by_patient_id=self.patients[1])
        self.assertEqual([d.doctor_id for d in (await self.options()).doctors], [self.doctors[1]])
        self.now = as_utc_datetime(self.start) - timedelta(minutes=30) + timedelta(microseconds=1)
        self.assertFalse((await self.options()).can_change)
        self.assertEqual((await self.options()).doctors, [])

    async def test_options_exclude_ineligible_doctor_and_inactive_schedule(self):
        await self.mutate(User, self.doctors[1], is_active=False)
        await self.mutate(Doctor, self.doctors[2], approval_status=ApprovalStatus.pending)
        await self.mutate(DoctorSchedule, self.schedules[3], is_active=False)
        self.assertEqual((await self.options()).doctors, [])


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class DoctorReassignmentMigrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = "doctor_change_migration_" + uuid4().hex
        self.engine = create_async_engine(os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema}})
        self.addAsyncCleanup(self.drop_schema)
        self.ident = uuid4()
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.execute(text("CREATE TABLE appointments (id uuid PRIMARY KEY, schedule_revision bigint NOT NULL DEFAULT 0)"))
            await conn.execute(text("INSERT INTO appointments (id, schedule_revision) VALUES (:id, 7)"), {"id": self.ident})
        path = Path(__file__).parents[1] / "alembic/versions/q5a6b7c8d9e0_appointment_doctor_change_history.py"
        spec = importlib.util.spec_from_file_location("doctor_change_migration", path)
        self.migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.migration)

    async def drop_schema(self):
        try:
            async with self.engine.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{self.schema}" CASCADE'))
        finally:
            await self.engine.dispose()

    async def migrate(self, conn, action):
        def run(sync):
            with Operations.context(MigrationContext.configure(sync)):
                getattr(self.migration, action)()
        await conn.run_sync(run)

    async def test_upgrade_backfills_jsonb_history_and_server_default_for_existing_and_new_rows(self):
        async with self.engine.begin() as conn:
            await self.migrate(conn, "upgrade")
            row = (await conn.execute(text("SELECT schedule_revision, doctor_change_history, "
                                           "pg_typeof(doctor_change_history)::text FROM appointments"))).one()
            self.assertEqual(tuple(row), (7, [], "jsonb"))
            fresh = uuid4()
            await conn.execute(text("INSERT INTO appointments (id) VALUES (:id)"), {"id": fresh})
            self.assertEqual(await conn.scalar(text("SELECT doctor_change_history FROM appointments WHERE id=:id"),
                                               {"id": fresh}), [])
            await self.migrate(conn, "downgrade")
            self.assertEqual(await conn.scalar(text("SELECT schedule_revision FROM appointments WHERE id=:id"),
                                               {"id": self.ident}), 7)

    async def test_downgrade_refuses_to_erase_nonempty_doctor_change_history(self):
        async with self.engine.begin() as conn:
            await self.migrate(conn, "upgrade")
            history = [{"actor_id": str(uuid4()), "reason": "Lý do phải được giữ lại", "schedule_revision": 8}]
            await conn.execute(text("UPDATE appointments SET doctor_change_history=CAST(:history AS jsonb)"),
                               {"history": json.dumps(history)})
            with self.assertRaisesRegex(RuntimeError, "lịch sử đổi bác sĩ"):
                await self.migrate(conn, "downgrade")
            self.assertEqual(await conn.scalar(text("SELECT doctor_change_history FROM appointments")), history)


if __name__ == "__main__":
    unittest.main()
