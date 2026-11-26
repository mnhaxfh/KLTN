import unittest
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.api.schedule import get_schedule_service, router
from app.core.dependencies import get_current_user
from app.models.user import UserRole


class ScheduleAccessTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api/v1")
        self.doctor_id = uuid4()
        self.service = SimpleNamespace(
            db=SimpleNamespace(scalar=AsyncMock(return_value=self.doctor_id)),
            bulk_set_month=AsyncMock(return_value={"added": [2], "removed": [], "failed": []}),
            list_workdays=AsyncMock(return_value=[{"work_date": "2030-11-02"}]),
        )
        self.app.dependency_overrides[get_schedule_service] = lambda: self.service
        self.client = AsyncClient(transport=ASGITransport(app=self.app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    def actor(self, role, source="dentai"):
        user = SimpleNamespace(id=uuid4(), role=role, identity_source=source)
        self.app.dependency_overrides[get_current_user] = lambda: user
        return user

    async def save(self, **overrides):
        payload = {"doctor_id": str(self.doctor_id), "year": 2030, "month": 11, "work_days": [2]}
        payload.update(overrides)
        return await self.client.put("/api/v1/schedule/workdays/bulk-month", json=payload)

    async def test_dentai_admin_and_receptionist_read_and_write_the_same_doctor(self):
        for role in (UserRole.admin, UserRole.receptionist):
            with self.subTest(role=role):
                self.actor(role)
                saved = await self.save()
                self.assertEqual(saved.status_code, 200, saved.text)
                self.service.bulk_set_month.assert_awaited_with(self.doctor_id, 2030, 11, [2])
                loaded = await self.client.get("/api/v1/schedule/workdays", params={
                    "doctor_id": str(self.doctor_id), "from_date": "2030-11-01", "to_date": "2030-11-30",
                })
                self.assertEqual(loaded.status_code, 200, loaded.text)
                self.service.list_workdays.assert_awaited_with(self.doctor_id, date(2030, 11, 1), date(2030, 11, 30))

    async def test_patient_local_admin_and_super_admin_cannot_manage_schedules(self):
        for role, source in ((UserRole.patient, "dentai"), (UserRole.admin, "local"), (UserRole.super_admin, "local")):
            self.actor(role, source)
            self.assertEqual((await self.save()).status_code, 403)
            self.assertEqual((await self.client.get("/api/v1/schedule/workdays", params={
                "doctor_id": str(self.doctor_id), "from_date": "2030-11-01", "to_date": "2030-11-30",
            })).status_code, 403)
        self.service.bulk_set_month.assert_not_awaited()

    async def test_doctor_can_only_manage_own_schedule(self):
        user = self.actor(UserRole.doctor)
        self.service.db.scalar.return_value = user.id
        self.assertEqual((await self.save()).status_code, 200)
        self.service.bulk_set_month.assert_awaited_with(user.id, 2030, 11, [2])
        self.service.db.scalar.assert_awaited_once()

    async def test_ineligible_doctor_cannot_manage_own_schedule(self):
        self.actor(UserRole.doctor)
        self.service.db.scalar.return_value = None
        self.assertEqual((await self.save()).status_code, 404)
        self.service.bulk_set_month.assert_not_awaited()

    async def test_manager_must_select_an_eligible_doctor(self):
        self.actor(UserRole.admin)
        self.assertEqual((await self.save(doctor_id=None)).status_code, 400)
        self.service.db.scalar.return_value = None
        self.assertEqual((await self.save()).status_code, 404)
        self.service.bulk_set_month.assert_not_awaited()

    async def test_invalid_id_or_month_is_validation_error(self):
        self.actor(UserRole.admin)
        for payload in ({"doctor_id": "invalid"}, {"month": 13}, {"year": 0}):
            self.assertEqual((await self.save(**payload)).status_code, 422)
        self.service.bulk_set_month.assert_not_awaited()
