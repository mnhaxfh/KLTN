"""Hợp đồng đặt lịch mới: chọn ngày/bác sĩ/giờ, chưa tạo lịch hẹn."""

import unittest
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from fastapi.encoders import jsonable_encoder
from httpx import ASGITransport, AsyncClient

from app.api.schedule import get_schedule_service, router
from app.core.booking_policy import booking_window
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.doctor_time_slot import SlotStatus
from app.models.user import UserRole
from app.services.schedule_service import ScheduleService


class BookingAvailabilityTests(unittest.IsolatedAsyncioTestCase):
    def test_real_booking_window_is_five_minutes(self):
        now, earliest = booking_window()
        self.assertEqual(earliest - now, timedelta(minutes=5))

    async def asyncSetUp(self):
        self.day = date(2030, 11, 2)
        # 09:00 Việt Nam; giờ đặt sớm nhất là 09:05 cùng ngày.
        self.now = datetime(2030, 11, 2, 2, tzinfo=timezone.utc)
        self.earliest = self.now + timedelta(minutes=5)
        self.doctor_id = uuid4()
        self.db = AsyncMock()
        self.repo = SimpleNamespace(
            get_available_times_range=AsyncMock(return_value=[]),
            list_doctors_for_day=AsyncMock(return_value=[]),
            list_booking_slots_for_day=AsyncMock(return_value=[]),
            list_booking_doctor_directory=AsyncMock(return_value=[]),
            list_booking_doctor_dates=AsyncMock(return_value=[]),
            get_available_times=AsyncMock(return_value=[]),
        )
        self.service = ScheduleService(AsyncMock(), self.repo, self.db)
        self.clock = patch(
            "app.services.schedule_service.booking_window",
            return_value=(self.now, self.earliest),
        )
        self.clock_mock = self.clock.start()
        self.addCleanup(self.clock.stop)

        self.app = FastAPI()
        self.app.include_router(router, prefix="/api/v1")
        self.app.dependency_overrides[get_schedule_service] = lambda: self.service
        self.app.dependency_overrides[get_db] = lambda: self.db
        self.actor(UserRole.patient)
        self.client = AsyncClient(transport=ASGITransport(app=self.app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    def actor(self, role):
        user = SimpleNamespace(id=uuid4(), role=role, identity_source="dentai")
        self.app.dependency_overrides[get_current_user] = lambda: user

    def slot(self, start, state=SlotStatus.available):
        return SimpleNamespace(
            id=uuid4(), doctor_id=self.doctor_id, schedule_id=uuid4(),
            start_time=start, end_time=start + timedelta(minutes=30), status=state,
            reserved_by_patient_id=uuid4(), reserved_until=start,
            appointment_id=uuid4(), patient_email="private@example.test",
        )

    async def request(self, path, **params):
        return await self.client.get("/api/v1/schedule/" + path, params=params)

    async def test_calendar_keeps_empty_days_and_filters_at_the_booking_cutoff(self):
        self.repo.get_available_times_range.return_value = [
            {"start_time": "2030-11-02T10:00:00+07:00", "open_count": 1},
            {"start_time": "2030-11-03T08:00:00+07:00", "open_count": 0},
            {"start_time": "2030-11-04T08:00:00+07:00", "open_count": 2},
        ]
        response = await self.request("booking/dates", from_date="2030-11-02", to_date="2030-11-04")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), [
            {"date": "2030-11-02", "has_available_slot": True},
            {"date": "2030-11-03", "has_available_slot": False},
            {"date": "2030-11-04", "has_available_slot": True},
        ])
        self.repo.get_available_times_range.assert_awaited_once_with(
            self.day, date(2030, 11, 4), not_before=self.earliest,
        )
        self.clock_mock.assert_called_once_with()

    async def test_doctors_include_full_day_and_more_than_two_doctors_without_contact_details(self):
        doctor_ids = [uuid4() for _ in range(3)]
        self.repo.list_doctors_for_day.return_value = [
            {"doctor_id": uid, "full_name": f"Bác sĩ {index}", "specialty": None,
             "available_slot_count": count, "email": "private@example.test",
             "phone": "0123456789", "external_user_id": "private"}
            for index, (uid, count) in enumerate(zip(doctor_ids, (0, 1, 3)), start=1)
        ]
        response = await self.request("booking/doctors", target_date=self.day.isoformat())
        self.assertEqual(response.status_code, 200, response.text)
        rows = response.json()
        self.assertEqual([row["doctor_id"] for row in rows], list(map(str, doctor_ids)))
        self.assertEqual([row["can_book"] for row in rows], [False, True, True])
        self.assertEqual([row["available_slot_count"] for row in rows], [0, 1, 3])
        public_fields = {"doctor_id", "full_name", "specialty", "available_slot_count", "can_book"}
        self.assertTrue(all(set(row) == public_fields for row in rows))
        self.repo.list_doctors_for_day.assert_awaited_once_with(self.day, not_before=self.earliest)
        self.clock_mock.assert_called_once_with()

    async def test_doctor_directory_uses_vietnam_today_and_only_returns_profiles(self):
        now = datetime(2030, 11, 2, 18, tzinfo=timezone.utc)
        self.clock_mock.return_value = now, now + timedelta(minutes=5)
        self.repo.list_booking_doctor_directory.return_value = [{
            "doctor_id": self.doctor_id, "full_name": "Bác sĩ A", "specialty": "Nha khoa",
            "email": "private@example.test",
        }]
        response = await self.request("booking/doctor-directory")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), [{
            "doctor_id": str(self.doctor_id), "full_name": "Bác sĩ A", "specialty": "Nha khoa",
        }])
        self.repo.list_booking_doctor_directory.assert_awaited_once_with(date(2030, 11, 3))

    async def test_doctor_calendar_returns_workdays_including_full_days(self):
        self.repo.list_booking_doctor_dates.return_value = [
            {"date": self.day, "has_available_slot": False},
            {"date": date(2030, 11, 4), "has_available_slot": True},
        ]
        params = {"doctor_id": str(self.doctor_id), "from_date": "2030-11-02", "to_date": "2030-11-04"}
        response = await self.request("booking/doctor-dates", **params)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), [
            {"date": "2030-11-02", "has_available_slot": False},
            {"date": "2030-11-04", "has_available_slot": True},
        ])
        self.repo.list_booking_doctor_dates.assert_awaited_once_with(
            self.doctor_id, self.day, date(2030, 11, 4), not_before=self.earliest,
        )
        reversed_dates = await self.request("booking/doctor-dates", **(params | {"to_date": "2030-11-01"}))
        invalid_doctor = await self.request("booking/doctor-dates", **(params | {"doctor_id": "invalid"}))
        self.assertEqual(reversed_dates.status_code, 400)
        self.assertEqual(invalid_doctor.status_code, 422)
        self.repo.list_booking_doctor_dates.assert_awaited_once()

    async def test_slot_states_and_exactly_five_minute_boundary(self):
        self.repo.list_booking_slots_for_day.return_value = [
            self.slot(datetime(2030, 11, 2, 8, 30)),
            self.slot(datetime(2030, 11, 2, 9, 4, 59)),
            self.slot(datetime(2030, 11, 2, 9, 5)),
            self.slot(datetime(2030, 11, 2, 10, 30), SlotStatus.booked),
            self.slot(datetime(2030, 11, 2, 11), SlotStatus.reserved),
            self.slot(datetime(2030, 11, 2, 11, 30), SlotStatus.blocked),
        ]
        response = await self.request("booking/slots", target_date=self.day.isoformat(), doctor_id=str(self.doctor_id))
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertEqual(set(payload), {"doctor_id", "target_date", "server_time", "earliest_booking_at", "slots"})
        self.assertEqual(payload["doctor_id"], str(self.doctor_id))
        self.assertEqual(payload["target_date"], self.day.isoformat())
        self.assertEqual(payload["server_time"], "2030-11-02T09:00:00+07:00")
        self.assertEqual(payload["earliest_booking_at"], "2030-11-02T09:05:00+07:00")
        rows = payload["slots"]
        self.assertEqual([row["can_book"] for row in rows], [False, False, True, False, False, False])
        self.assertEqual([row["unavailable_reason"] for row in rows],
                         ["past", "too_soon", None, "booked", "reserved", "blocked"])
        self.assertEqual([row["status"] for row in rows],
                         ["AVAILABLE", "AVAILABLE", "AVAILABLE", "BOOKED", "RESERVED", "BLOCKED"])
        self.assertTrue(all(row["start_time"].endswith("+07:00") for row in rows))
        self.assertTrue(all(row["end_time"].endswith("+07:00") for row in rows))
        self.assertTrue(all(set(row) == {"start_time", "end_time", "status", "can_book", "unavailable_reason"}
                            for row in rows))
        self.repo.list_booking_slots_for_day.assert_awaited_once_with(self.doctor_id, self.day)
        self.clock_mock.assert_called_once_with()

    async def test_busy_slots_are_disabled_even_when_their_time_is_already_past(self):
        self.repo.list_booking_slots_for_day.return_value = [
            self.slot(datetime(2030, 11, 2, 8), state)
            for state in (SlotStatus.booked, SlotStatus.reserved, SlotStatus.blocked)
        ]
        payload = jsonable_encoder(await self.service.get_doctor_booking_slots(self.doctor_id, self.day))
        self.assertEqual([row["unavailable_reason"] for row in payload["slots"]], ["booked", "reserved", "blocked"])
        self.assertFalse(any(row["can_book"] for row in payload["slots"]))

    async def test_server_cutoff_crosses_vietnam_midnight_instead_of_using_host_date(self):
        now = datetime(2030, 11, 2, 16, 58, tzinfo=timezone.utc)  # 23:58 Việt Nam
        earliest = now + timedelta(minutes=5)
        self.clock_mock.return_value = (now, earliest)
        next_day = self.day + timedelta(days=1)
        self.repo.list_booking_slots_for_day.return_value = [
            self.slot(datetime(2030, 11, 3, 0, 2, 59)),
            self.slot(datetime(2030, 11, 3, 0, 3)),
        ]
        response = await self.request("booking/slots", target_date=next_day.isoformat(), doctor_id=str(self.doctor_id))
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertEqual(payload["server_time"], "2030-11-02T23:58:00+07:00")
        self.assertEqual(payload["earliest_booking_at"], "2030-11-03T00:03:00+07:00")
        self.assertEqual([row["can_book"] for row in payload["slots"]], [False, True])
        self.clock_mock.assert_called_once_with()

    async def test_no_working_schedule_returns_generic_not_found(self):
        response = await self.request("booking/slots", target_date=self.day.isoformat(), doctor_id=str(self.doctor_id))
        self.assertEqual(response.status_code, 404, response.text)
        self.assertNotIn(str(self.doctor_id), response.text)
        self.db.commit.assert_not_awaited()

    async def test_full_working_day_is_returned_as_disabled_slots_not_not_found(self):
        self.repo.list_booking_slots_for_day.return_value = [
            self.slot(datetime(2030, 11, 2, 10), SlotStatus.booked),
            self.slot(datetime(2030, 11, 2, 10, 30), SlotStatus.blocked),
        ]
        response = await self.request("booking/slots", target_date=self.day.isoformat(), doctor_id=str(self.doctor_id))
        self.assertEqual(response.status_code, 200, response.text)
        self.assertFalse(any(row["can_book"] for row in response.json()["slots"]))

    async def test_calendar_rejects_invalid_or_excessive_range_before_repository_access(self):
        invalid_ranges = [
            (self.day + timedelta(days=1), self.day),
            (self.day, self.day + timedelta(days=93)),  # 94 ngày tính cả hai đầu
            (date.max, date.max),
        ]
        for first, last in invalid_ranges:
            with self.subTest(first=first, last=last), self.assertRaises(HTTPException) as raised:
                await self.service.get_booking_dates(first, last)
            self.assertEqual(raised.exception.status_code, 400)
        self.repo.get_available_times_range.assert_not_awaited()
        self.db.execute.assert_not_awaited()

    async def test_calendar_accepts_ninety_three_days_including_both_endpoints(self):
        last = self.day + timedelta(days=92)
        rows = jsonable_encoder(await self.service.get_booking_dates(self.day, last))
        self.assertEqual(len(rows), 93)
        self.assertEqual(rows[0], {"date": self.day.isoformat(), "has_available_slot": False})
        self.assertEqual(rows[-1], {"date": last.isoformat(), "has_available_slot": False})

    async def test_maximum_date_is_rejected_by_both_day_endpoints_before_repository_access(self):
        for method, args in (
            (self.service.get_booking_doctors, (date.max,)),
            (self.service.get_doctor_booking_slots, (self.doctor_id, date.max)),
        ):
            with self.subTest(method=method.__name__), self.assertRaises(HTTPException) as raised:
                await method(*args)
            self.assertEqual(raised.exception.status_code, 400)
        self.repo.list_doctors_for_day.assert_not_awaited()
        self.repo.list_booking_slots_for_day.assert_not_awaited()

    async def test_only_patient_and_receptionist_can_read_booking_apis(self):
        endpoints = [
            ("booking/doctor-directory", {}),
            ("booking/doctor-dates", {"doctor_id": str(self.doctor_id), "from_date": "2030-11-02", "to_date": "2030-11-02"}),
            ("booking/dates", {"from_date": "2030-11-02", "to_date": "2030-11-02"}),
            ("booking/doctors", {"target_date": "2030-11-02"}),
            ("booking/slots", {"target_date": "2030-11-02", "doctor_id": str(self.doctor_id)}),
        ]
        self.repo.list_booking_slots_for_day.return_value = [self.slot(datetime(2030, 11, 2, 10))]
        for role in (UserRole.patient, UserRole.receptionist):
            self.actor(role)
            for path, params in endpoints:
                with self.subTest(role=role, path=path):
                    response = await self.request(path, **params)
                    self.assertEqual(response.status_code, 200, response.text)
        for role in (UserRole.doctor, UserRole.admin, UserRole.super_admin):
            self.actor(role)
            for path, params in endpoints:
                with self.subTest(role=role, path=path):
                    response = await self.request(path, **params)
                    self.assertEqual(response.status_code, 403, response.text)

    async def test_booking_apis_require_authentication(self):
        del self.app.dependency_overrides[get_current_user]
        for path, params in (
            ("booking/doctor-directory", {}),
            ("booking/doctor-dates", {"doctor_id": str(self.doctor_id), "from_date": "2030-11-02", "to_date": "2030-11-02"}),
            ("booking/dates", {"from_date": "2030-11-02", "to_date": "2030-11-02"}),
            ("booking/doctors", {"target_date": "2030-11-02"}),
            ("booking/slots", {"target_date": "2030-11-02", "doctor_id": str(self.doctor_id)}),
        ):
            with self.subTest(path=path):
                response = await self.request(path, **params)
                self.assertEqual(response.status_code, 401, response.text)
        self.repo.list_booking_slots_for_day.assert_not_awaited()
        self.repo.list_doctors_for_day.assert_not_awaited()
        self.repo.get_available_times_range.assert_not_awaited()
        self.repo.list_booking_doctor_directory.assert_not_awaited()
        self.repo.list_booking_doctor_dates.assert_not_awaited()

    async def test_invalid_date_or_doctor_id_is_validation_error(self):
        for path, params in (
            ("booking/dates", {"from_date": "invalid", "to_date": "2030-11-02"}),
            ("booking/doctors", {"target_date": "2030-02-30"}),
            ("booking/slots", {"target_date": "2030-11-02", "doctor_id": "not-a-uuid"}),
            ("booking/slots", {"target_date": "invalid", "doctor_id": str(self.doctor_id)}),
        ):
            with self.subTest(path=path, params=params):
                response = await self.request(path, **params)
                self.assertEqual(response.status_code, 422, response.text)
        self.repo.list_booking_slots_for_day.assert_not_awaited()
        self.repo.list_doctors_for_day.assert_not_awaited()
        self.repo.get_available_times_range.assert_not_awaited()

    async def test_legacy_receptionist_endpoints_keep_their_existing_semantics(self):
        self.actor(UserRole.receptionist)
        # Lễ tân vẫn có thể xem giờ còn 45 phút để xử lý lịch cũ; API đặt mới
        # phải có chính sách riêng, không âm thầm đổi API này thành mốc 60 phút.
        earlier_slot = {"start_time": "2030-11-02T09:45:00+07:00", "open_count": 1}
        self.repo.get_available_times.return_value = [earlier_slot]
        self.repo.get_available_times_range.return_value = [earlier_slot]
        for path, params in (
            ("available-times", {"target_date": self.day.isoformat()}),
            ("available-dates", {"from_date": self.day.isoformat(), "to_date": self.day.isoformat()}),
            ("available-doctors", {"target_date": self.day.isoformat()}),
        ):
            response = await self.request(path, **params)
            self.assertEqual(response.status_code, 200, response.text)
            if path == "available-times":
                self.assertEqual(response.json(), [earlier_slot])
            if path == "available-dates":
                self.assertEqual(response.json(), [{"date": self.day.isoformat(), "has_available_slot": True}])
        self.repo.get_available_times.assert_awaited_once_with(self.day)
        self.repo.get_available_times_range.assert_awaited_once_with(self.day, self.day)
        self.repo.list_doctors_for_day.assert_awaited_once_with(self.day)
        self.clock_mock.assert_not_called()

    async def test_availability_reads_never_write_or_commit_appointments(self):
        self.repo.list_booking_slots_for_day.return_value = [self.slot(datetime(2030, 11, 2, 10))]
        await self.service.get_booking_dates(self.day, self.day)
        await self.service.get_booking_doctors(self.day)
        await self.service.get_doctor_booking_slots(self.doctor_id, self.day)
        self.db.execute.assert_not_awaited()
        self.db.flush.assert_not_awaited()
        self.db.commit.assert_not_awaited()
        self.db.add.assert_not_called()


if __name__ == "__main__":
    unittest.main()
