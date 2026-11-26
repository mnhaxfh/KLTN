"""Đặt lịch và xóa lịch trực không được làm mất chỗ đã xác nhận."""
import asyncio
import os
import unittest
from datetime import date, datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.models
from app.core.config import settings
from app.db.database import Base
from app.models.doctor import ApprovalStatus, Doctor
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot, SlotStatus
from app.models.medical_record import MedicalRecord
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.repositories.doctor_schedule_repository import DoctorScheduleRepository
from app.repositories.slot_repository import SlotRepository


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class BookingScheduleRaceTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.policy = patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False)
        self.policy.start()
        self.addCleanup(self.policy.stop)
        self.schema = "booking_schedule_race_" + uuid4().hex
        self.engine = create_async_engine(
            os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema, "statement_timeout": "5000"}},
        )
        self.addAsyncCleanup(self.drop_schema)
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        self.day = date(2035, 11, 2)
        self.start = datetime(2035, 11, 2, 10)
        self.cutoff = self.start - timedelta(hours=1)
        self.doctor_id, self.other_doctor_id = uuid4(), uuid4()
        self.patient_ids = [uuid4(), uuid4()]
        async with self.factory() as db:
            for user_id, role in [(self.doctor_id, UserRole.doctor),
                                  (self.other_doctor_id, UserRole.doctor),
                                  *((patient_id, UserRole.patient) for patient_id in self.patient_ids)]:
                db.add(User(id=user_id, email=f"{user_id}@example.test", hashed_password="test-only",
                            role=role, is_active=True, identity_source="dentai", external_user_id=str(user_id)))
            await db.flush()
            db.add_all([Doctor(doctor_id=doctor_id, full_name=f"Bác sĩ {doctor_id}",
                               approval_status=ApprovalStatus.approved)
                        for doctor_id in (self.doctor_id, self.other_doctor_id)])
            db.add_all([Patient(patient_id=patient_id, full_name="Bệnh nhân kiểm thử")
                        for patient_id in self.patient_ids])
            await db.flush()
            self.schedule_id, self.other_schedule_id = uuid4(), uuid4()
            db.add_all([DoctorSchedule(id=schedule_id, doctor_id=doctor_id, work_date=self.day)
                        for schedule_id, doctor_id in [(self.schedule_id, self.doctor_id),
                                                       (self.other_schedule_id, self.other_doctor_id)]])
            await db.flush()
            self.slot_id, self.other_slot_id = uuid4(), uuid4()
            db.add_all([DoctorTimeSlot(id=slot_id, schedule_id=schedule_id, doctor_id=doctor_id,
                                      start_time=self.start, end_time=self.start + timedelta(minutes=30),
                                      status=SlotStatus.available)
                        for slot_id, schedule_id, doctor_id in [
                            (self.slot_id, self.schedule_id, self.doctor_id),
                            (self.other_slot_id, self.other_schedule_id, self.other_doctor_id),
                        ]])
            await db.commit()

    async def drop_schema(self):
        try:
            async with self.engine.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{self.schema}" CASCADE'))
        finally:
            await self.engine.dispose()

    async def reserve_and_commit(self, patient_id, doctor_id=None):
        async with self.factory() as db:
            slot = await SlotRepository(db).reserve_for_doctor(
                self.start, patient_id, doctor_id or self.doctor_id, not_before=self.cutoff,
            )
            result = slot.id if slot else None
            await db.commit()
            return result

    async def test_two_patients_competing_for_selected_doctor_only_one_succeeds(self):
        results = await asyncio.gather(*(self.reserve_and_commit(patient_id) for patient_id in self.patient_ids))
        self.assertEqual(results.count(self.slot_id), 1)
        self.assertEqual(results.count(None), 1)
        async with self.factory() as db:
            chosen = await db.get(DoctorTimeSlot, self.slot_id)
            other = await db.get(DoctorTimeSlot, self.other_slot_id)
            self.assertEqual(chosen.status, SlotStatus.booked.value)
            self.assertIn(chosen.reserved_by_patient_id, self.patient_ids)
            self.assertEqual(other.status, SlotStatus.available.value)
            self.assertIsNone(other.reserved_by_patient_id)

    async def test_selected_doctor_does_not_fall_back_to_another_doctor_at_same_time(self):
        self.assertEqual(await self.reserve_and_commit(self.patient_ids[0]), self.slot_id)
        self.assertIsNone(await self.reserve_and_commit(self.patient_ids[1]))
        self.assertEqual(await self.reserve_and_commit(self.patient_ids[1], self.other_doctor_id), self.other_slot_id)

    async def test_booking_first_blocks_schedule_deletion_and_preserves_booked_slot(self):
        async with self.factory() as booking_db, self.factory() as deleting_db:
            slot = await SlotRepository(booking_db).reserve_for_doctor(
                self.start, self.patient_ids[0], self.doctor_id, not_before=self.cutoff,
            )
            self.assertEqual(slot.id, self.slot_id)
            task = asyncio.create_task(
                DoctorScheduleRepository(deleting_db).deactivate_schedule(self.schedule_id, self.doctor_id)
            )
            try:
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(task), timeout=0.15)
                await booking_db.commit()
                self.assertFalse(await asyncio.wait_for(task, timeout=3))
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                await deleting_db.rollback()
        async with self.factory() as db:
            self.assertIsNotNone(await db.get(DoctorSchedule, self.schedule_id))
            slot = await db.get(DoctorTimeSlot, self.slot_id)
            self.assertEqual(slot.status, SlotStatus.booked.value)
            self.assertEqual(slot.reserved_by_patient_id, self.patient_ids[0])

    async def test_schedule_deletion_first_prevents_booking_after_schedule_is_removed(self):
        async with self.factory() as deleting_db:
            # Giữ cùng khóa mà thao tác xóa lấy trước khi đếm/xóa slot.
            await deleting_db.scalar(select(DoctorSchedule).where(
                DoctorSchedule.id == self.schedule_id,
            ).with_for_update(of=DoctorSchedule))
            task = asyncio.create_task(self.reserve_and_commit(self.patient_ids[0]))
            try:
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(task), timeout=0.15)
                self.assertTrue(await DoctorScheduleRepository(deleting_db).deactivate_schedule(
                    self.schedule_id, self.doctor_id,
                ))
                self.assertIsNone(await asyncio.wait_for(task, timeout=3))
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
        async with self.factory() as db:
            self.assertIsNone(await db.get(DoctorSchedule, self.schedule_id))
            self.assertIsNone(await db.get(DoctorTimeSlot, self.slot_id))

    async def test_account_lock_committed_while_booking_waits_is_rechecked(self):
        async with self.factory() as locking_db:
            user = await locking_db.scalar(select(User).where(User.id == self.doctor_id).with_for_update())
            user.is_active = False
            await locking_db.flush()
            task = asyncio.create_task(self.reserve_and_commit(self.patient_ids[0]))
            try:
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(task), timeout=0.15)
                await locking_db.commit()
                self.assertIsNone(await asyncio.wait_for(task, timeout=3))
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, self.slot_id)).status, SlotStatus.available.value)

    async def test_approval_change_committed_while_booking_waits_is_rechecked(self):
        async with self.factory() as approving_db:
            doctor = await approving_db.scalar(select(Doctor).where(
                Doctor.doctor_id == self.doctor_id,
            ).with_for_update())
            doctor.approval_status = ApprovalStatus.rejected
            await approving_db.flush()
            task = asyncio.create_task(self.reserve_and_commit(self.patient_ids[0]))
            try:
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(task), timeout=0.15)
                await approving_db.commit()
                self.assertIsNone(await asyncio.wait_for(task, timeout=3))
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, self.slot_id)).status, SlotStatus.available.value)

    async def test_legacy_reservation_first_is_not_deleted_after_committing_booked(self):
        async with self.factory() as booking_db, self.factory() as deleting_db:
            # Bỏ bác sĩ còn lại khỏi pool để nhánh legacy chọn đúng lịch cần xóa.
            other = await booking_db.get(DoctorTimeSlot, self.other_slot_id)
            other.status = SlotStatus.blocked.value
            await booking_db.commit()
            slot = await SlotRepository(booking_db).reserve_and_confirm_by_time(self.start, self.patient_ids[0])
            self.assertEqual(slot.id, self.slot_id)
            task = asyncio.create_task(
                DoctorScheduleRepository(deleting_db).deactivate_schedule(self.schedule_id, self.doctor_id)
            )
            try:
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(task), timeout=0.15)
                await booking_db.commit()
                self.assertFalse(await asyncio.wait_for(task, timeout=3))
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                await deleting_db.rollback()
        async with self.factory() as db:
            self.assertIsNotNone(await db.get(DoctorSchedule, self.schedule_id))
            self.assertEqual((await db.get(DoctorTimeSlot, self.slot_id)).status, SlotStatus.booked.value)

    async def test_schedule_deletion_locks_slots_before_legacy_reservation(self):
        async with self.factory() as deleting_db, self.factory() as booking_db:
            # Chặn bác sĩ khác để không nhầm SKIP LOCKED thành fallback thành công.
            other = await deleting_db.get(DoctorTimeSlot, self.other_slot_id)
            other.status = SlotStatus.blocked.value
            await deleting_db.commit()
            await deleting_db.scalar(select(DoctorSchedule).where(
                DoctorSchedule.id == self.schedule_id,
            ).with_for_update(of=DoctorSchedule))
            await deleting_db.execute(select(DoctorTimeSlot.id).where(
                DoctorTimeSlot.schedule_id == self.schedule_id,
            ).order_by(DoctorTimeSlot.id).with_for_update(of=DoctorTimeSlot))
            self.assertIsNone(await SlotRepository(booking_db).reserve_and_confirm_by_time(
                self.start, self.patient_ids[0],
            ))
            await booking_db.rollback()
            self.assertTrue(await DoctorScheduleRepository(deleting_db).deactivate_schedule(
                self.schedule_id, self.doctor_id,
            ))
        async with self.factory() as db:
            self.assertIsNone(await db.get(DoctorTimeSlot, self.slot_id))
            self.assertIsNone(await db.get(DoctorSchedule, self.schedule_id))

    async def test_booking_doctor_lock_allows_clinical_record_doctor_foreign_key(self):
        async with self.factory() as setup_db:
            record = MedicalRecord(patient_id=self.patient_ids[0], source="dentai")
            setup_db.add(record)
            await setup_db.commit()
            record_id = record.id

        reserved = asyncio.Event()
        async def reserve_then_attach_record():
            async with self.factory() as booking_db:
                slot = await SlotRepository(booking_db).reserve_for_doctor(
                    self.start, self.patient_ids[0], self.doctor_id, not_before=self.cutoff,
                )
                self.assertIsNotNone(slot)
                reserved.set()
                await booking_db.scalar(select(MedicalRecord).where(
                    MedicalRecord.id == record_id,
                ).with_for_update(of=MedicalRecord))
                await booking_db.commit()
                return slot.id

        async with self.factory() as diagnosing_db:
            record = await diagnosing_db.scalar(select(MedicalRecord).where(
                MedicalRecord.id == record_id,
            ).with_for_update(of=MedicalRecord))
            task = asyncio.create_task(reserve_then_attach_record())
            try:
                # Đặt lịch giữ khóa bác sĩ rồi đợi hồ sơ đang được chẩn đoán.
                await asyncio.wait_for(reserved.wait(), timeout=3)
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(task), timeout=0.15)
                # Gán FK cần KEY SHARE trên Doctor; phải tương thích với
                # NO KEY UPDATE để chẩn đoán commit và nhả hồ sơ cho đặt lịch.
                record.doctor_id = self.doctor_id
                record.doctor_diagnosis = "Kết quả khám"
                await asyncio.wait_for(diagnosing_db.commit(), timeout=3)
                self.assertEqual(await asyncio.wait_for(task, timeout=3), self.slot_id)
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
        async with self.factory() as db:
            self.assertEqual((await db.get(MedicalRecord, record_id)).doctor_id, self.doctor_id)
            self.assertEqual((await db.get(DoctorTimeSlot, self.slot_id)).status, SlotStatus.booked.value)


if __name__ == "__main__":
    unittest.main()
