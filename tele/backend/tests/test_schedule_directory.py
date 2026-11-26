"""SCHEDULE-01: danh sách phân công và trạng thái tài khoản trên PostgreSQL riêng."""
import asyncio
import os
import unittest
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.models
from app.api.admin import router as admin_router
from app.api.schedule import router as schedule_router
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.db.database import Base
from app.db.session import get_db
from app.models.doctor import ApprovalStatus, Doctor
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.user import User, UserRole
from app.repositories.doctor_schedule_repository import DoctorScheduleRepository
from app.repositories.slot_repository import SlotRepository
from app.services.schedule_service import ScheduleService


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class ScheduleDirectoryTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        policy = patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False)
        policy.start()
        self.addCleanup(policy.stop)
        self.schema = "schedule_directory_" + uuid4().hex
        self.engine = create_async_engine(os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema, "statement_timeout": "5000"}})
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        self.addAsyncCleanup(self.drop_schema)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        self.ids = {}
        cases = [
            ("valid", True, UserRole.doctor, "dentai", "valid", ApprovalStatus.approved),
            ("locked", False, UserRole.doctor, "dentai", "locked", ApprovalStatus.approved),
            ("pending", True, UserRole.doctor, "dentai", "pending", ApprovalStatus.pending),
            ("rejected", True, UserRole.doctor, "dentai", "rejected", ApprovalStatus.rejected),
            ("changed_role", True, UserRole.patient, "dentai", "changed", ApprovalStatus.approved),
            ("local", True, UserRole.doctor, "local", None, ApprovalStatus.approved),
            ("missing", True, UserRole.doctor, "dentai", None, ApprovalStatus.approved),
            ("empty", True, UserRole.doctor, "dentai", "", ApprovalStatus.approved),
            ("blank", True, UserRole.doctor, "dentai", "   ", ApprovalStatus.approved),
        ]
        async with self.factory() as db:
            for name, active, role, source, external, approval in cases:
                ident = self.ids[name] = uuid4()
                db.add(User(id=ident, email=name + "@example.test", hashed_password="test-only",
                    role=role, is_active=active, identity_source=source, external_user_id=external))
                await db.flush()
                db.add(Doctor(doctor_id=ident, full_name=name, approval_status=approval))
            await db.commit()
        self.app = FastAPI()
        self.app.include_router(admin_router, prefix="/api/v1")
        self.app.include_router(schedule_router, prefix="/api/v1")
        async def session():
            async with self.factory() as db:
                yield db
        self.app.dependency_overrides[get_db] = session
        self.actor = SimpleNamespace(id=uuid4(), role=UserRole.admin, identity_source="dentai")
        self.app.dependency_overrides[get_current_user] = lambda: self.actor
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)
        directory = patch("app.services.doctor_directory.DentAIClient.get_doctor_emails", AsyncMock(return_value={}))
        directory.start()
        self.addCleanup(directory.stop)

    async def drop_schema(self):
        try:
            async with self.engine.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{self.schema}" CASCADE'))
        finally:
            await self.engine.dispose()

    async def directory(self, **params):
        response = await self.client.get("/api/v1/admin/doctors", params=params)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        return {row["doctor_id"] for row in response.json()}

    async def test_scheduling_filters_all_ineligible_profiles_without_changing_legacy_directory(self):
        eligible = await self.directory(for_scheduling="true", approval_status="approved")
        self.assertEqual(eligible, {str(self.ids["valid"])})
        self.assertEqual(await self.directory(for_scheduling="true", approval_status="pending"), set())
        self.assertEqual(await self.directory(approval_status="pending"), {str(self.ids["pending"])})
        legacy = await self.directory(approval_status="approved")
        self.assertIn(str(self.ids["locked"]), legacy)
        self.assertIn(str(self.ids["changed_role"]), legacy)

    async def test_local_opt_in_still_requires_active_approved_doctor(self):
        for environment in ("test", "development"):
            with patch.multiple(settings, APP_ENV=environment, TELE_LOCAL_AUTH_ENABLED=True):
                result = await self.directory(for_scheduling="true")
                expected = {str(self.ids[name]) for name in ("valid", "local", "missing", "empty", "blank")}
                self.assertEqual(result, expected)
        with patch.object(settings, "TELE_LOCAL_AUTH_ENABLED", True):
            self.assertEqual(await self.directory(for_scheduling="true"), {str(self.ids["valid"])})

    async def test_roles_and_anonymous_cannot_read_private_scheduling_directory(self):
        for role in (UserRole.admin, UserRole.receptionist):
            self.actor.role = role
            self.assertEqual(await self.directory(for_scheduling="true"), {str(self.ids["valid"])})
        for role in (UserRole.doctor, UserRole.patient):
            self.actor.role = role
            result = await self.client.get("/api/v1/admin/doctors?for_scheduling=true")
            self.assertEqual(result.status_code, 403)
        for role in (UserRole.admin, UserRole.super_admin):
            self.actor.role = role
            self.actor.identity_source = "local"
            result = await self.client.get("/api/v1/admin/doctors?for_scheduling=true")
            self.assertEqual(result.status_code, 403)
        self.app.dependency_overrides.pop(get_current_user)
        self.assertEqual((await self.client.get("/api/v1/admin/doctors?for_scheduling=true")).status_code, 401)

    async def test_lock_between_directory_and_schedule_is_rejected_then_unlock_restores_same_profile(self):
        self.assertEqual(await self.directory(for_scheduling="true"), {str(self.ids["valid"])})

        params = {"doctor_id": str(self.ids["valid"]), "from_date": "2035-11-01", "to_date": "2035-11-30"}
        response = await self.client.get("/api/v1/schedule/workdays", params=params)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), [])
        async with self.factory() as db:
            await db.execute(update(User).where(User.id == self.ids["valid"]).values(is_active=False))
            await db.commit()
        self.assertEqual((await self.client.get("/api/v1/schedule/workdays", params=params)).status_code, 404)
        result = await self.client.put("/api/v1/schedule/workdays/bulk-month", json={
            "doctor_id": str(self.ids["valid"]), "year": 2035, "month": 11, "work_days": [2]})
        self.assertEqual(result.status_code, 404, result.text)
        self.assertEqual(await self.directory(for_scheduling="true"), set())
        async with self.factory() as db:
            await db.execute(update(User).where(User.id == self.ids["valid"]).values(is_active=True))
            await db.commit()
        self.assertEqual(await self.directory(for_scheduling="true"), {str(self.ids["valid"])})

    async def test_role_changed_after_directory_is_not_assignable(self):
        self.assertEqual(await self.directory(for_scheduling="true"), {str(self.ids["valid"])})
        async with self.factory() as db:
            await db.execute(update(User).where(User.id == self.ids["valid"]).values(role=UserRole.patient))
            await db.commit()
        response = await self.client.put("/api/v1/schedule/workdays/bulk-month", json={
            "doctor_id": str(self.ids["valid"]), "year": 2035, "month": 11, "work_days": [2]})
        self.assertEqual(response.status_code, 404, response.text)
        self.assertEqual(await self.directory(for_scheduling="true"), set())

    def service(self, db):
        return ScheduleService(DoctorScheduleRepository(db), SlotRepository(db), db)

    async def test_lock_between_days_preserves_partial_result(self):
        async with self.factory() as db:
            service = self.service(db)
            original = service.register_workday
            async def register(ident, day):
                result = await original(ident, day)
                async with self.factory() as control:
                    await control.execute(update(User).where(User.id == ident).values(is_active=False))
                    await control.commit()
                return result
            with patch.object(service, "register_workday", side_effect=register):
                result = await service.bulk_set_month(self.ids["valid"], 2035, 11, [2, 3])
            self.assertEqual(result["added"], [2])
            self.assertEqual([row["day"] for row in result["failed"]], [3])
        async with self.factory() as db:
            days = (await db.scalars(select(DoctorSchedule.work_date))).all()
            self.assertEqual(days, [date(2035, 11, 2)])

    async def test_write_waits_for_account_lock_and_rechecks_committed_state(self):
        async with self.factory() as blocker:
            await blocker.scalar(select(User.id).where(User.id == self.ids["valid"]).with_for_update())
            await blocker.execute(update(User).where(User.id == self.ids["valid"]).values(is_active=False))
            async def register():
                async with self.factory() as db:
                    return await self.service(db).register_workday(self.ids["valid"], date(2035, 11, 2))
            pending = asyncio.create_task(register())
            try:
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(pending), timeout=0.3)
                await blocker.commit()
                with self.assertRaises(HTTPException) as error:
                    await asyncio.wait_for(pending, timeout=3)
                self.assertEqual(error.exception.status_code, 403)
            finally:
                await blocker.rollback()
                if not pending.done():
                    pending.cancel()
                await asyncio.gather(pending, return_exceptions=True)
        async with self.factory() as db:
            self.assertEqual((await db.scalars(select(DoctorSchedule))).all(), [])

    async def test_booked_day_failure_does_not_break_next_day_after_rollback(self):
        async with self.factory() as db:
            repo = DoctorScheduleRepository(db)
            booked = await repo.create_schedule_with_slots(self.ids["valid"], date(2035, 11, 2))
            booked_id = booked.id
            await repo.create_schedule_with_slots(self.ids["valid"], date(2035, 11, 3))
            slot_id = await db.scalar(select(DoctorTimeSlot.id).where(DoctorTimeSlot.schedule_id == booked_id).limit(1))
            await db.execute(update(DoctorTimeSlot).where(DoctorTimeSlot.id == slot_id).values(status="BOOKED"))
            await db.commit()
            result = await self.service(db).bulk_set_month(self.ids["valid"], 2035, 11, [])
            self.assertEqual(result["removed"], [3])
            self.assertEqual([row["day"] for row in result["failed"]], [2])
        async with self.factory() as db:
            self.assertEqual((await db.scalars(select(DoctorSchedule.work_date))).all(), [date(2035, 11, 2)])
            self.assertEqual(await db.scalar(select(DoctorTimeSlot.status).where(DoctorTimeSlot.id == slot_id)), "BOOKED")
