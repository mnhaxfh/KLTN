"""Kiểm thử SQL lịch trống trong schema PostgreSQL riêng cho từng tình huống."""
import os
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.models
from app.core.config import settings
from app.db.database import Base
from app.models.doctor import ApprovalStatus, Doctor
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot, SlotStatus
from app.models.user import User, UserRole
from app.repositories.slot_repository import SlotRepository
from app.utils.datetime import VIETNAM_TZ, as_vietnam_datetime


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class BookingAvailabilityRepositoryTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.policy = patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False)
        self.policy.start()
        self.addCleanup(self.policy.stop)
        self.schema = "booking_availability_" + uuid4().hex
        self.engine = create_async_engine(
            os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"],
            poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema}},
        )
        self.addAsyncCleanup(self.drop_schema)
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        self.day = date(2035, 11, 1)
        self.now = datetime.combine(self.day, datetime.min.time()).replace(hour=8)

    async def drop_schema(self):
        try:
            async with self.engine.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{self.schema}" CASCADE'))
        finally:
            await self.engine.dispose()

    async def add_doctor(self, db, name, *, user_changes=None, approval=ApprovalStatus.approved):
        doctor_id = uuid4()
        values = {
            "id": doctor_id,
            "email": f"{doctor_id}@example.test",
            "hashed_password": "isolated-test-only",
            "role": UserRole.doctor,
            "is_active": True,
            "identity_source": "dentai",
            "external_user_id": str(doctor_id),
        }
        values.update(user_changes or {})
        db.add(User(**values))
        await db.flush()
        doctor = Doctor(doctor_id=doctor_id, full_name=name, specialty="Nha khoa", approval_status=approval)
        db.add(doctor)
        await db.flush()
        return doctor

    async def add_schedule(self, db, doctor, *, day=None, active=True):
        schedule = DoctorSchedule(doctor_id=doctor.doctor_id, work_date=day or self.day, is_active=active)
        db.add(schedule)
        await db.flush()
        return schedule

    async def add_slot(self, db, doctor, schedule, start, status=SlotStatus.available):
        slot = DoctorTimeSlot(
            schedule_id=schedule.id, doctor_id=doctor.doctor_id, start_time=start,
            end_time=start + timedelta(minutes=30), status=status,
        )
        db.add(slot)
        await db.flush()
        return slot

    def expected(self, start, count):
        return {"start_time": as_vietnam_datetime(start).isoformat(), "open_count": count}

    async def test_doctor_filter_never_pools_another_doctors_open_slot(self):
        async with self.factory() as db:
            first = await self.add_doctor(db, "Bác sĩ A")
            second = await self.add_doctor(db, "Bác sĩ B")
            first_schedule = await self.add_schedule(db, first)
            second_schedule = await self.add_schedule(db, second)
            await self.add_slot(db, first, first_schedule, self.now, SlotStatus.booked)
            await self.add_slot(db, second, second_schedule, self.now)
            later = self.now + timedelta(hours=1)
            await self.add_slot(db, first, first_schedule, later)
            await self.add_slot(db, second, second_schedule, later)
            await db.commit()
            repo = SlotRepository(db)
            self.assertEqual(await repo.get_available_times(self.day), [self.expected(self.now, 1), self.expected(later, 2)])
            self.assertEqual(await repo.get_available_times(self.day, doctor_id=first.doctor_id), [self.expected(later, 1)])
            self.assertEqual(
                await repo.get_available_times_range(self.day, self.day, doctor_id=second.doctor_id),
                [self.expected(self.now, 1), self.expected(later, 1)],
            )
            self.assertEqual(await repo.get_available_times(self.day, doctor_id=uuid4()), [])

    async def test_cutoff_inclusive_at_sixty_minutes_and_equivalent_vietnam_utc(self):
        cutoff = self.now + timedelta(hours=1)
        before = self.now + timedelta(minutes=59, seconds=59)
        later = cutoff + timedelta(minutes=30)
        async with self.factory() as db:
            for name in ("Bác sĩ A", "Bác sĩ B"):
                doctor = await self.add_doctor(db, name)
                schedule = await self.add_schedule(db, doctor)
                await self.add_slot(db, doctor, schedule, before)
                await self.add_slot(db, doctor, schedule, cutoff)
                await self.add_slot(db, doctor, schedule, later,
                                    SlotStatus.available if name.endswith("A") else SlotStatus.blocked)
            await db.commit()
            repo = SlotRepository(db)
            expected = [self.expected(cutoff, 2), self.expected(later, 1)]
            for minimum in (cutoff, cutoff.replace(tzinfo=VIETNAM_TZ),
                            cutoff.replace(tzinfo=VIETNAM_TZ).astimezone(timezone.utc)):
                with self.subTest(not_before=minimum):
                    self.assertEqual(await repo.get_available_times(self.day, not_before=minimum), expected)
                    self.assertEqual(await repo.get_available_times_range(self.day, self.day, not_before=minimum), expected)
                    counts = await repo.list_doctors_for_day(self.day, not_before=minimum)
                    self.assertEqual({row["full_name"]: row["available_slot_count"] for row in counts},
                                     {"Bác sĩ A": 2, "Bác sĩ B": 1})

    async def test_legacy_defaults_keep_a_slot_starting_in_forty_five_minutes(self):
        start = self.now + timedelta(minutes=45)
        async with self.factory() as db:
            doctor = await self.add_doctor(db, "Bác sĩ cũ")
            schedule = await self.add_schedule(db, doctor)
            await self.add_slot(db, doctor, schedule, start)
            await db.commit()
            repo = SlotRepository(db)
            self.assertEqual(await repo.get_available_times(self.day), [self.expected(start, 1)])
            self.assertEqual(await repo.get_available_times_range(self.day, self.day), [self.expected(start, 1)])
            self.assertEqual((await repo.list_doctors_for_day(self.day))[0]["available_slot_count"], 1)
            self.assertEqual(await repo.get_available_times(self.day, not_before=self.now + timedelta(hours=1)), [])

    async def test_doctor_list_keeps_zero_capacity_and_more_than_two_doctors(self):
        cutoff = self.now + timedelta(hours=1)
        async with self.factory() as db:
            first = await self.add_doctor(db, "A")
            second = await self.add_doctor(db, "B")
            third = await self.add_doctor(db, "C")
            first_schedule = await self.add_schedule(db, first)
            second_schedule = await self.add_schedule(db, second)
            await self.add_schedule(db, third)
            await self.add_slot(db, first, first_schedule, self.now + timedelta(minutes=45))
            await self.add_slot(db, first, first_schedule, cutoff)
            await self.add_slot(db, second, second_schedule, cutoff, SlotStatus.booked)
            # Các liên kết sai không được làm tăng số chỗ trống của A hoặc B.
            await self.add_slot(db, second, first_schedule, cutoff + timedelta(minutes=30))
            await self.add_slot(db, first, first_schedule, cutoff + timedelta(days=1))
            await db.commit()
            rows = await SlotRepository(db).list_doctors_for_day(self.day, not_before=cutoff)
            self.assertEqual([row["full_name"] for row in rows], ["A", "B", "C"])
            self.assertEqual([row["available_slot_count"] for row in rows], [1, 0, 0])

    async def test_all_queries_exclude_ineligible_doctors_and_inactive_schedules(self):
        cases = [
            ("locked", {"is_active": False}, ApprovalStatus.approved, True),
            ("pending", {}, ApprovalStatus.pending, True),
            ("rejected", {}, ApprovalStatus.rejected, True),
            ("local", {"identity_source": "local"}, ApprovalStatus.approved, True),
            ("unlinked", {"external_user_id": None}, ApprovalStatus.approved, True),
            ("blank_link", {"external_user_id": "   "}, ApprovalStatus.approved, True),
            ("wrong_role", {"role": UserRole.patient}, ApprovalStatus.approved, True),
            ("inactive_schedule", {}, ApprovalStatus.approved, False),
        ]
        async with self.factory() as db:
            eligible = await self.add_doctor(db, "eligible")
            eligible_schedule = await self.add_schedule(db, eligible)
            await self.add_slot(db, eligible, eligible_schedule, self.now)
            excluded_ids = []
            for name, changes, approval, active in cases:
                doctor = await self.add_doctor(db, name, user_changes=changes, approval=approval)
                schedule = await self.add_schedule(db, doctor, active=active)
                await self.add_slot(db, doctor, schedule, self.now)
                excluded_ids.append(doctor.doctor_id)
            await db.commit()
            repo = SlotRepository(db)
            self.assertEqual([row["doctor_id"] for row in await repo.list_doctors_for_day(self.day)],
                             [str(eligible.doctor_id)])
            self.assertEqual(await repo.get_available_times(self.day), [self.expected(self.now, 1)])
            self.assertEqual(await repo.get_available_times_range(self.day, self.day), [self.expected(self.now, 1)])
            for doctor_id in excluded_ids:
                with self.subTest(doctor_id=doctor_id):
                    self.assertEqual(await repo.get_available_times(self.day, doctor_id=doctor_id), [])
                    self.assertEqual(await repo.get_available_times_range(self.day, self.day, doctor_id=doctor_id), [])
                    self.assertEqual(await repo.list_booking_slots_for_day(doctor_id, self.day), [])

    async def test_booking_slots_include_all_states_without_other_doctors_days_or_schedules(self):
        async with self.factory() as db:
            doctor = await self.add_doctor(db, "A")
            other = await self.add_doctor(db, "B")
            schedule = await self.add_schedule(db, doctor)
            next_day = self.day + timedelta(days=1)
            next_schedule = await self.add_schedule(db, doctor, day=next_day)
            other_schedule = await self.add_schedule(db, other)
            expected = []
            for index, state in enumerate(SlotStatus):
                expected.append(await self.add_slot(db, doctor, schedule, self.now + timedelta(minutes=30 * index), state))
            await self.add_slot(db, other, other_schedule, self.now)
            await self.add_slot(db, doctor, next_schedule, self.now + timedelta(days=1))
            # Cùng bác sĩ/ngày nhưng liên kết lịch trực ngày khác phải bị bỏ qua.
            await self.add_slot(db, doctor, next_schedule, self.now + timedelta(hours=3))
            # Cùng lịch trực/ngày nhưng doctor_id không khớp cũng bị bỏ qua.
            await self.add_slot(db, other, schedule, self.now + timedelta(hours=3))
            await db.commit()
            repo = SlotRepository(db)
            rows = await repo.list_booking_slots_for_day(doctor.doctor_id, self.day)
            self.assertEqual([row.id for row in rows], [row.id for row in expected])
            self.assertEqual({row.status for row in rows}, {state.value for state in SlotStatus})
            self.assertTrue(all(row.doctor_id == doctor.doctor_id for row in rows))
            self.assertEqual(await repo.list_booking_slots_for_day(uuid4(), self.day), [])

    async def test_slot_day_must_match_its_active_schedule_for_all_counts(self):
        next_day = self.day + timedelta(days=1)
        async with self.factory() as db:
            doctor = await self.add_doctor(db, "A")
            schedule = await self.add_schedule(db, doctor)
            await self.add_slot(db, doctor, schedule, self.now + timedelta(days=1))
            await db.commit()
            repo = SlotRepository(db)
            self.assertEqual(await repo.get_available_times(next_day), [])
            self.assertEqual(await repo.get_available_times_range(self.day, next_day), [])
            self.assertEqual((await repo.list_doctors_for_day(self.day))[0]["available_slot_count"], 0)
            self.assertEqual(await repo.list_doctors_for_day(next_day), [])
            self.assertEqual(await repo.list_booking_slots_for_day(doctor.doctor_id, next_day), [])

    async def test_doctor_calendar_distinguishes_full_workdays_from_days_off(self):
        cutoff = self.now + timedelta(minutes=5)
        full_day = self.day + timedelta(days=1)
        day_off = self.day + timedelta(days=2)
        async with self.factory() as db:
            doctor = await self.add_doctor(db, "A")
            other = await self.add_doctor(db, "B")
            first = await self.add_schedule(db, doctor)
            full = await self.add_schedule(db, doctor, day=full_day)
            await self.add_schedule(db, doctor, day=day_off, active=False)
            await self.add_slot(db, doctor, first, cutoff)
            await self.add_slot(db, doctor, full, cutoff + timedelta(days=1), SlotStatus.booked)
            other_day = await self.add_schedule(db, other, day=full_day)
            await self.add_slot(db, other, other_day, cutoff + timedelta(days=1))
            repo = SlotRepository(db)
            self.assertEqual(await repo.list_booking_doctor_dates(
                doctor.doctor_id, self.day, day_off, not_before=cutoff,
            ), [
                {"date": self.day, "has_available_slot": True},
                {"date": full_day, "has_available_slot": False},
            ])
            self.assertEqual(await repo.list_booking_doctor_dates(
                doctor.doctor_id, self.day, self.day, not_before=cutoff + timedelta(seconds=1),
            ), [{"date": self.day, "has_available_slot": False}])

    async def test_doctor_directory_includes_full_doctors_and_excludes_locked_or_past_only(self):
        async with self.factory() as db:
            full = await self.add_doctor(db, "Full")
            locked = await self.add_doctor(db, "Locked", user_changes={"is_active": False})
            past = await self.add_doctor(db, "Past")
            schedule = await self.add_schedule(db, full)
            await self.add_slot(db, full, schedule, self.now, SlotStatus.booked)
            await self.add_schedule(db, locked)
            await self.add_schedule(db, past, day=self.day - timedelta(days=1))
            repo = SlotRepository(db)
            self.assertEqual(await repo.list_booking_doctor_directory(self.day), [{
                "doctor_id": full.doctor_id, "full_name": "Full", "specialty": "Nha khoa",
            }])
            self.assertEqual(await repo.list_booking_doctor_dates(
                locked.doctor_id, self.day, self.day, not_before=self.now,
            ), [])


if __name__ == "__main__":
    unittest.main()
