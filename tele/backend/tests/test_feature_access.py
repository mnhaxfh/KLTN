"""Retired APIs reject authenticated callers without invoking business services."""
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import ai, admin
from app.core.config import Settings, settings
from app.core.security import create_access_token
from app.db.session import get_db
from app.models.user import UserRole


class FeatureAccessTests(unittest.TestCase):
    def setUp(self):
        # Kiểm cờ module legacy trong sandbox có auth local được bật chủ đích.
        # Chính sách SSO-only production có bộ test riêng.
        local_policy = patch.multiple(settings, APP_ENV="test", TELE_LOCAL_AUTH_ENABLED=True)
        local_policy.start()
        self.addCleanup(local_policy.stop)
        self.app = FastAPI()
        self.app.include_router(ai.router, prefix="/api/v1")
        self.app.include_router(admin.router, prefix="/api/v1")
        self.service = AsyncMock()
        self.service.doctor_repo.list_all.return_value = []
        async def db():
            session = AsyncMock()
            session.scalar.return_value = self.user.id
            return session
        self.app.dependency_overrides[get_db] = db
        self.app.dependency_overrides[ai.get_ai_service] = lambda: self.service
        self.app.dependency_overrides[admin.get_admin_service] = lambda: self.service
        self.user = SimpleNamespace(id=uuid4(), role=UserRole.patient, is_active=True,
                                    identity_source="local", security_version=1)

    def headers(self, role):
        self.user.role = role
        return {"Authorization": "Bearer " + create_access_token(str(self.user.id), role.value, security_version=1)}

    def test_retired_api_flags_default_to_disabled(self):
        self.assertIs(Settings.model_fields["TELE_LOCAL_AUTH_ENABLED"].default, False)
        self.assertIs(Settings.model_fields["TELE_LEGACY_AI_ENABLED"].default, False)
        self.assertIs(Settings.model_fields["TELE_LOCAL_ADMIN_ENABLED"].default, False)

    def test_every_legacy_ai_route_is_closed_for_authenticated_patient(self):
        ident = str(uuid4())
        calls = [
            ("POST", "/session", {"json": {"twin_id": ident}}),
            ("POST", "/message", {"json": {"session_id": ident, "content": "hello"}}),
            ("GET", "/history", {"params": {"session_id": ident}}),
            ("POST", f"/messages/{ident}/attachments", {"files": {"file": ("test.png", b"image", "image/png")}}),
            ("POST", "/upload-image", {"data": {"twin_id": ident}, "files": {"file": ("test.png", b"image", "image/png")}}),
            ("POST", f"/session/{ident}/extract", {}),
        ]
        with patch.object(settings, "TELE_LEGACY_AI_ENABLED", False), TestClient(self.app) as client, patch(
            "app.core.dependencies.UserRepository.get_by_id", AsyncMock(return_value=self.user)
        ):
            for method, path, kwargs in calls:
                with self.subTest(path=path):
                    response = client.request(method, "/api/v1/ai/chat" + path, headers=self.headers(UserRole.patient), **kwargs)
                    self.assertEqual(response.status_code, 403, response.text)
                    self.assertIn("disabled", response.json()["detail"])
        self.assertEqual(self.service.mock_calls, [])

    def test_admin_writes_closed_but_receptionist_can_read_doctors(self):
        with patch.object(settings, "TELE_LOCAL_ADMIN_ENABLED", False), TestClient(self.app) as client, patch(
            "app.core.dependencies.UserRepository.get_by_id", AsyncMock(return_value=self.user)
        ):
            for role in (UserRole.admin, UserRole.super_admin):
                headers = self.headers(role)
                self.assertEqual(client.put(f"/api/v1/admin/doctors/{uuid4()}/approve", headers=headers).status_code, 403)
                self.assertEqual(client.post("/api/v1/admin/receptionists", headers=headers,
                    json={"email": "test@example.com", "password": "testpassword", "full_name": "Test"}).status_code, 403)
            response = client.get("/api/v1/admin/doctors", headers=self.headers(UserRole.receptionist))
            self.assertEqual(response.status_code, 200, response.text)
            for role in (UserRole.doctor, UserRole.patient):
                self.assertEqual(client.get("/api/v1/admin/doctors", headers=self.headers(role)).status_code, 403)
        self.service.approve_doctor.assert_not_awaited()
        self.service.create_receptionist.assert_not_awaited()
        self.service.doctor_repo.list_all.assert_awaited_once_with(None)

    def test_opt_in_does_not_bypass_authentication_or_role_checks(self):
        with patch.object(settings, "TELE_LEGACY_AI_ENABLED", True), patch.object(
            settings, "TELE_LOCAL_ADMIN_ENABLED", True
        ), TestClient(self.app) as client, patch("app.core.dependencies.UserRepository.get_by_id", AsyncMock(return_value=self.user)):
            self.assertEqual(client.get("/api/v1/ai/chat/history", params={"session_id": str(uuid4())}).status_code, 401)
            self.assertEqual(client.get("/api/v1/ai/chat/history", params={"session_id": str(uuid4())}, headers=self.headers(UserRole.doctor)).status_code, 403)
            ident = str(uuid4())
            self.service.get_history.return_value = []
            self.assertEqual(client.get("/api/v1/ai/chat/history", params={"session_id": ident}, headers=self.headers(UserRole.patient)).status_code, 200)
            self.assertEqual(client.put(f"/api/v1/admin/doctors/{uuid4()}/approve", headers=self.headers(UserRole.receptionist)).status_code, 403)
            self.service.approve_doctor.return_value = {"ok": True}
            response = client.put(f"/api/v1/admin/doctors/{uuid4()}/approve", headers=self.headers(UserRole.admin))
            self.assertEqual(response.status_code, 200, response.text)
        self.service.approve_doctor.assert_awaited_once()
        self.service.get_history.assert_awaited_once()

    def test_scheduling_email_is_only_returned_to_authorized_staff(self):
        doctor_id = uuid4()
        self.service.doctor_repo.list_all.return_value = [SimpleNamespace(
            doctor_id=doctor_id, full_name='Directory Doctor', specialty='Dentistry',
            experience_years=1, approval_status='approved', created_at=datetime.now(timezone.utc))]
        db = AsyncMock()
        db.execute.return_value = Mock()
        db.execute.return_value.scalars.return_value = [SimpleNamespace(
            id=doctor_id, identity_source='local', email='doctor@example.test')]
        self.app.dependency_overrides[get_db] = lambda: db
        with TestClient(self.app) as client, patch('app.core.dependencies.UserRepository.get_by_id', AsyncMock(return_value=self.user)):
            response = client.get('/api/v1/admin/doctors?approval_status=approved', headers=self.headers(UserRole.receptionist))
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()[0]['email'], 'doctor@example.test')
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
            for role in (UserRole.patient, UserRole.doctor):
                self.assertEqual(client.get('/api/v1/admin/doctors', headers=self.headers(role)).status_code, 403)
            self.assertEqual(client.get('/api/v1/admin/doctors').status_code, 401)
