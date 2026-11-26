"""Lịch giao nhau của bệnh nhân: đặt mới, đổi giờ và tranh chấp PostgreSQL."""
import asyncio
import os
import unittest
from datetime import timedelta
from uuid import uuid4
from fastapi import HTTPException
from sqlalchemy import select
from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.user import User
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.slot_repository import SlotRepository
from app.schemas.appointment import AppointmentStatusUpdate
from app.services.appointment_service import AppointmentService
from tests import test_selected_doctor_booking as fixtures


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class PatientBookingOverlapTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await fixtures.SelectedDoctorBookingTests.asyncSetUp(self)
        # Các ca giao nhau bắt đầu trước/sau giờ mẫu đều còn đủ 60 phút.
        self.clock_mock.return_value = (self.now - timedelta(hours=1), self.now)
    asyncTearDown = fixtures.SelectedDoctorBookingTests.asyncTearDown
    slot = fixtures.SelectedDoctorBookingTests.slot
    book = fixtures.SelectedDoctorBookingTests.book
    counts = fixtures.SelectedDoctorBookingTests.counts

    async def move(self, ident, start):
        async with self.factory() as db:
            actor = await db.get(User, self.receptionist)
            # ĐC-02 chặn đổi trực tiếp lịch confirmed. Các ca này tiếp tục
            # kiểm tra đường xử lý pending cũ mà lễ tân vẫn được sử dụng.
            row = await db.get(Appointment, ident)
            row.status = AppointmentStatus.pending
            await db.flush()
            return await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).update_status(
                ident, AppointmentStatusUpdate(status="rescheduled", scheduled_at=start), actor)

    async def assert_conflict(self, call):
        with self.assertRaises(HTTPException) as caught:
            await call
        self.assertEqual(caught.exception.status_code, 409)

    async def test_same_patient_same_time_other_doctor_rolls_back_everything(self):
        await self.slot()
        free = await self.slot(doctor_id=self.doctors[1])
        await self.book()
        await self.assert_conflict(self.book(doctor_id=self.doctors[1]))
        self.assertEqual(await self.counts(), (1, 1, 3, 1))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, free)).status, "AVAILABLE")

    async def test_partial_overlap_on_either_side_is_rejected(self):
        await self.slot()
        await self.book()
        for offset in (-15, 15):
            start = self.start + timedelta(minutes=offset)
            await self.slot(doctor_id=self.doctors[1], start=start)
            await self.assert_conflict(self.book(doctor_id=self.doctors[1], start=start))
        self.assertEqual(await self.counts(), (1, 1, 3, 1))

    async def test_contained_and_enclosing_intervals_are_rejected(self):
        await self.slot()
        await self.book()
        for offset, duration in ((5, 10), (-15, 60)):
            start = self.start + timedelta(minutes=offset)
            slot = await self.slot(doctor_id=self.doctors[1], start=start)
            async with self.factory() as db:
                row = await db.get(DoctorTimeSlot, slot)
                row.end_time = start + timedelta(minutes=duration)
                await db.commit()
            await self.assert_conflict(self.book(doctor_id=self.doctors[1], start=start))
        self.assertEqual(await self.counts(), (1, 1, 3, 1))

    async def test_adjacent_appointments_are_allowed(self):
        await self.slot()
        next_start = self.start + timedelta(minutes=30)
        await self.slot(start=next_start)
        first = await self.book()
        second = await self.book(start=next_start)
        self.assertNotEqual(first.id, second.id)
        self.assertEqual(await self.counts(), (2, 2, 6, 2))

    async def test_legacy_pending_and_rescheduled_block_new_booking(self):
        await self.slot()
        await self.slot(doctor_id=self.doctors[1])
        first = await self.book()
        for state in (AppointmentStatus.pending, AppointmentStatus.rescheduled):
            async with self.factory() as db:
                row = await db.get(Appointment, first.id)
                row.status = state
                await db.commit()
            await self.assert_conflict(self.book(doctor_id=self.doctors[1]))
        self.assertEqual(await self.counts(), (1, 1, 3, 1))

    async def test_terminal_appointments_do_not_block_new_booking(self):
        await self.slot()
        async with self.factory() as db:
            for state in (AppointmentStatus.cancelled, AppointmentStatus.completed, AppointmentStatus.no_show):
                db.add(Appointment(id=uuid4(), patient_id=self.patients[0], doctor_id=self.doctors[1],
                    scheduled_at=fixtures.as_utc_datetime(self.start), duration_minutes=30, status=state))
            await db.commit()
        await self.book()
        self.assertEqual(await self.counts(), (4, 1, 3, 1))

    async def test_same_key_replay_still_returns_original_and_has_no_extra_effects(self):
        await self.slot()
        key = uuid4()
        first = await self.book(key=key)
        again = await self.book(key=key)
        self.assertEqual(first.id, again.id)
        self.assertEqual(await self.counts(), (1, 1, 3, 1))

    async def test_concurrent_different_keys_and_doctors_have_only_one_winner(self):
        await self.slot()
        await self.slot(doctor_id=self.doctors[1])
        results = await asyncio.gather(self.book(), self.book(doctor_id=self.doctors[1]), return_exceptions=True)
        self.assertEqual(sum(isinstance(row, Appointment) for row in results), 1, repr(results))
        self.assertEqual([row.status_code for row in results if isinstance(row, HTTPException)], [409], repr(results))
        self.assertEqual(await self.counts(), (1, 1, 3, 1))

    async def test_reschedule_to_overlap_keeps_old_slot_and_appointment(self):
        await self.slot()
        later = self.start + timedelta(hours=2)
        old_slot = await self.slot(doctor_id=self.doctors[1], start=later)
        target = self.start + timedelta(minutes=15)
        new_slot = await self.slot(doctor_id=self.doctors[1], start=target)
        await self.book()
        second = await self.book(doctor_id=self.doctors[1], start=later)
        await self.assert_conflict(self.move(second.id, target))
        self.assertEqual(await self.counts(), (2, 2, 6, 2))
        async with self.factory() as db:
            row = await db.get(Appointment, second.id)
            self.assertEqual(row.slot_id, old_slot)
            self.assertEqual(row.status, AppointmentStatus.confirmed)
            self.assertEqual((await db.get(DoctorTimeSlot, old_slot)).status, "BOOKED")
            self.assertEqual((await db.get(DoctorTimeSlot, new_slot)).status, "AVAILABLE")

    async def test_reschedule_can_overlap_its_own_old_interval(self):
        await self.slot()
        target = self.start + timedelta(minutes=15)
        target_slot = await self.slot(start=target)
        first = await self.book()
        moved = await self.move(first.id, target)
        self.assertEqual(moved.id, first.id)
        self.assertEqual(moved.slot_id, target_slot)
        self.assertEqual(moved.status, AppointmentStatus.rescheduled)

    async def test_booking_and_reschedule_share_the_patient_lock(self):
        later = self.start + timedelta(hours=2)
        await self.slot(doctor_id=self.doctors[1], start=later)
        original = await self.book(doctor_id=self.doctors[1], start=later)
        await self.slot()
        await self.slot(doctor_id=self.doctors[1])
        results = await asyncio.gather(self.book(), self.move(original.id, self.start), return_exceptions=True)
        self.assertEqual(sum(isinstance(row, Appointment) for row in results), 1, repr(results))
        self.assertEqual([row.status_code for row in results if isinstance(row, HTTPException)], [409], repr(results))
        async with self.factory() as db:
            active = (await db.scalars(select(Appointment).where(
                Appointment.patient_id == self.patients[0],
                Appointment.scheduled_at == fixtures.as_utc_datetime(self.start)))).all()
            self.assertEqual(len(active), 1)
