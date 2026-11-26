"""PROFILE-01: cùng hồ sơ đã xác thực qua /me và renew, đủ bốn role Tele."""
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException

from app.api.auth import router as auth_router
from app.api.browser_sessions import router as session_router
from app.core.config import settings
from app.core.security import create_access_token
from app.db.session import get_db
from app.models.doctor import ApprovalStatus
from app.models.user import UserRole
from app.services.dentai_client import AccountStateResponse, BrowserSessionState


class DisplayProfileTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.sid, self.uid = uuid4(), uuid4()
        self.db = AsyncMock()
        self.profile = SimpleNamespace(full_name="Tên Tele cũ", approval_status=ApprovalStatus.approved)
        self.db.get.return_value = self.profile
        self.app = FastAPI()
        self.app.include_router(auth_router)
        self.app.include_router(session_router)
        self.app.dependency_overrides[get_db] = lambda: self.db

    def authority(self, role, **profile):
        return BrowserSessionState(session_id=self.sid, external_user_id="dentai_user_profile_test",
                                   security_version=2, role=role.value, server_time="2030-01-01T00:00:00Z",
                                   expires_at="2030-01-01T06:00:00Z", **profile)

    async def request(self, role, *, renew=False, display=None, source_error=None):
        user = SimpleNamespace(id=self.uid, email="dentai_user_profile_test@dentai.local", role=role,
                               identity_source="dentai", external_user_id="dentai_user_profile_test",
                               security_version=2, is_active=True)
        self.db.scalar.return_value = user
        state = self.authority(role, **(display or {}))
        with (patch.object(settings, "UNIFIED_SESSIONS_ENABLED", True),
              patch("app.core.dependencies.UserRepository.get_by_id", AsyncMock(return_value=user)),
              patch("app.core.dependencies.DentAIClient") as auth_client,
              patch("app.core.dependencies.require_eligible_doctor", AsyncMock()),
              patch("app.api.browser_sessions.DentAIClient") as renew_client,
              patch("app.api.browser_sessions.require_eligible_doctor", AsyncMock()),
              patch("app.services.display_profile.PatientRepository.get_by_id", AsyncMock(return_value=self.profile)),
              patch("app.services.display_profile.DoctorRepository.get_by_id", AsyncMock(return_value=self.profile))):
            for client in (auth_client.return_value, renew_client.return_value):
                client.get_session_state = AsyncMock(return_value=state, side_effect=source_error)
                client.exchange_session_grant = AsyncMock(return_value=state)
                client.get_account_state = AsyncMock(return_value=AccountStateResponse(
                    external_user_id=user.external_user_id, version=2, active=True, role=role.value))
            async with httpx.AsyncClient(transport=httpx.ASGITransport(self.app), base_url="http://tele.test") as client:
                if renew:
                    response = await client.post("/auth/session/renew", json={"grant": "profile-test-" * 4,
                        "session_id": str(self.sid), "audience": "patient" if role == UserRole.patient else "staff"})
                else:
                    token = create_access_token(str(user.id), role.value, 2, session_id=str(self.sid))
                    response = await client.get("/auth/me?display_name=Client%20forgery", headers={"Authorization": "Bearer " + token})
                    auth_client.return_value.get_session_state.assert_awaited_once()
            return response

    async def test_me_and_renew_return_current_dentai_profile_for_every_tele_role(self):
        for role in (UserRole.admin, UserRole.receptionist, UserRole.doctor, UserRole.patient):
            for renew in (False, True):
                with self.subTest(role=role, renew=renew):
                    response = await self.request(role, renew=renew, display={
                        "display_name": "Nguyễn Minh", "display_email": "minh@example.test"})
                    self.assertEqual(response.status_code, 200, response.text)
                    body = response.json()["user"] if renew else response.json()
                    self.assertEqual((body["full_name"], body["display_email"]), ("Nguyễn Minh", "minh@example.test"))
                    self.assertEqual(body["email"], "dentai_user_profile_test@dentai.local")
                    self.assertEqual(body["id"], str(self.uid))
                    self.assertEqual(body["approval_status"], "approved" if role == UserRole.doctor else None)

    async def test_profile_changes_are_visible_without_new_sso(self):
        for name, email in (("Tên đầu", "first@example.test"), ("Tên mới", "next@example.test")):
            response = await self.request(UserRole.admin, renew=True, display={"display_name": name, "display_email": email})
            self.assertEqual(response.json()["user"]["full_name"], name)
            self.assertEqual(response.json()["user"]["display_email"], email)

    async def test_old_dentai_runtime_fields_remain_optional_and_receptionist_has_local_name(self):
        for role in (UserRole.admin, UserRole.receptionist, UserRole.doctor, UserRole.patient):
            response = await self.request(role)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["full_name"], None if role == UserRole.admin else "Tên Tele cũ")
            self.assertIsNone(response.json()["display_email"])

    async def test_unavailable_authority_stays_503_and_revocation_stays_401(self):
        for status in (503, 401):
            response = await self.request(UserRole.admin, source_error=HTTPException(status, "test"))
            self.assertEqual(response.status_code, status)
            self.assertNotIn("full_name", response.json())
