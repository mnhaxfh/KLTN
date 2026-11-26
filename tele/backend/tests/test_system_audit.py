"""Bảo mật đường đọc nhật ký và tránh đưa bí mật/nội dung lâm sàng vào log."""
import hashlib
import hmac
import importlib.util
import json
import os
import time
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

from fastapi import FastAPI, Request, Response
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy.pool import NullPool
from alembic.migration import MigrationContext
from alembic.operations import Operations

from app.api import appointment, schedule, system_audit, video
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.middleware.logging import LoggingMiddleware
from app.models.system_audit_log import SystemAuditLog
from app.models.user import UserRole
from app.services.system_audit import audit_values, remember_actor


def signed(data, *, stamp=None, purpose=b"audit.logs\n"):
    raw = json.dumps(data).encode()
    stamp = stamp or str(int(time.time()))
    sig = hmac.new(settings.TELEMEDICINE_WEBHOOK_SECRET.encode(), purpose + stamp.encode() + b"." + raw, hashlib.sha256).hexdigest()
    return {"content": raw, "headers": {"Content-Type": "application/json", "X-Audit-Time": stamp, "X-Audit-Signature": sig}}


class AuditAccessTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(system_audit.router, prefix="/api/v1")
        self.db = AsyncMock()
        self.db.scalar.return_value = 0
        self.db.scalars.return_value = Mock(all=Mock(return_value=[]))
        self.app.dependency_overrides[get_db] = lambda: self.db
        self.payload = {"external_user_id": "dentai_user_admin", "security_version": 1}

    def test_unsigned_jwt_tampered_stale_and_other_endpoint_signatures_rejected(self):
        wrong_body = signed(self.payload)
        wrong_body["content"] = json.dumps({**self.payload, "page": 2}).encode()
        with TestClient(self.app) as client, patch.object(system_audit.DentAIClient, "get_account_state", AsyncMock()) as authority:
            for kwargs in ({"json": self.payload}, {"json": self.payload, "headers": {"Authorization": "Bearer tele-admin-token"}},
                           wrong_body, signed(self.payload, stamp="1"), signed(self.payload, purpose=b"notifications.native\n")):
                self.assertEqual(client.post("/api/v1/integrations/dentai/audit-logs", **kwargs).status_code, 401)
            authority.assert_not_awaited()
            self.db.scalar.assert_not_awaited()

    def test_only_current_active_dentai_admin_allowed(self):
        for role, active, version in (("doctor", True, 1), ("patient", True, 1), ("receptionist", True, 1), ("admin", False, 1), ("admin", True, 2)):
            with self.subTest(role=role, active=active, version=version), TestClient(self.app) as client, patch.object(
                system_audit.DentAIClient, "get_account_state", AsyncMock(return_value=SimpleNamespace(role=role, active=active, version=version))
            ):
                self.assertEqual(client.post("/api/v1/integrations/dentai/audit-logs", **signed(self.payload)).status_code, 403)
        self.db.scalar.assert_not_awaited()

    def test_admin_can_read_without_tele_admin_profile_and_invalid_filters_rejected(self):
        with TestClient(self.app) as client, patch.object(system_audit.DentAIClient, "get_account_state", AsyncMock(
            return_value=SimpleNamespace(role="admin", active=True, version=1)
        )):
            response = client.post("/api/v1/integrations/dentai/audit-logs", **signed(self.payload))
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.headers["Cache-Control"], "no-store")
            self.assertEqual(response.json()["count"], 0)
            for values in ({"page": 0}, {"page": 100001}, {"category": "unknown"}, {"category": "auth"},
                           {"category": "admin"}, {"action": "sso_login"}, {"action": "APPROVE_DOCTOR"},
                           {"date_from": "2026-11-02", "date_to": "2026-11-01"}):
                self.assertEqual(client.post("/api/v1/integrations/dentai/audit-logs", **signed({**self.payload, **values})).status_code, 422)


class AuditCaptureTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.add_middleware(LoggingMiddleware)
        self.app.include_router(video.router, prefix="/api/v1")
        self.app.include_router(schedule.router, prefix="/api/v1")
        self.app.include_router(appointment.router, prefix="/api/v1")
        self.user = SimpleNamespace(id=uuid4(), email="test@example.test", external_user_id="dentai_user_123",
                                    role=UserRole.doctor, identity_source="dentai")
        async def user(request: Request):
            remember_actor(request, self.user)
            return self.user
        self.app.dependency_overrides[get_current_user] = user
        self.service = AsyncMock()
        self.service.join.return_value = {"token": "private-livekit-token", "room_name": "test"}
        self.service.get_room_status.return_value = {"status": "idle"}
        self.app.dependency_overrides[video.get_video_service] = lambda: self.service
        self.schedule_service = AsyncMock()
        self.app.dependency_overrides[schedule.get_schedule_service] = lambda: self.schedule_service
        self.appointment_service = AsyncMock()
        self.app.dependency_overrides[appointment.get_appointment_service] = lambda: self.appointment_service
        self.db = AsyncMock()
        self.db.add = Mock()
        self.session = Mock()
        self.session.return_value.__aenter__ = AsyncMock(return_value=self.db)
        self.session.return_value.__aexit__ = AsyncMock(return_value=False)

    def test_actual_middleware_captures_identity_target_and_status_without_secrets(self):
        appointment_id = str(uuid4())
        with TestClient(self.app) as client, patch("app.services.system_audit.AsyncSessionLocal", self.session):
            response = client.post("/api/v1/video/join?token=private-query-token", json={"appointment_id": appointment_id,
                "diagnosis": "private-diagnosis", "password": "private-password"})
        self.assertEqual(response.status_code, 200)
        row = self.db.add.call_args.args[0]
        self.assertEqual((row.actor_id, row.external_user_id, row.target_id), (self.user.id, "dentai_user_123", appointment_id))
        self.assertEqual((row.action, row.status_code), ("call_join", 200))
        self.assertEqual(row.route, "/api/v1/video/join")
        self.assertNotIn("private-", json.dumps({k: str(v) for k, v in vars(row).items()}))
        self.db.commit.assert_awaited_once()

    def test_polling_and_audit_reads_do_not_generate_audit_storm(self):
        with TestClient(self.app) as client, patch("app.services.system_audit.AsyncSessionLocal", self.session):
            for _ in range(3):
                self.assertEqual(client.get("/api/v1/video/room/" + str(uuid4())).status_code, 200)
        self.session.assert_not_called()

    def test_common_auth_admin_and_profile_events_are_not_recorded_even_on_failure(self):
        for method, path in (("POST", "/auth/login"), ("POST", "/auth/register"), ("POST", "/auth/sso/consume"),
                             ("PUT", "/admin/doctors/{doctor_id}/approve"), ("POST", "/admin/receptionists"),
                             ("PUT", "/patients/me")):
            request = Request({"type": "http", "method": method, "path": "/api/v1" + path,
                               "headers": [], "route": SimpleNamespace(path="/api/v1" + path)})
            for status in (200, 401, 403, 500):
                with self.subTest(path=path, status=status):
                    self.assertIsNone(audit_values(request, status))

    def test_failed_request_is_not_shown_as_success_and_store_failure_is_visible(self):
        self.service.join.side_effect = RuntimeError("unavailable")
        with TestClient(self.app) as client, patch("app.services.system_audit.AsyncSessionLocal", self.session), self.assertLogs("app", level="ERROR"):
            response = client.post("/api/v1/video/join", json={"appointment_id": str(uuid4())})
        self.assertEqual(response.status_code, 500)
        row = self.db.add.call_args.args[0]
        self.assertEqual((row.category, row.status_code), ("error", 500))
        self.service.join.side_effect = None
        self.db.commit.side_effect = RuntimeError("audit DB unavailable")
        with TestClient(self.app) as client, patch("app.services.system_audit.AsyncSessionLocal", self.session), self.assertLogs("app.services.system_audit", level="ERROR"):
            response = client.post("/api/v1/video/join", json={"appointment_id": str(uuid4())})
        self.assertEqual(response.status_code, 200)

    def test_bulk_import_http_200_keeps_doctor_month_and_partial_failure_counts(self):
        self.user.role = UserRole.admin
        doctor_id = uuid4()
        self.schedule_service.db.scalar.return_value = doctor_id
        with TestClient(self.app) as client, patch("app.services.system_audit.AsyncSessionLocal", self.session):
            for added, removed, failed in (([2], [], [{"day": 3, "reason": "private-patient-info"}]),
                                           ([], [], [{"day": 3, "reason": "private-patient-info"}]), ([2, 3], [], [])):
                self.schedule_service.bulk_set_month.return_value = {"added": added, "removed": removed, "failed": failed}
                response = client.put("/api/v1/schedule/workdays/bulk-month", json={"year":2026, "month":11,
                    "work_days":[2, 3], "doctor_id":str(doctor_id)})
                self.assertEqual(response.status_code, 200, response.text)
                row = self.db.add.call_args.args[0]
                self.assertEqual((row.target_id, row.actor_id, row.action), (str(doctor_id), self.user.id, "schedule_bulk_update"))
                self.assertEqual(row.result_detail, {"year":2026,"month":11,"days_requested":2,
                    "added_count":len(added),"removed_count":len(removed),"failed_count":len(failed)})
                self.assertEqual(row.category, "error" if failed else "business")
                self.assertNotIn("private-patient-info", str(row.result_detail))

    def test_new_appointment_audit_points_to_created_object(self):
        self.user.role = UserRole.patient
        ident, doctor_id, request_key, now = uuid4(), uuid4(), uuid4(), datetime.now(timezone.utc).isoformat()
        self.appointment_service.create_from_time.return_value = SimpleNamespace(id=ident)
        output = {"id":str(ident),"patient_id":str(self.user.id),"doctor_id":str(doctor_id),
                  "slot_id":None,"twin_id":None,"chat_session_id":None,"scheduled_at":now,
                  "created_at":now,"duration_minutes":30,"reason":"private-clinical-reason",
                  "status":"confirmed","payment_status":"free","cancel_reason":None}
        with TestClient(self.app) as client, patch("app.services.system_audit.AsyncSessionLocal", self.session), patch(
            "app.api.appointment.appointment_outputs", AsyncMock(return_value=[output])):
            response = client.post("/api/v1/appointments", headers={"Idempotency-Key":str(request_key)},
                json={"doctor_id":str(doctor_id),"scheduled_at":now,"reason":"private-clinical-reason"})
        self.assertEqual(response.status_code, 201, response.text)
        row = self.db.add.call_args.args[0]
        self.assertEqual((row.action,row.target_id,row.status_code), ("appointment_create",str(ident),201))
        self.assertNotIn("private-clinical-reason", str(row.result_detail))
        self.assertNotIn(str(request_key), str(row.result_detail))

    def test_metadata_extraction_failure_does_not_change_business_response(self):
        with TestClient(self.app) as client, patch("app.services.system_audit.audit_values", side_effect=RuntimeError("invalid metadata")), self.assertLogs("app.services.system_audit", level="ERROR"):
            response = client.post("/api/v1/video/join", json={"appointment_id":str(uuid4())})
        self.assertEqual(response.status_code, 200)


@unittest.skipUnless(os.environ.get("AUDIT_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class AuditPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        url = os.environ["AUDIT_TEST_DATABASE_URL"]
        assert url.rstrip("/").endswith("_audit_test"), "Chỉ dùng CSDL kiểm thử riêng"
        self.engine = create_async_engine(url, poolclass=NullPool)
        async with self.engine.begin() as connection:
            await connection.run_sync(lambda c: SystemAuditLog.__table__.create(c, checkfirst=True))
        self.sessions = async_sessionmaker(self.engine, expire_on_commit=False)
        self.actor = "audit_test_" + uuid4().hex

    async def asyncTearDown(self):
        async with self.sessions() as db:
            await db.execute(delete(SystemAuditLog).where(SystemAuditLog.actor_label == self.actor))
            await db.commit()
        await self.engine.dispose()

    async def test_stable_pagination_day_boundaries_and_literal_actor_filter(self):
        rows = [SystemAuditLog(actor_label=self.actor, category="business", action="call_join", method="POST",
                               route="/api/v1/video/join", status_code=200, created_at=datetime(2026, 10, 31, 17, tzinfo=timezone.utc)) for _ in range(31)]
        rows.append(SystemAuditLog(actor_label=self.actor, category="error", action="call_join", method="POST",
                                  route="/api/v1/video/join", status_code=500, created_at=datetime(2026, 10, 31, 16, 59, tzinfo=timezone.utc)))
        # Bản xem thử trước có thể đã ghi auth/admin. Không được lọt vào dữ liệu,
        # tổng số hay phân trang, kể cả lỗi 500 của một thao tác xác thực.
        for category, action in (("auth", "sso_login"), ("admin", "APPROVE_DOCTOR"), ("error", "login"),
                                 ("business", "patient_update")):
            rows.append(SystemAuditLog(actor_label=self.actor, category=category, action=action, method="POST",
                                       route="/legacy", status_code=500, created_at=datetime(2026, 10, 31, 17, tzinfo=timezone.utc)))
        async with self.sessions() as db:
            db.add_all(rows)
            await db.commit()
        async with self.sessions() as db:
            authority_patch = patch.object(system_audit.DentAIClient, "get_account_state", AsyncMock(
                return_value=SimpleNamespace(role="admin", active=True, version=0)))
            authority_patch.start()
            self.addCleanup(authority_patch.stop)
            filters = dict(external_user_id="dentai_user_admin", security_version=0, actor=self.actor, date_from="2026-11-01", date_to="2026-11-01")
            first = await system_audit.list_audit_logs(system_audit.AuditLogInput(**filters), Response(), db)
            second = await system_audit.list_audit_logs(system_audit.AuditLogInput(**filters, page=2), Response(), db)
            self.assertEqual((first["count"], len(first["results"]), len(second["results"])), (31, 30, 1))
            self.assertFalse(set(r["id"] for r in first["results"]) & set(r["id"] for r in second["results"]))
            exact = await system_audit.list_audit_logs(system_audit.AuditLogInput(**{**filters, "actor": self.actor + "%"}), Response(), db)
            self.assertEqual(exact["count"], 0)
            failed = await system_audit.list_audit_logs(system_audit.AuditLogInput(
                external_user_id="dentai_user_admin", security_version=0, actor=self.actor, category="error"), Response(), db)
            self.assertEqual(failed["count"], 1)
            self.assertEqual((failed["results"][0]["action"], failed["results"][0]["detail"]["http_status"]), ("call_join", 500))

    async def test_migration_leaves_old_admin_history_separate_and_preserves_business_actor_snapshot(self):
        def migrate(connection):
            schema = "audit_migration_" + uuid4().hex
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')
            connection.exec_driver_sql(f'SET LOCAL search_path TO "{schema}"')
            try:
                connection.exec_driver_sql("CREATE TABLE users (id uuid PRIMARY KEY, email varchar(255), external_user_id varchar(120))")
                connection.exec_driver_sql("CREATE TABLE admin_audit_logs (id uuid PRIMARY KEY, admin_id uuid, target_id uuid, action varchar(100), created_at timestamptz)")
                actor, event, target = uuid4(), uuid4(), uuid4()
                from sqlalchemy import text
                connection.execute(text("INSERT INTO users VALUES (:id, 'old@example.test', NULL)"), {"id": actor})
                connection.execute(text("INSERT INTO admin_audit_logs VALUES (:id, :actor, :target, 'APPROVE_DOCTOR', '2026-01-01T00:00:00Z')"), {"id": event, "actor": actor, "target": target})
                spec = importlib.util.spec_from_file_location("audit_migration", Path(__file__).parents[1] / "alembic/versions/k9a0b1c2d3e4_system_audit.py")
                migration = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(migration)
                detail_spec = importlib.util.spec_from_file_location("audit_result_migration", Path(__file__).parents[1] / "alembic/versions/l0b1c2d3e4f5_audit_result_detail.py")
                detail_migration = importlib.util.module_from_spec(detail_spec)
                detail_spec.loader.exec_module(detail_migration)
                with Operations.context(MigrationContext.configure(connection)):
                    migration.upgrade()
                    self.assertEqual(connection.exec_driver_sql("SELECT count(*) FROM system_audit_logs").scalar(), 0)
                    row = connection.exec_driver_sql("SELECT id, action, created_at FROM admin_audit_logs").mappings().one()
                    self.assertEqual((row["id"], row["action"], row["created_at"].year), (event, "APPROVE_DOCTOR", 2026))
                    connection.execute(text("INSERT INTO system_audit_logs (id, actor_id, actor_label, category, action, method, route, status_code) VALUES (:id, :actor, 'old@example.test', 'business', 'call_join', 'POST', '/api/v1/video/join', 200)"), {"id": uuid4(), "actor": actor})
                    detail_migration.upgrade()
                    self.assertEqual(connection.exec_driver_sql("SELECT result_detail FROM system_audit_logs").scalar(), {})
                    connection.exec_driver_sql("DELETE FROM users")
                    self.assertEqual(connection.exec_driver_sql("SELECT count(*) FROM system_audit_logs").scalar(), 1)
                    detail_migration.downgrade()
                    migration.downgrade()
                    self.assertEqual(connection.exec_driver_sql("SELECT count(*) FROM admin_audit_logs").scalar(), 1)
            finally:
                connection.exec_driver_sql('SET LOCAL search_path TO public')
                connection.exec_driver_sql(f'DROP SCHEMA "{schema}" CASCADE')
        async with self.engine.begin() as connection:
            await connection.run_sync(migrate)

    async def test_business_outcome_uses_import_result_and_filters_private_detail(self):
        async with self.sessions() as db:
            for added, failed in ((2,0),(1,1),(0,2)):
                db.add(SystemAuditLog(actor_label=self.actor,category="error" if failed else "business",
                    action="schedule_bulk_update",method="PUT",route="/api/v1/schedule/workdays/bulk-month",status_code=200,
                    result_detail={"year":2026,"month":11,"added_count":added,"failed_count":failed,
                                   "diagnosis":"private-diagnosis","token":"private-token"}))
            await db.commit()
        with patch.object(system_audit.DentAIClient, "get_account_state", AsyncMock(return_value=SimpleNamespace(role="admin",active=True,version=0))):
            async with self.sessions() as db:
                result = await system_audit.list_audit_logs(system_audit.AuditLogInput(
                    external_user_id="dentai_user_admin",security_version=0,actor=self.actor),Response(),db)
        self.assertEqual(result["count"],3)
        outcomes = {(r["detail"]["outcome"],r["detail"]["outcome_severity"]) for r in result["results"]}
        self.assertEqual(outcomes,{("Thành công","success"),("Thành công một phần","warning"),("Thất bại","danger")})
        self.assertNotIn("private-",json.dumps(result))
