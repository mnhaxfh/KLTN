"""Không cho mật khẩu Tele cũ khôi phục phiên của tài khoản dentAI."""
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException

from app.core.security import decode_access_token, hash_password
from app.core.config import settings
from app.models.user import UserRole
from app.services.auth_service import AuthService


class ManagedPasswordLoginTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        # Khi tích hợp SEC-01, bật chế độ legacy trong test để vẫn kiểm tra chốt
        # tài khoản dentAI này kể cả khi gate auth cục bộ cho phép request đi qua.
        if hasattr(settings, "TELE_LOCAL_AUTH_ENABLED"):
            policy = patch.multiple(settings, APP_ENV="test", TELE_LOCAL_AUTH_ENABLED=True)
            policy.start()
            self.addCleanup(policy.stop)

    async def test_managed_account_cannot_reauthenticate_with_old_tele_password_after_version_sync(self):
        user = SimpleNamespace(id=uuid4(), role=UserRole.patient, identity_source="dentai",
                               is_active=True, security_version=1, hashed_password=hash_password("OldPassword123!"))
        service = AuthService(AsyncMock(), SimpleNamespace(get_by_email=AsyncMock(return_value=user)), None, None)
        # Tele đã nhận version mới và tài khoản vẫn active: hash cũ vẫn phải bị chặn.
        with patch("app.services.account_state.check_linked_user", AsyncMock()) as check:
            with self.assertRaises(HTTPException) as error:
                await service.login("patient@example.test", "OldPassword123!")
        self.assertEqual(error.exception.status_code, 401)
        self.assertEqual(error.exception.detail, "Invalid credentials")
        check.assert_not_awaited()

    async def test_wrong_or_unknown_managed_credentials_do_not_reveal_identity_source(self):
        for user in (None, SimpleNamespace(identity_source="dentai")):
            service = AuthService(AsyncMock(), SimpleNamespace(get_by_email=AsyncMock(return_value=user)), None, None)
            with self.subTest(user=user), self.assertRaises(HTTPException) as error:
                await service.login("unknown@example.test", "wrong")
            self.assertEqual(error.exception.status_code, 401)
            self.assertEqual(error.exception.detail, "Invalid credentials")

    async def test_unlinked_local_patient_login_keeps_existing_behavior(self):
        user = SimpleNamespace(id=uuid4(), role=UserRole.patient, identity_source="local", is_active=True,
                               security_version=2, hashed_password=hash_password("LocalPassword123!"))
        service = AuthService(AsyncMock(), SimpleNamespace(get_by_email=AsyncMock(return_value=user)), None, None)
        token = await service.login("local@example.test", "LocalPassword123!")
        payload = decode_access_token(token)
        self.assertEqual(payload["sub"], str(user.id))
        self.assertEqual(payload["sv"], 2)
