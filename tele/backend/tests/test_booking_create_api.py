"""Hợp đồng HTTP tạo lịch chọn bác sĩ và migration khóa chống gửi trùng."""
import importlib.util
import os
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import Depends, FastAPI, HTTPException
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.appointment import get_appointment_service, router
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.db.database import Base
from app.db.session import get_db
from app.models.appointment import Appointment
from app.models.doctor import ApprovalStatus, Doctor
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.notification import Notification
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.models.webhook_outbox import WebhookOutbox

import app.models


class BookingCreateApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api/v1")
        self.doctor_id, self.key, self.ident = uuid4(), uuid4(), uuid4()
        self.scheduled_at = datetime(2035, 11, 2, 3, tzinfo=timezone.utc)
        self.actor = SimpleNamespace(id=uuid4(), role=UserRole.patient,
                                     security_version=7, identity_source="dentai")
        self.app.dependency_overrides[get_current_user] = lambda: self.actor
        self.created = SimpleNamespace(id=self.ident)
        self.service = SimpleNamespace(db=object(), create_from_time=AsyncMock(return_value=self.created))
        self.app.dependency_overrides[get_appointment_service] = lambda: self.service
        self.output = {
            "id": self.ident, "patient_id": self.actor.id, "doctor_id": self.doctor_id,
            "slot_id": uuid4(), "twin_id": None, "chat_session_id": None,
            "scheduled_at": self.scheduled_at, "created_at": self.scheduled_at,
            "duration_minutes": 30, "reason": "Khám lại", "status": "confirmed",
            "payment_status": "free", "cancel_reason": None,
        }
        self.outputs_patch = patch("app.api.appointment.appointment_outputs",
                                   AsyncMock(return_value=[self.output]))
        self.outputs = self.outputs_patch.start()
        self.addCleanup(self.outputs_patch.stop)
        self.client = AsyncClient(transport=ASGITransport(app=self.app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    def payload(self, **changes):
        return {"doctor_id": str(self.doctor_id), "scheduled_at": self.scheduled_at.isoformat(), **changes}

    async def book(self, payload=None, *, headers=None):
        return await self.client.post(
            "/api/v1/appointments", json=self.payload() if payload is None else payload,
            headers={"Idempotency-Key": str(self.key)} if headers is None else headers,
        )

    async def test_patient_selects_doctor_and_receives_confirmed_appointment(self):
        chat_id, twin_id, record_id = uuid4(), uuid4(), uuid4()
        context = {"case_ref": "case_owned", "image_ref": "image_selected"}
        response = await self.book(self.payload(
            reason="  Khám lại  ", chat_session_id=str(chat_id), twin_id=str(twin_id),
            medical_record_id=str(record_id), context_ref=context,
        ))
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["status"], "confirmed")
        self.assertEqual(response.json()["doctor_id"], str(self.doctor_id))
        self.assertEqual(response.json()["patient_id"], str(self.actor.id))
        self.assertEqual(response.json()["scheduled_at"], "2035-11-02T10:00:00+07:00")
        self.service.create_from_time.assert_awaited_once_with(
            self.actor.id, self.scheduled_at, "Khám lại", chat_id, twin_id, record_id, context,
            doctor_id=self.doctor_id, idempotency_key=self.key, expected_security_version=7,
        )
        self.outputs.assert_awaited_once_with([self.created], self.service.db, self.actor)

    async def test_empty_reason_and_missing_optional_context_are_not_invented(self):
        del self.actor.security_version
        response = await self.book(self.payload(reason=" \t "))
        self.assertEqual(response.status_code, 201, response.text)
        self.service.create_from_time.assert_awaited_once_with(
            self.actor.id, self.scheduled_at, None, None, None, None, None,
            doctor_id=self.doctor_id, idempotency_key=self.key, expected_security_version=0,
        )

    async def test_doctor_and_valid_idempotency_header_are_required_before_service(self):
        no_doctor = self.payload()
        del no_doctor["doctor_id"]
        for payload, headers in (
            (no_doctor, {"Idempotency-Key": str(self.key)}),
            (self.payload(), {}),
            (self.payload(), {"Idempotency-Key": "not-a-uuid"}),
        ):
            with self.subTest(payload=payload, headers=headers):
                response = await self.book(payload, headers=headers)
                self.assertEqual(response.status_code, 422, response.text)
        self.service.create_from_time.assert_not_awaited()
        self.outputs.assert_not_awaited()

    async def test_invalid_ids_dates_and_oversized_reason_are_rejected_before_service(self):
        invalid = [
            {"doctor_id": "not-a-uuid"}, {"doctor_id": None}, {"scheduled_at": "not-a-date"},
            {"scheduled_at": "2035-02-30T10:00:00+07:00"}, {"reason": "x" * 501},
            {"chat_session_id": "not-a-uuid"}, {"twin_id": "not-a-uuid"},
            {"medical_record_id": "not-a-uuid"}, {"context_ref": {"case_ref": "", "image_ref": "image"}},
        ]
        for changes in invalid:
            with self.subTest(changes=changes):
                response = await self.book(self.payload(**changes))
                self.assertEqual(response.status_code, 422, response.text)
        self.service.create_from_time.assert_not_awaited()
        self.outputs.assert_not_awaited()

    async def test_client_cannot_override_patient_slot_status_or_cutoff(self):
        for field, value in (
            ("patient_id", str(uuid4())), ("slot_id", str(uuid4())), ("status", "confirmed"),
            ("payment_status", "paid"), ("minimum_lead_minutes", 0),
        ):
            with self.subTest(field=field):
                response = await self.book(self.payload(**{field: value}))
                self.assertEqual(response.status_code, 422, response.text)
        self.service.create_from_time.assert_not_awaited()

    async def test_only_authenticated_patient_can_create_an_appointment(self):
        for role in (UserRole.doctor, UserRole.receptionist, UserRole.admin, UserRole.super_admin):
            self.actor.role = role
            with self.subTest(role=role):
                response = await self.book()
                self.assertEqual(response.status_code, 403, response.text)
        del self.app.dependency_overrides[get_current_user]
        response = await self.book()
        self.assertEqual(response.status_code, 401, response.text)
        self.service.create_from_time.assert_not_awaited()
        self.outputs.assert_not_awaited()

    async def test_retry_keeps_the_same_key_and_returns_the_service_appointment(self):
        # Tính nguyên tử được kiểm thử bằng PostgreSQL; ở đây bảo vệ hợp đồng
        # HTTP để khóa không bị thay mới/mất khi chuyển vào service.
        responses = [await self.book(), await self.book()]
        self.assertTrue(all(response.status_code == 201 for response in responses))
        self.assertEqual([response.json()["id"] for response in responses], [str(self.ident)] * 2)
        self.assertEqual(self.service.create_from_time.await_count, 2)
        for call in self.service.create_from_time.await_args_list:
            self.assertEqual(call.kwargs["idempotency_key"], self.key)
            self.assertEqual(call.kwargs["doctor_id"], self.doctor_id)
            self.assertEqual(call.args[0], self.actor.id)

    async def test_slot_or_idempotency_conflict_is_not_reported_as_success(self):
        self.service.create_from_time.side_effect = HTTPException(409, "Khung giờ không còn khả dụng.")
        response = await self.book()
        self.assertEqual(response.status_code, 409, response.text)
        self.outputs.assert_not_awaited()

    async def test_internal_idempotency_fields_are_not_exposed_in_the_response(self):
        self.output.update(request_key=self.key, payload_hash="internal-fingerprint")
        response = await self.book()
        self.assertEqual(response.status_code, 201, response.text)
        self.assertNotIn("request_key", response.json())
        self.assertNotIn("payload_hash", response.json())


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class BookingCreateHttpPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = "booking_http_" + uuid4().hex
        self.engine = create_async_engine(
            os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema, "statement_timeout": "5000"}},
        )
        self.addAsyncCleanup(self.drop_schema)
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        self.patient_id, self.doctor_id, self.receptionist_id = uuid4(), uuid4(), uuid4()
        self.now = datetime(2035, 11, 2, 2, tzinfo=timezone.utc)
        self.start = datetime(2035, 11, 2, 10)
        policy = patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False)
        policy.start()
        self.addCleanup(policy.stop)
        clock = patch("app.services.appointment_service.booking_window",
                      return_value=(self.now, self.now + timedelta(hours=1)))
        clock.start()
        self.addCleanup(clock.stop)
        metadata = patch("app.services.dentai_client.DentAIClient.get_appointment_metadata",
                         AsyncMock(return_value={}))
        metadata.start()
        self.addCleanup(metadata.stop)
        publisher = patch("app.services.notification_service.NotificationService.publish", AsyncMock())
        self.publish = publisher.start()
        self.addCleanup(publisher.stop)
        async with self.engine.begin() as connection:
            await connection.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await connection.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await connection.run_sync(Base.metadata.create_all)
        async with self.factory() as db:
            for ident, role in ((self.patient_id, UserRole.patient), (self.doctor_id, UserRole.doctor),
                                (self.receptionist_id, UserRole.receptionist)):
                db.add(User(id=ident, email=f"{ident}@example.test", hashed_password="test-only",
                            role=role, is_active=True, identity_source="dentai",
                            external_user_id=str(ident), security_version=5))
            await db.flush()
            db.add(Patient(patient_id=self.patient_id, full_name="Bệnh nhân kiểm thử HTTP"))
            db.add(Doctor(doctor_id=self.doctor_id, full_name="Bác sĩ kiểm thử HTTP",
                          approval_status=ApprovalStatus.approved))
            await db.flush()
            schedule = DoctorSchedule(doctor_id=self.doctor_id, work_date=self.start.date())
            db.add(schedule)
            await db.flush()
            db.add(DoctorTimeSlot(schedule_id=schedule.id, doctor_id=self.doctor_id, start_time=self.start,
                                  end_time=self.start + timedelta(minutes=30), status="AVAILABLE"))
            await db.commit()

        self.app = FastAPI()
        self.app.include_router(router, prefix="/api/v1")

        async def request_db():
            async with self.factory() as db:
                yield db

        async def current_user(db=Depends(get_db)):
            # Giữ User ORM trong cùng session với nghiệp vụ như dependency thật.
            # Các bộ bảo mật riêng kiểm tra JWT/authority; ở đây không thay bằng
            # snapshot vì cần bắt lỗi rollback làm expire người dùng đang đọc.
            return await db.get(User, self.patient_id)

        self.app.dependency_overrides[get_db] = request_db
        self.app.dependency_overrides[get_current_user] = current_user
        self.client = AsyncClient(transport=ASGITransport(app=self.app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    async def drop_schema(self):
        try:
            async with self.engine.begin() as connection:
                await connection.execute(text(f'DROP SCHEMA IF EXISTS "{self.schema}" CASCADE'))
        finally:
            await self.engine.dispose()

    async def test_http_replay_keeps_authenticated_orm_user_usable_and_does_not_duplicate_side_effects(self):
        headers = {"Idempotency-Key": str(uuid4())}
        payload = {"doctor_id": str(self.doctor_id), "scheduled_at": "2035-11-02T10:00:00+07:00",
                   "reason": "Kiểm tra gửi lại qua HTTP"}
        first = await self.client.post("/api/v1/appointments", headers=headers, json=payload)
        self.assertEqual(first.status_code, 201, first.text)
        second = await self.client.post("/api/v1/appointments", headers=headers, json=payload)
        self.assertEqual(second.status_code, 201, second.text)
        self.assertEqual(second.json()["id"], first.json()["id"])
        self.assertEqual(second.json()["status"], "confirmed")
        self.assertEqual(second.json()["doctor_id"], str(self.doctor_id))
        self.assertEqual(self.publish.await_count, 3)
        async with self.factory() as db:
            counts = [await db.scalar(select(func.count()).select_from(model))
                      for model in (Appointment, WebhookOutbox, Notification)]
            self.assertEqual(counts, [1, 1, 3])
            self.assertEqual(await db.scalar(text("SELECT count(*) FROM appointment_booking_requests")), 1)


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class BookingRequestMigrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = "booking_migration_" + uuid4().hex
        self.engine = create_async_engine(
            os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema}},
        )
        self.addAsyncCleanup(self.drop_schema)
        self.patient_id, self.appointment_id = uuid4(), uuid4()
        # Tạo schema cha tối thiểu ở phiên bản cũ để kiểm tra migration thật,
        # không dùng create_all tạo sẵn bảng mà migration đang cần kiểm chứng.
        async with self.engine.begin() as connection:
            await connection.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await connection.execute(text("CREATE TABLE patients (patient_id uuid PRIMARY KEY)"))
            await connection.execute(text("CREATE TABLE appointments (id uuid PRIMARY KEY, status varchar(30) NOT NULL)"))
            await connection.execute(text("INSERT INTO patients VALUES (:patient)"), {"patient": self.patient_id})
            await connection.execute(text("INSERT INTO appointments VALUES (:appointment, 'pending')"),
                                     {"appointment": self.appointment_id})
        path = Path(__file__).parents[1] / "alembic/versions/p4f5a6b7c8d9_appointment_booking_requests.py"
        spec = importlib.util.spec_from_file_location("booking_request_migration", path)
        self.migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.migration)

    async def drop_schema(self):
        try:
            async with self.engine.begin() as connection:
                await connection.execute(text(f'DROP SCHEMA IF EXISTS "{self.schema}" CASCADE'))
        finally:
            await self.engine.dispose()

    async def migrate(self, connection, action):
        def run(sync_connection):
            with Operations.context(MigrationContext.configure(sync_connection)):
                getattr(self.migration, action)()
        await connection.run_sync(run)

    async def test_upgrade_and_empty_downgrade_preserve_existing_pending_appointment(self):
        async with self.engine.begin() as connection:
            await self.migrate(connection, "upgrade")
            self.assertEqual(await connection.scalar(text("SELECT count(*) FROM appointment_booking_requests")), 0)
            self.assertEqual(await connection.scalar(text("SELECT status FROM appointments WHERE id=:id"),
                                                     {"id": self.appointment_id}), "pending")
            await self.migrate(connection, "downgrade")
            self.assertIsNone(await connection.scalar(text("SELECT to_regclass('appointment_booking_requests')")))
            self.assertEqual(await connection.scalar(text("SELECT status FROM appointments WHERE id=:id"),
                                                     {"id": self.appointment_id}), "pending")

    async def test_downgrade_refuses_to_erase_a_durable_booking_key(self):
        key = uuid4()
        async with self.engine.begin() as connection:
            await self.migrate(connection, "upgrade")
            await connection.execute(text(
                "INSERT INTO appointment_booking_requests (patient_id, request_key, payload_hash, appointment_id) "
                "VALUES (:patient, :key, :hash, :appointment)"
            ), {"patient": self.patient_id, "key": key, "hash": "a" * 64, "appointment": self.appointment_id})
            with self.assertRaisesRegex(RuntimeError, "chống tạo trùng"):
                await self.migrate(connection, "downgrade")
            saved = (await connection.execute(text(
                "SELECT patient_id, request_key, appointment_id FROM appointment_booking_requests"
            ))).one()
            self.assertEqual(tuple(saved), (self.patient_id, key, self.appointment_id))
            self.assertEqual(await connection.scalar(text("SELECT status FROM appointments WHERE id=:id"),
                                                     {"id": self.appointment_id}), "pending")


if __name__ == "__main__":
    unittest.main()
