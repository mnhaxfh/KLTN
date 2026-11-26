"""ĐC-01: quyền, HTTP, tranh chấp và bảo toàn lịch bằng PostgreSQL riêng."""
import asyncio
import importlib.util
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError, DBAPIError

from app.api.appointment_change import router
from app.core.appointment_change_policy import proposal_confirmation_deadline
from app.core.dependencies import get_current_user
from app.core.security import create_access_token
from app.db.session import get_db
from app.models.appointment import Appointment
from app.models.appointment_change import (AppointmentChangeRequest as ChangeRequest,
    AppointmentChangeEvent as Event, AppointmentChangeProposal as Proposal, AppointmentChangeDecision as Decision)
from app.models.medical_record import MedicalRecord
from app.models.notification import Notification
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog
from app.schemas.appointment_change import ChangeRequestCreate
from app.services.appointment_change import AppointmentChangeService
from app.services.system_audit import audit_values
from tests import test_doctor_reassignment_postgres as fixtures


class ChangeRequestContractTests(unittest.TestCase):
    def test_deadline_same_time_uses_thirty_minutes(self):
        start = datetime(2035, 1, 1, 10, tzinfo=timezone(timedelta(hours=7)))
        self.assertEqual(proposal_confirmation_deadline(start, start), start - timedelta(minutes=30))

    def test_deadline_reschedule_later_uses_old_time(self):
        start = datetime(2035, 1, 1, 10, tzinfo=timezone.utc)
        self.assertEqual(proposal_confirmation_deadline(start, start + timedelta(hours=4)), start - timedelta(hours=1))

    def test_deadline_reschedule_earlier_uses_new_time(self):
        start = datetime(2035, 1, 1, 10, tzinfo=timezone.utc)
        self.assertEqual(proposal_confirmation_deadline(start, start - timedelta(minutes=30)), start - timedelta(minutes=90))

    def test_same_instant_in_different_timezones_is_not_rescheduling(self):
        start = datetime(2035, 1, 1, 10, tzinfo=timezone(timedelta(hours=7)))
        self.assertEqual(proposal_confirmation_deadline(start, start.astimezone(timezone.utc)), start - timedelta(minutes=30))

    def test_payload_rejects_blank_reasons_role_forgery_and_client_deadline(self):
        from pydantic import ValidationError
        for extra in ({"reason_internal": "   "}, {"kind": "apply"}, {"expected_schedule_revision": True},
                      {"actor_id": str(uuid4())}, {"expires_at": "2099-01-01"}, {"is_urgent": "true"}):
            with self.subTest(extra=extra), self.assertRaises(ValidationError):
                ChangeRequestCreate(**{"kind": "reschedule", "reason_internal": "Việc gấp",
                    "expected_schedule_revision": 2, **extra})

    def test_audit_never_uses_reason_phone_or_request_body(self):
        for action in ("receive", "reject", "withdraw"):
            request = SimpleNamespace(method="POST", scope={"route": SimpleNamespace(
                path=f"/api/v1/appointment-change-requests/{{request_id}}/{action}")},
                state=SimpleNamespace(audit_target_id=uuid4(), audit_result={"reason_internal": "PRIVATE", "phone": "PRIVATE"}),
                path_params={})
            values = audit_values(request, 200)
            self.assertNotIn("PRIVATE", json.dumps(values, default=str))
            self.assertEqual(values["action"], "appointment_change_request_" + action)


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class ChangeRequestPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await fixtures.DoctorReassignmentPostgresTests.asyncSetUp(self)
        self.actor_id = self.doctors[0]
        clock = patch("app.services.appointment_change.change_request_now", side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api/v1")
        async def auth():
            async with self.factory() as db:
                return await db.get(User, self.actor_id)
        async def database():
            async with self.factory() as db:
                yield db
        self.app.dependency_overrides[get_current_user] = auth
        self.app.dependency_overrides[get_db] = database
        self.client = AsyncClient(transport=ASGITransport(app=self.app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    drop_schema = fixtures.DoctorReassignmentPostgresTests.drop_schema
    mutate = fixtures.DoctorReassignmentPostgresTests.mutate
    async def assert_unchanged(self):
        # ĐC-06 thêm thông báo yêu cầu, vẫn không thay lịch/slot/AI/outbox.
        await fixtures.DoctorReassignmentPostgresTests.assert_unchanged(self, notification_count=None)

    def payload(self, **extra):
        return {"kind": "doctor_change", "expected_schedule_revision": 2,
                "reason_internal": "Bác sĩ có việc riêng PRIVATE", "patient_message": "Lễ tân sẽ liên hệ.", **extra}

    async def create(self, *, key=None, appointment=None, **extra):
        return await self.client.post(f"/api/v1/appointments/{appointment or self.ident}/change-requests",
            headers={"Idempotency-Key": str(key or uuid4())}, json=self.payload(**extra))

    async def action(self, ident, action, version=0, **extra):
        return await self.client.post(f"/api/v1/appointment-change-requests/{ident}/{action}",
            json={"expected_request_version": version, **extra})

    async def test_create_all_three_kinds_does_not_change_appointment_slot_ai_or_outbox(self):
        for kind in ("doctor_change", "reschedule", "cancel"):
            result = await self.create(kind=kind)
            self.assertEqual(result.status_code, 201, result.text)
            row = result.json()
            self.assertEqual((row["kind"], row["status"], row["version"]), (kind, "open", 0))
            await self.assert_unchanged()
            withdrawn = await self.action(row["id"], "withdraw")
            self.assertEqual(withdrawn.status_code, 200, withdrawn.text)
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(Event)), 6)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Notification)), 24)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Proposal)), 0)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Decision)), 0)

    async def test_replay_is_same_request_and_changed_payload_conflicts(self):
        key = uuid4()
        first, again = await self.create(key=key), await self.create(key=key)
        self.assertEqual(first.json()["id"], again.json()["id"])
        self.assertEqual((await self.create(key=key, reason_internal="Nội dung khác")).status_code, 409)
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(ChangeRequest)), 1)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Event)), 1)

    async def test_concurrent_same_key_replays_without_duplicate_history(self):
        key = uuid4()
        results = await asyncio.gather(self.create(key=key), self.create(key=key))
        self.assertEqual([r.status_code for r in results], [201, 201])
        self.assertEqual(results[0].json()["id"], results[1].json()["id"])
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(Event)), 1)

    async def test_concurrent_different_keys_only_one_open_request(self):
        results = await asyncio.gather(self.create(), self.create())
        self.assertEqual(sorted(r.status_code for r in results), [201, 409])

    async def test_only_assigned_doctor_can_create(self):
        for actor, expected in ((self.doctors[1], 404), (self.patients[0], 403)):
            self.actor_id = actor
            self.assertEqual((await self.create()).status_code, expected)

    async def test_revision_unknown_appointment_and_invalid_http_contract(self):
        self.assertEqual((await self.create(expected_schedule_revision=1)).status_code, 409)
        self.assertEqual((await self.create(appointment=uuid4())).status_code, 404)
        base = f"/api/v1/appointments/{self.ident}/change-requests"
        self.assertEqual((await self.client.post(base, json=self.payload())).status_code, 422)
        self.assertEqual((await self.client.post(base, json=self.payload(), headers={"Idempotency-Key": "wrong"})).status_code, 422)
        self.assertEqual((await self.create(actor_id=str(self.receptions[0]))).status_code, 422)

    async def test_expired_cancelled_and_pending_appointments_cannot_receive_requests(self):
        for state in ("cancelled", "completed", "no_show", "pending", "rescheduled"):
            await self.mutate(Appointment, self.ident, status=state)
            self.assertEqual((await self.create()).status_code, 409)
        await self.mutate(Appointment, self.ident, status="confirmed")
        self.now = self.start.replace(tzinfo=timezone(timedelta(hours=7)))
        self.assertEqual((await self.create()).status_code, 409)

    async def test_urgent_request_inside_thirty_minutes_does_not_apply_any_change(self):
        self.now = self.start.replace(tzinfo=timezone(timedelta(hours=7))) - timedelta(minutes=10)
        result = await self.create(is_urgent=True)
        self.assertEqual(result.status_code, 201, result.text)
        await self.assert_unchanged()

    async def test_call_or_soft_deleted_clinical_result_blocks_request(self):
        async with self.factory() as db:
            log = VideoCallLog(appointment_id=self.ident, room_id="test", started_at=self.now)
            db.add(log)
            await db.commit()
            log_id = log.id
        self.assertEqual((await self.create()).status_code, 409)
        async with self.factory() as db:
            await db.delete(await db.get(VideoCallLog, log_id))
            rec = await db.get(MedicalRecord, self.record_id)
            rec.doctor_diagnosis, rec.deleted_at = "Đã khám", self.now
            await db.commit()
        self.assertEqual((await self.create()).status_code, 409)

    async def test_patient_can_only_see_public_message_no_private_fields_or_history(self):
        ident = (await self.create()).json()["id"]
        self.actor_id = self.receptions[0]
        await self.action(ident, "reject", note_internal="Lý do lễ tân PRIVATE", patient_message="Liên hệ để hỗ trợ.")
        self.actor_id = self.patients[0]
        detail = await self.client.get(f"/api/v1/appointment-change-requests/{ident}")
        self.assertEqual(detail.status_code, 200, detail.text)
        for forbidden in ("PRIVATE", "reason_internal", "note_internal", "received_by_id", "requested_by_id", "history", "is_urgent"):
            self.assertNotIn(forbidden, detail.text)
        self.assertEqual(detail.json()["request"]["patient_message"], "Liên hệ để hỗ trợ.")
        listing = await self.client.get("/api/v1/appointment-change-requests")
        self.assertEqual(listing.json()["total"], 1)
        self.assertNotIn("PRIVATE", listing.text)
        self.assertNotIn("reason_internal", listing.text)

    async def test_unrelated_patient_and_doctor_cannot_discover_request(self):
        ident = (await self.create()).json()["id"]
        for actor in (self.patients[1], self.doctors[1]):
            self.actor_id = actor
            self.assertEqual((await self.client.get(f"/api/v1/appointment-change-requests/{ident}")).status_code, 404)
            self.assertEqual((await self.client.get("/api/v1/appointment-change-requests")).json()["total"], 0)

    async def test_receive_replay_then_doctor_withdraw_preserves_history_and_booking(self):
        ident = (await self.create()).json()["id"]
        self.actor_id = self.receptions[0]
        for _ in range(2):
            response = await self.action(ident, "receive")
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["version"], 1)
        self.actor_id = self.doctors[0]
        for _ in range(2):
            response = await self.action(ident, "withdraw", version=1)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["status"], "withdrawn")
        history = (await self.client.get(f"/api/v1/appointment-change-requests/{ident}")).json()["history"]
        self.assertEqual([e["action"] for e in history], ["created", "received", "withdrawn"])
        self.assertEqual([e["version"] for e in history], [0, 1, 2])
        await self.assert_unchanged()

    async def test_reject_needs_reason_and_other_receptionist_cannot_take_over(self):
        ident = (await self.create()).json()["id"]
        self.actor_id = self.receptions[0]
        self.assertEqual((await self.action(ident, "reject")).status_code, 422)
        self.assertEqual((await self.action(ident, "reject", note_internal="   ")).status_code, 422)
        await self.action(ident, "receive")
        self.actor_id = self.receptions[1]
        self.assertEqual((await self.action(ident, "receive")).status_code, 409)
        self.assertEqual((await self.action(ident, "reject", version=1, note_internal="Không nhận")).status_code, 409)
        self.actor_id = self.receptions[0]
        result = await self.action(ident, "reject", version=1, note_internal="Không cần điều chỉnh")
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()["status"], "rejected")
        await self.assert_unchanged()

    async def test_role_and_request_version_checks_on_actions(self):
        ident = (await self.create()).json()["id"]
        self.assertEqual((await self.action(ident, "receive")).status_code, 403)
        self.actor_id = self.patients[0]
        self.assertEqual((await self.action(ident, "withdraw")).status_code, 403)
        self.actor_id = self.receptions[0]
        self.assertEqual((await self.action(ident, "withdraw")).status_code, 403)
        self.assertEqual((await self.action(ident, "receive", version=9)).status_code, 409)
        self.assertEqual((await self.action(ident, "receive", version=True)).status_code, 422)

    async def test_doctor_can_withdraw_unapplied_request_after_start_without_touching_booking(self):
        ident = (await self.create()).json()["id"]
        self.now = self.start.replace(tzinfo=timezone(timedelta(hours=7))) + timedelta(minutes=1)
        response = await self.action(ident, "withdraw")
        self.assertEqual(response.status_code, 200, response.text)
        await self.assert_unchanged()

    async def test_receptionist_can_reject_obsolete_work_after_call_starts_without_cancelling(self):
        ident = (await self.create()).json()["id"]
        self.actor_id = self.receptions[0]
        await self.action(ident, "receive")
        async with self.factory() as db:
            db.add(VideoCallLog(appointment_id=self.ident, room_id="test", started_at=self.now))
            await db.commit()
        response = await self.action(ident, "reject", version=1, note_internal="Bác sĩ đã vào khám, kết thúc yêu cầu")
        self.assertEqual(response.status_code, 200, response.text)
        await self.assert_unchanged()

    async def test_concurrent_receptionists_only_one_can_receive(self):
        ident = (await self.create()).json()["id"]
        async def receive(uid):
            async with self.factory() as db:
                actor = await db.get(User, uid)
                from app.schemas.appointment_change import ChangeRequestAction
                return await AppointmentChangeService(db).act(ident, "received",
                    ChangeRequestAction(expected_request_version=0), actor)
        result = await asyncio.gather(*(receive(uid) for uid in self.receptions[:2]), return_exceptions=True)
        self.assertEqual(sum(not isinstance(item, Exception) for item in result), 1, repr(result))
        self.assertEqual([item.status_code for item in result if isinstance(item, Exception)], [409])

    async def test_assignment_change_while_waiting_for_appointment_lock_rejects_old_doctor(self):
        entered = asyncio.Event()
        original = AppointmentChangeService._lock_appointment
        async def traced(service, ident):
            entered.set()
            return await original(service, ident)
        async with self.factory() as control:
            appointment = await control.scalar(select(Appointment).where(Appointment.id == self.ident).with_for_update())
            with patch.object(AppointmentChangeService, "_lock_appointment", traced):
                pending = asyncio.create_task(self.create())
                await asyncio.wait_for(entered.wait(), 5)
                appointment.doctor_id, appointment.schedule_revision = self.doctors[1], 3
                await control.commit()
                response = await asyncio.wait_for(pending, 10)
        self.assertEqual(response.status_code, 404, response.text)
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(ChangeRequest)), 0)

    async def test_actor_revocation_while_waiting_for_user_lock_rejects_request(self):
        entered = asyncio.Event()
        original = AppointmentChangeService._lock_actor
        async def traced(service, actor):
            entered.set()
            return await original(service, actor)
        async with self.factory() as control:
            user = await control.scalar(select(User).where(User.id == self.doctors[0]).with_for_update())
            with patch.object(AppointmentChangeService, "_lock_actor", traced):
                pending = asyncio.create_task(self.create())
                await asyncio.wait_for(entered.wait(), 5)
                user.security_version += 1
                await control.commit()
                response = await asyncio.wait_for(pending, 10)
        self.assertEqual(response.status_code, 401, response.text)

    async def test_receive_and_withdraw_compete_on_same_version(self):
        ident = (await self.create()).json()["id"]
        from app.schemas.appointment_change import ChangeRequestAction
        async def act(uid, action):
            async with self.factory() as db:
                actor = await db.get(User, uid)
                return await AppointmentChangeService(db).act(ident, action,
                    ChangeRequestAction(expected_request_version=0), actor)
        result = await asyncio.gather(act(self.doctors[0], "withdrawn"), act(self.receptions[0], "received"),
                                      return_exceptions=True)
        self.assertEqual(sum(not isinstance(item, Exception) for item in result), 1, repr(result))
        self.assertEqual([item.status_code for item in result if isinstance(item, Exception)], [409])
        await self.assert_unchanged()

    async def test_crossing_start_time_during_flush_rolls_back_request(self):
        original = AppointmentChangeService._finish
        async def slow(service, row, appointment, actor, **kwargs):
            self.now = appointment.scheduled_at
            return await original(service, row, appointment, actor, **kwargs)
        with patch.object(AppointmentChangeService, "_finish", slow):
            response = await self.create()
        self.assertEqual(response.status_code, 409, response.text)
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(ChangeRequest)), 0)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Event)), 0)

    async def test_stale_request_is_read_as_superseded_and_cannot_be_processed(self):
        ident = (await self.create()).json()["id"]
        await self.mutate(Appointment, self.ident, schedule_revision=3)
        self.actor_id = self.receptions[0]
        self.assertEqual((await self.action(ident, "receive")).status_code, 409)
        page = (await self.client.get("/api/v1/appointment-change-requests?status=superseded")).json()
        self.assertEqual((page["total"], page["items"][0]["is_current"]), (1, False))
        self.assertEqual((await self.client.get("/api/v1/appointment-change-requests?status=open")).json()["total"], 0)
        self.actor_id = self.doctors[0]
        result = await self.create(expected_schedule_revision=3)
        self.assertEqual(result.status_code, 201, result.text)
        async with self.factory() as db:
            self.assertEqual((await db.get(ChangeRequest, ident)).status, "superseded")

    async def test_reassigned_doctor_loses_access_and_new_doctor_can_send_request(self):
        ident = (await self.create()).json()["id"]
        await self.mutate(Appointment, self.ident, doctor_id=self.doctors[1], schedule_revision=3)
        self.assertEqual((await self.client.get(f"/api/v1/appointment-change-requests/{ident}")).status_code, 404)
        self.assertEqual((await self.action(ident, "withdraw")).status_code, 404)
        self.actor_id = self.doctors[1]
        self.assertEqual((await self.create(expected_schedule_revision=3)).status_code, 201)
        result = await self.client.get(f"/api/v1/appointment-change-requests/{ident}")
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()['request']['status'], 'superseded')
        for private in ('reason_internal', 'note_internal', 'is_urgent', 'requested_by_id', 'history', 'PRIVATE'):
            self.assertNotIn(private, result.text)
        self.assertEqual((await self.action(ident, 'withdraw')).status_code, 403)

    async def test_read_pagination_filters_invalid_bounds_and_unavailable_roles(self):
        ident = (await self.create()).json()["id"]
        page = (await self.client.get(f"/api/v1/appointment-change-requests?appointment_id={self.ident}&kind=doctor_change&limit=1")).json()
        self.assertEqual((page["total"], len(page["items"])), (1, 1))
        page = (await self.client.get("/api/v1/appointment-change-requests?offset=1")).json()
        self.assertEqual((page["total"], page["items"]), (1, []))
        for query in ("limit=0", "limit=101", "offset=-1", "status=wrong", "kind=wrong", "appointment_id=bad"):
            self.assertEqual((await self.client.get("/api/v1/appointment-change-requests?" + query)).status_code, 422)
        await self.mutate(User, self.receptions[0], role=UserRole.admin)
        self.actor_id = self.receptions[0]
        self.assertEqual((await self.client.get(f"/api/v1/appointment-change-requests/{ident}")).status_code, 403)

    async def test_inactive_revoked_and_unapproved_actor_rechecked_after_waiting(self):
        async with self.factory() as db:
            actor = await db.get(User, self.doctors[0])
            for values in ({"is_active": False}, {"is_active": True, "security_version": 6}):
                await self.mutate(User, self.doctors[0], **values)
                with self.assertRaises(Exception) as error:
                    await AppointmentChangeService(db).create(self.ident, ChangeRequestCreate(**self.payload()), uuid4(), actor)
                self.assertEqual(error.exception.status_code, 401)
                # Rollback làm hết hạn ORM actor; nạp lại snapshot cho lượt sau.
                actor = await db.get(User, self.doctors[0])
                actor.security_version = 5
        from app.models.doctor import Doctor, ApprovalStatus
        await self.mutate(User, self.doctors[0], is_active=True, security_version=5)
        await self.mutate(Doctor, self.doctors[0], approval_status=ApprovalStatus.pending)
        self.assertEqual((await self.create()).status_code, 403)

    async def test_real_jwt_auth_missing_expired_revoked_and_locked_users(self):
        self.app.dependency_overrides.pop(get_current_user)
        endpoint = "/api/v1/appointment-change-requests"
        self.assertEqual((await self.client.get(endpoint)).status_code, 401)
        self.assertEqual((await self.client.get(endpoint, headers={"Authorization": "Bearer invalid"})).status_code, 401)
        token = create_access_token(str(self.patients[0]), "patient", 5)
        upstream = patch("app.services.dentai_client.DentAIClient.get_account_state", AsyncMock(
            return_value=SimpleNamespace(active=True, version=5, role="patient")))
        with upstream:
            headers = {"Authorization": "Bearer " + token}
            self.assertEqual((await self.client.get(endpoint, headers=headers)).status_code, 200)
            await self.mutate(User, self.patients[0], security_version=6)
            self.assertEqual((await self.client.get(endpoint, headers=headers)).status_code, 401)
            await self.mutate(User, self.patients[0], security_version=5, is_active=False)
            self.assertEqual((await self.client.get(endpoint, headers=headers)).status_code, 401)
            from jose import jwt
            from app.core.config import settings
            expired = jwt.encode({"sub": str(self.patients[0]), "sv": 5, "exp": 1},
                                 settings.SECRET_KEY, algorithm=settings.ALGORITHM)
            self.assertEqual((await self.client.get(endpoint, headers={"Authorization": "Bearer " + expired})).status_code, 401)

    async def test_database_failure_rolls_back_and_does_not_expose_internal_parameters(self):
        failure = DBAPIError("INSERT PRIVATE", {"reason": "PRIVATE"}, RuntimeError("PRIVATE"))
        with patch.object(AppointmentChangeService, "_finish", AsyncMock(side_effect=failure)):
            with self.assertLogs("app.services.appointment_change", level="WARNING") as logs:
                response = await self.create()
        self.assertEqual(response.status_code, 503, response.text)
        self.assertNotIn("PRIVATE", response.text + " ".join(logs.output))
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(ChangeRequest)), 0)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Event)), 0)
        await self.assert_unchanged()


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class ChangeRequestMigrationTests(ChangeRequestPostgresTests):
    # Chỉ chạy ca kế thừa một lần qua bộ nạp cuối file.
    async def asyncSetUp(self):
        await super().asyncSetUp()
        path = Path(__file__).parents[1] / "alembic/versions/r6b7c8d9e0f1_appointment_change_requests.py"
        spec = importlib.util.spec_from_file_location("change_request_migration", path)
        self.migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.migration)
        next_path = path.with_name("s7c8d9e0f1a2_appointment_change_proposals.py")
        next_spec = importlib.util.spec_from_file_location("change_proposal_migration", next_path)
        self.next_migration = importlib.util.module_from_spec(next_spec)
        next_spec.loader.exec_module(self.next_migration)
        expiry_path = path.with_name("t8d9e0f1a2b3_change_expiry_system_actor.py")
        expiry_spec = importlib.util.spec_from_file_location("change_expiry_migration", expiry_path)
        self.expiry_migration = importlib.util.module_from_spec(expiry_spec)
        expiry_spec.loader.exec_module(self.expiry_migration)

    async def migrate(self, conn, action):
        def run(sync):
            with Operations.context(MigrationContext.configure(sync)):
                if action == "downgrade":
                    self.expiry_migration.downgrade()
                    self.next_migration.downgrade()
                getattr(self.migration, action)()
                if action == "upgrade":
                    self.next_migration.upgrade()
                    self.expiry_migration.upgrade()
        await conn.run_sync(run)

    async def test_migration_round_trip_matches_models_and_keeps_existing_appointment(self):
        from alembic.autogenerate import compare_metadata
        from app.db.database import Base
        async with self.engine.begin() as conn:
            await self.migrate(conn, "downgrade")
            await self.migrate(conn, "upgrade")
            differences = await conn.run_sync(lambda sync: compare_metadata(MigrationContext.configure(sync), Base.metadata))
            new_tables = {"appointment_change_requests", "appointment_change_proposals", "appointment_change_decisions", "appointment_change_events"}
            self.assertFalse([d for d in differences if any(name in repr(d) for name in new_tables)], repr(differences))
            self.assertEqual(await conn.scalar(text("SELECT schedule_revision FROM appointments WHERE id=:id"), {"id": self.ident}), 2)
            await self.migrate(conn, "downgrade")
            await self.migrate(conn, "upgrade")

    async def test_migration_refuses_downgrade_when_request_or_history_exists(self):
        ident = (await self.create()).json()["id"]
        async with self.engine.begin() as conn:
            with self.assertRaisesRegex(RuntimeError, "bảo toàn"):
                await self.migrate(conn, "downgrade")
            self.assertEqual(await conn.scalar(text("SELECT count(*) FROM appointment_change_events WHERE request_id=:id"), {"id": ident}), 1)

    async def test_database_enforces_one_open_request_per_appointment(self):
        ident = (await self.create()).json()["id"]
        async with self.factory() as db:
            row = await db.get(ChangeRequest, ident)
            clone = {column.name: getattr(row, column.name) for column in ChangeRequest.__table__.columns}
            clone.update(id=uuid4(), request_key=uuid4())
            db.add(ChangeRequest(**clone))
            with self.assertRaises(IntegrityError):
                await db.commit()

    async def test_database_allows_only_one_decision_and_rejects_forged_phone_channel(self):
        ident = (await self.create()).json()["id"]
        async with self.factory() as db:
            proposal = Proposal(request_id=ident, version=1, doctor_id=self.doctors[1], scheduled_at=self.start,
                duration_minutes=30, expires_at=self.now, patient_message="Phương án mới", created_by_id=self.receptions[0])
            db.add(proposal)
            await db.commit()
            proposal_id = proposal.id
            db.add(Decision(proposal_id=proposal_id, actor_id=self.patients[0], patient_id=self.patients[0],
                            choice="approved", channel="phone", on_behalf=False))
            with self.assertRaises(IntegrityError):
                await db.commit()
            await db.rollback()
            db.add(Decision(proposal_id=proposal_id, actor_id=self.receptions[0], patient_id=self.patients[0],
                            choice="approved", channel="phone", on_behalf=True, note_internal="Đã gọi điện"))
            await db.commit()
            db.add(Decision(proposal_id=proposal_id, actor_id=self.patients[0], patient_id=self.patients[0],
                            choice="approved", channel="web", on_behalf=False))
            with self.assertRaises(IntegrityError):
                await db.commit()


def load_tests(loader, tests, pattern):
    suite = unittest.TestSuite()
    for cls in (ChangeRequestContractTests, ChangeRequestPostgresTests, ChangeRequestMigrationTests):
        for name in cls.__dict__:
            if name.startswith("test_"):
                suite.addTest(cls(name))
    return suite
