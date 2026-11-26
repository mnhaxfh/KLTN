"""Hợp đồng HTTP và nhật ký bảo vệ lý do nội bộ khi lễ tân đổi bác sĩ."""
import json
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

from fastapi import FastAPI, Request
from httpx import ASGITransport, AsyncClient

from app.api.appointment import get_appointment_service, router
from app.core.dependencies import get_current_user
from app.middleware.logging import LoggingMiddleware
from app.models.user import UserRole
from app.services.system_audit import remember_actor


class DoctorReassignmentApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api/v1")
        self.ident, self.old_doctor, self.new_doctor = uuid4(), uuid4(), uuid4()
        self.now = datetime(2035, 11, 2, 2, tzinfo=timezone.utc)
        self.start = self.now + timedelta(hours=1)
        self.actor = SimpleNamespace(id=uuid4(), role=UserRole.receptionist,
                                     security_version=5, identity_source="dentai",
                                     external_user_id="receptionist-test")
        self.app.dependency_overrides[get_current_user] = lambda: self.actor
        self.created = SimpleNamespace(id=self.ident)
        self.service = SimpleNamespace(db=object(), change_doctor=AsyncMock(return_value=self.created),
                                       get_doctor_options=AsyncMock(return_value={
            "appointment_id": self.ident, "current_doctor_id": self.old_doctor,
            "schedule_revision": 4, "scheduled_at": self.start, "duration_minutes": 30,
            "server_time": self.now, "change_deadline": self.start - timedelta(minutes=30),
            "can_change": True, "block_reason": None,
            "doctors": [{"doctor_id": self.new_doctor, "full_name": "Bác sĩ mới", "specialty": "Nha khoa"}],
        }))
        self.app.dependency_overrides[get_appointment_service] = lambda: self.service
        self.output = {
            "id": self.ident, "patient_id": uuid4(), "doctor_id": self.new_doctor,
            "slot_id": uuid4(), "twin_id": uuid4(), "chat_session_id": uuid4(),
            "scheduled_at": self.start, "created_at": self.now,
            "duration_minutes": 30, "reason": "Khám định kỳ", "status": "confirmed",
            "payment_status": "free", "cancel_reason": None, "schedule_revision": 5,
        }
        outputs = patch("app.api.appointment.appointment_outputs", AsyncMock(return_value=[self.output]))
        self.outputs = outputs.start()
        self.addCleanup(outputs.stop)
        self.client = AsyncClient(transport=ASGITransport(app=self.app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    def payload(self, **changes):
        return {"doctor_id": str(self.new_doctor), "expected_schedule_revision": 4,
                "reason": "  Bác sĩ cũ bận đột xuất  ", **changes}

    async def change(self, payload=None, ident=None):
        return await self.client.put(f"/api/v1/appointments/{ident or self.ident}/doctor",
                                     json=self.payload() if payload is None else payload)

    async def test_get_options_exposes_clock_revision_and_exact_doctor_contract(self):
        response = await self.client.get(f"/api/v1/appointments/{self.ident}/doctor-options")
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(set(data), {"appointment_id", "current_doctor_id", "current_doctor_name", "schedule_revision",
            "scheduled_at", "duration_minutes", "server_time", "change_deadline", "can_change",
            "block_reason", "doctors"})
        self.assertEqual(data["schedule_revision"], 4)
        self.assertEqual(data["server_time"], "2035-11-02T09:00:00+07:00")
        self.assertEqual(data["change_deadline"], "2035-11-02T09:30:00+07:00")
        self.assertEqual(set(data["doctors"][0]), {"doctor_id", "full_name", "specialty"})
        self.service.get_doctor_options.assert_awaited_once_with(self.ident, self.actor)

    async def test_put_trims_internal_reason_and_preserves_revision_and_actor(self):
        response = await self.change()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["id"], str(self.ident))
        self.assertEqual(response.json()["doctor_id"], str(self.new_doctor))
        self.assertEqual(response.json()["schedule_revision"], 5)
        args = self.service.change_doctor.await_args.args
        self.assertEqual((args[0], args[2]), (self.ident, self.actor))
        self.assertEqual(args[1].doctor_id, self.new_doctor)
        self.assertEqual(args[1].expected_schedule_revision, 4)
        self.assertEqual(args[1].reason, "Bác sĩ cũ bận đột xuất")
        self.outputs.assert_awaited_once_with([self.created], self.service.db, self.actor)

    async def test_both_endpoints_reject_all_non_reception_roles_and_unauthenticated(self):
        for role in (UserRole.patient, UserRole.doctor, UserRole.admin, UserRole.super_admin):
            self.actor.role = role
            with self.subTest(role=role):
                self.assertEqual((await self.change()).status_code, 403)
                self.assertEqual((await self.client.get(
                    f"/api/v1/appointments/{self.ident}/doctor-options")).status_code, 403)
        del self.app.dependency_overrides[get_current_user]
        self.assertEqual((await self.change()).status_code, 401)
        self.assertEqual((await self.client.get(
            f"/api/v1/appointments/{self.ident}/doctor-options")).status_code, 401)
        self.service.change_doctor.assert_not_awaited()
        self.service.get_doctor_options.assert_not_awaited()

    async def test_invalid_ids_revision_and_reason_are_422_without_service_call(self):
        for change in ({"doctor_id": "bad"}, {"doctor_id": None}, {"expected_schedule_revision": -1},
                       {"expected_schedule_revision": "4"}, {"expected_schedule_revision": True},
                       {"expected_schedule_revision": 1.5}, {"reason": None}, {"reason": " \t\n"},
                       {"reason": "x" * 501}):
            with self.subTest(change=change):
                response = await self.change(self.payload(**change))
                self.assertEqual(response.status_code, 422, response.text)
        for field in self.payload():
            payload = self.payload()
            del payload[field]
            self.assertEqual((await self.change(payload)).status_code, 422)
        self.assertEqual((await self.change(ident="not-a-uuid")).status_code, 422)
        self.assertEqual((await self.client.get(
            "/api/v1/appointments/not-a-uuid/doctor-options")).status_code, 422)
        self.service.change_doctor.assert_not_awaited()
        self.service.get_doctor_options.assert_not_awaited()

    async def test_client_cannot_change_patient_time_slot_status_or_cutoff(self):
        for field, value in (("patient_id", str(uuid4())), ("slot_id", str(uuid4())),
                             ("scheduled_at", self.start.isoformat()), ("duration_minutes", 60),
                             ("status", "confirmed"), ("minimum_lead_minutes", 0)):
            with self.subTest(field=field):
                response = await self.change(self.payload(**{field: value}))
                self.assertEqual(response.status_code, 422, response.text)
        self.service.change_doctor.assert_not_awaited()

    async def test_conflict_and_missing_appointment_remain_http_errors(self):
        from fastapi import HTTPException
        for status in (404, 409):
            self.service.change_doctor.side_effect = HTTPException(status, "Lịch đã thay đổi")
            self.assertEqual((await self.change()).status_code, status)
        self.outputs.assert_not_awaited()

    async def test_response_never_exposes_internal_history_or_change_reason(self):
        self.output["doctor_change_history"] = [{"reason": "private-reassignment-reason"}]
        response = await self.change()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertNotIn("doctor_change_history", response.json())
        self.assertNotIn("private-reassignment-reason", response.text)

    async def test_real_audit_middleware_records_put_action_without_request_body(self):
        self.app.add_middleware(LoggingMiddleware)
        async def current_actor(request: Request):
            remember_actor(request, self.actor)
            return self.actor
        self.app.dependency_overrides[get_current_user] = current_actor
        audit_db = AsyncMock()
        audit_db.add = Mock()
        session = Mock()
        session.return_value.__aenter__ = AsyncMock(return_value=audit_db)
        session.return_value.__aexit__ = AsyncMock(return_value=False)
        with patch("app.services.system_audit.AsyncSessionLocal", session):
            response = await self.change(self.payload(reason="private-reassignment-reason"))
        self.assertEqual(response.status_code, 200, response.text)
        audit_db.add.assert_called_once()
        row = audit_db.add.call_args.args[0]
        self.assertEqual(row.action, "appointment_doctor_change")
        self.assertEqual(row.target_id, str(self.ident))
        self.assertEqual(row.actor_id, self.actor.id)
        self.assertEqual(row.status_code, 200)
        self.assertNotIn("private-reassignment-reason", json.dumps({k: str(v) for k, v in vars(row).items()}))
        audit_db.commit.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
