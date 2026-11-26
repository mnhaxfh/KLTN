"""SEC-01: auth cục bộ, token cũ và điều kiện bác sĩ trên PostgreSQL riêng."""
import asyncio
import os
import unittest
from datetime import date, datetime, timedelta
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.models
from app.api.auth import router as auth_router
from app.api.schedule import router as schedule_router
from app.core.access_policy import local_auth_allowed
from app.core.config import settings
from app.core.security import create_access_token
from app.db.database import Base
from app.db.session import get_db
from app.models.doctor import ApprovalStatus, Doctor
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot, SlotStatus
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.repositories.doctor_schedule_repository import DoctorScheduleRepository
from app.repositories.slot_repository import SlotRepository
from app.services.dentai_client import AccountStateResponse, DentAIClient
from app.services.schedule_service import ScheduleService


class LocalAuthPolicyTests(unittest.IsolatedAsyncioTestCase):
    async def test_old_local_identity_is_also_rejected_for_call_participants(self):
        from types import SimpleNamespace
        from app.services.account_state import check_linked_user
        user = SimpleNamespace(is_active=True, identity_source="local", external_user_id=None)
        with patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False):
            with self.assertRaises(HTTPException) as raised:
                await check_linked_user(user)
            self.assertEqual(raised.exception.status_code, 401)

    async def test_service_also_blocks_direct_local_auth_calls(self):
        from app.services.auth_service import AuthService
        db, users = AsyncMock(), AsyncMock()
        service = AuthService(db, users, AsyncMock(), AsyncMock())
        with patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=True):
            for call in (service.register("doctor@example.test", "test", "doctor", "Test"),
                         service.login("doctor@example.test", "test")):
                with self.assertRaises(HTTPException) as raised:
                    await call
                self.assertEqual(raised.exception.status_code, 403)
        users.get_by_email.assert_not_awaited()
        db.commit.assert_not_awaited()

    async def test_local_auth_requires_explicit_development_or_test_opt_in(self):
        for env in ("production", "staging", "", "prod", "development", "test"):
            for enabled in (False, True):
                with self.subTest(env=env, enabled=enabled), patch.multiple(
                    settings, APP_ENV=env, TELE_LOCAL_AUTH_ENABLED=enabled,
                ):
                    self.assertEqual(local_auth_allowed(), enabled and env in {"development", "test"})

    async def test_closed_auth_rejects_http_before_database_access(self):
        app = FastAPI()
        app.include_router(auth_router, prefix="/api/v1")
        db = AsyncMock()
        app.dependency_overrides[get_db] = lambda: db
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            for env, enabled in (("production", False), ("production", True), ("development", False)):
                with self.subTest(env=env, enabled=enabled), patch.multiple(
                    settings, APP_ENV=env, TELE_LOCAL_AUTH_ENABLED=enabled,
                ):
                    registered = await client.post("/api/v1/auth/register", json={
                        "email": "doctor@example.test", "password": "isolated-test-password",
                        "role": "doctor", "full_name": "Bác sĩ kiểm thử",
                    })
                    logged_in = await client.post("/api/v1/auth/login", data={
                        "username": "doctor@example.test", "password": "isolated-test-password",
                    })
                    self.assertEqual(registered.status_code, 403, registered.text)
                    self.assertEqual(logged_in.status_code, 403, logged_in.text)
        db.execute.assert_not_awaited()
        db.commit.assert_not_awaited()


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class DoctorEligibilityPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.policy = patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False)
        self.policy.start()
        self.addCleanup(self.policy.stop)
        self.schema = "sec01_test_" + uuid4().hex
        self.engine = create_async_engine(os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema}})
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        self.day = date(2030, 11, 2)
        self.start = datetime(2030, 11, 2, 8)
        self.ids = {}
        self.patient_id = uuid4()
        async with self.factory() as db:
            db.add(User(id=self.patient_id, email="patient@example.test", hashed_password="test",
                role=UserRole.patient, is_active=True, identity_source="dentai", external_user_id="patient"))
            await db.flush()
            db.add(Patient(patient_id=self.patient_id, full_name="Bệnh nhân kiểm thử"))
            cases = [
                ("approved1", True, UserRole.doctor, "dentai", "doctor1", ApprovalStatus.approved),
                ("approved2", True, UserRole.doctor, "dentai", "doctor2", ApprovalStatus.approved),
                ("pending", True, UserRole.doctor, "dentai", "pending", ApprovalStatus.pending),
                ("rejected", True, UserRole.doctor, "dentai", "rejected", ApprovalStatus.rejected),
                ("inactive", False, UserRole.doctor, "dentai", "inactive", ApprovalStatus.approved),
                ("local", True, UserRole.doctor, None, None, ApprovalStatus.approved),
                ("missing_link", True, UserRole.doctor, "dentai", None, ApprovalStatus.approved),
                ("blank_link", True, UserRole.doctor, "dentai", "   ", ApprovalStatus.approved),
                ("wrong_role", True, UserRole.patient, "dentai", "wrong_role", ApprovalStatus.approved),
            ]
            for name, active, role, source, external_id, approval in cases:
                uid = self.ids[name] = uuid4()
                db.add(User(id=uid, email=f"{name}@example.test", hashed_password="test", role=role,
                    is_active=active, identity_source=source, external_user_id=external_id))
                await db.flush()
                db.add(Doctor(doctor_id=uid, full_name=name, approval_status=approval))
                await db.flush()
                schedule = DoctorSchedule(doctor_id=uid, work_date=self.day)
                db.add(schedule)
                await db.flush()
                db.add(DoctorTimeSlot(schedule_id=schedule.id, doctor_id=uid, start_time=self.start,
                    end_time=self.start + timedelta(minutes=30), status=SlotStatus.available))
            await db.commit()

        self.app = FastAPI()
        self.app.include_router(auth_router, prefix="/api/v1")
        self.app.include_router(schedule_router, prefix="/api/v1")
        async def session():
            async with self.factory() as db:
                yield db
        self.app.dependency_overrides[get_db] = session
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    async def asyncTearDown(self):
        async with self.engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        await self.engine.dispose()

    def headers(self, name):
        return {"Authorization": "Bearer " + create_access_token(str(self.ids[name]), "doctor", 0)}

    def authority(self):
        async def get_state(external_id):
            role = "patient" if external_id == "patient" else "doctor"
            return AccountStateResponse(external_user_id=external_id, version=0, active=True, role=role)
        return patch.object(DentAIClient, "get_account_state", side_effect=get_state)

    async def test_lists_and_counts_exclude_every_ineligible_doctor(self):
        async with self.factory() as db:
            repo = SlotRepository(db)
            doctors = await repo.list_doctors_for_day(self.day)
            self.assertEqual({row["doctor_id"] for row in doctors},
                {str(self.ids["approved1"]), str(self.ids["approved2"])})
            for rows in (await repo.get_available_times(self.day),
                         await repo.get_available_times_range(self.day, self.day)):
                self.assertEqual(len(rows), 1)
                self.assertEqual(rows[0]["open_count"], 2)

    async def test_patient_http_availability_uses_the_same_eligibility(self):
        headers = {"Authorization": "Bearer " + create_access_token(str(self.patient_id), "patient", 0)}
        with self.authority():
            response = await self.client.get("/api/v1/schedule/available-times", headers=headers,
                params={"target_date": self.day.isoformat()})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()[0]["open_count"], 2)
            response = await self.client.get("/api/v1/schedule/available-doctors", headers=headers,
                params={"target_date": self.day.isoformat()})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual({row["doctor_id"] for row in response.json()},
                {str(self.ids["approved1"]), str(self.ids["approved2"])})

    async def test_old_local_token_cannot_open_notification_websocket(self):
        from app.websocket.notification_socket import notification_ws
        ws = AsyncMock()
        token = create_access_token(str(self.ids["local"]), "doctor", 0)
        with patch("app.websocket.notification_socket.AsyncSessionLocal", self.factory):
            await notification_ws(ws, token)
        ws.accept.assert_not_awaited()
        ws.close.assert_awaited_once_with(code=4401)

    async def test_reserve_skips_ineligible_doctors_and_preserves_concurrency(self):
        async def reserve():
            async with self.factory() as db:
                row = await SlotRepository(db).reserve_and_confirm_by_time(self.start, self.patient_id)
                result = (row.id, row.doctor_id) if row else None
                await db.commit()
                return result
        results = [row for row in await asyncio.gather(*(reserve() for _ in range(8))) if row]
        self.assertEqual(len(results), 2)
        self.assertEqual(len({slot_id for slot_id, _ in results}), 2)
        self.assertEqual({doctor_id for _, doctor_id in results},
                         {self.ids["approved1"], self.ids["approved2"]})

    async def test_recheck_after_availability_was_loaded(self):
        async with self.factory() as db:
            repo = SlotRepository(db)
            self.assertEqual((await repo.get_available_times(self.day))[0]["open_count"], 2)
            await db.execute(update(User).where(User.id.in_([
                self.ids["approved1"], self.ids["approved2"],
            ])).values(is_active=False))
            await db.commit()
            self.assertIsNone(await repo.reserve_and_confirm_by_time(self.start, self.patient_id))
            self.assertEqual(await repo.get_available_times(self.day), [])

    async def test_pending_doctor_is_blocked_by_http_and_service(self):
        with self.authority():
            for name in ("pending", "rejected"):
                headers = self.headers(name)
                response = await self.client.post("/api/v1/schedule/workdays",
                    headers=headers, json={"work_date": "2030-11-03"})
                self.assertEqual(response.status_code, 403, response.text)
                response = await self.client.put("/api/v1/schedule/workdays/bulk-month",
                    headers=headers, json={"year": 2030, "month": 11, "work_days": [3]})
                self.assertEqual(response.status_code, 403, response.text)
                response = await self.client.put(f"/api/v1/schedule/slots/{uuid4()}/unblock", headers=headers)
                self.assertEqual(response.status_code, 403, response.text)
        async with self.factory() as db:
            service = ScheduleService(DoctorScheduleRepository(db), SlotRepository(db), db)
            with self.assertRaises(HTTPException) as raised:
                await service.register_workday(self.ids["pending"], date(2030, 11, 3))
            self.assertEqual(raised.exception.status_code, 403)

    async def test_old_local_and_incomplete_identity_tokens_are_rejected(self):
        for name in ("local", "missing_link", "blank_link", "inactive"):
            response = await self.client.get("/api/v1/auth/me", headers=self.headers(name))
            self.assertEqual(response.status_code, 401, response.text)

    async def test_managed_approved_doctor_can_read_profile_and_manage_own_schedule(self):
        with self.authority():
            headers = self.headers("approved1")
            response = await self.client.get("/api/v1/auth/me", headers=headers)
            self.assertEqual(response.status_code, 200, response.text)
            response = await self.client.post("/api/v1/schedule/workdays", headers=headers,
                json={"work_date": "2030-11-03"})
            self.assertEqual(response.status_code, 201, response.text)

    async def test_local_development_opt_in_still_requires_doctor_approval(self):
        with patch.multiple(settings, APP_ENV="development", TELE_LOCAL_AUTH_ENABLED=True):
            response = await self.client.get("/api/v1/auth/me", headers=self.headers("local"))
            self.assertEqual(response.status_code, 200, response.text)
            with self.authority():
                response = await self.client.get("/api/v1/auth/me", headers=self.headers("pending"))
                self.assertEqual(response.status_code, 403, response.text)

    async def test_explicit_local_development_registration_does_not_approve_doctor(self):
        with patch.multiple(settings, APP_ENV="development", TELE_LOCAL_AUTH_ENABLED=True):
            for role, expected_login in (("patient", 200), ("doctor", 403)):
                email = f"new_{role}@example.com"
                response = await self.client.post("/api/v1/auth/register", json={
                    "email": email, "password": "Local_test_only_2030!", "role": role,
                    "full_name": "Tài khoản kiểm thử",
                })
                self.assertEqual(response.status_code, 201, response.text)
                if role == "doctor":
                    self.assertEqual(response.json()["approval_status"], "pending")
                response = await self.client.post("/api/v1/auth/login", data={
                    "username": email, "password": "Local_test_only_2030!",
                })
                self.assertEqual(response.status_code, expected_login, response.text)

    async def test_inactive_schedule_is_not_available_or_bookable(self):
        async with self.factory() as db:
            await db.execute(update(DoctorSchedule).values(is_active=False))
            await db.commit()
            repo = SlotRepository(db)
            self.assertEqual(await repo.get_available_times(self.day), [])
            self.assertEqual(await repo.list_doctors_for_day(self.day), [])
            self.assertIsNone(await repo.reserve_and_confirm_by_time(self.start, self.patient_id))
