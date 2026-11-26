import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException

from app.api.browser_sessions import router, renew_session, SessionRenewRequest
from app.api.sso import sso_consume, SSOConsumeRequest
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.core.security import create_access_token, decode_access_token
from app.models.user import UserRole
from app.services.dentai_client import BrowserSessionState, DentAIClient, SsoExchangeResponse
from app.services.browser_sessions import check_call_sessions, _last_call_touch


def state(sid, **changes):
    return BrowserSessionState(session_id=sid, external_user_id="dentai_user_session_test", security_version=2,
                               role="patient", expires_at="2030-01-01T06:00:00Z", server_time="2030-01-01T00:00:00Z", **changes)


class TeleBrowserSessionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.flag = patch.object(settings, "UNIFIED_SESSIONS_ENABLED", True); self.flag.start(); self.addCleanup(self.flag.stop)
        self.sid = uuid4()
        self.user = SimpleNamespace(id=uuid4(), identity_source="dentai", external_user_id="dentai_user_session_test",
                                     email="dentai_user_session_test@dentai.local",
                                     role=UserRole.patient, is_active=True, security_version=2)
        profile = patch("app.services.display_profile.PatientRepository.get_by_id", AsyncMock(return_value=None))
        profile.start(); self.addCleanup(profile.stop)
        self.payload = SessionRenewRequest(grant="test-grant-" * 5, session_id=self.sid, audience="patient")
        self.db = AsyncMock(); self.db.scalar.return_value = self.user

    async def test_valid_one_time_grant_issues_linked_token(self):
        authority = state(self.sid)
        with patch("app.api.browser_sessions.DentAIClient") as factory:
            client = factory.return_value
            client.exchange_session_grant = AsyncMock(return_value=authority)
            client.get_session_state = AsyncMock(return_value=authority)
            result = await renew_session(self.payload, self.db)
        claims = decode_access_token(result.access_token)
        self.assertEqual((claims["sub"], claims["sid"], claims["sv"]), (str(self.user.id), str(self.sid), 2))
        self.assertAlmostEqual(claims["exp"] - time.time(), settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60, delta=2)
        self.assertEqual(result.user_id, self.user.id)

    async def test_replay_revoked_grant_and_service_failure_do_not_mint_token(self):
        for code in (401, 403, 503):
            with patch("app.api.browser_sessions.DentAIClient") as factory, patch("app.api.browser_sessions.create_access_token") as mint:
                factory.return_value.exchange_session_grant = AsyncMock(side_effect=HTTPException(code, "test"))
                with self.assertRaises(HTTPException) as error: await renew_session(self.payload, self.db)
                self.assertEqual(error.exception.status_code, code)
                mint.assert_not_called()

    async def test_wrong_local_role_version_or_inactive_user_cannot_refresh(self):
        for field, value in (("role", UserRole.doctor), ("security_version", 3), ("is_active", False)):
            original = getattr(self.user, field); setattr(self.user, field, value)
            with patch("app.api.browser_sessions.DentAIClient") as factory, patch("app.api.browser_sessions.create_access_token") as mint:
                factory.return_value.exchange_session_grant = AsyncMock(return_value=state(self.sid))
                with self.assertRaises(HTTPException): await renew_session(self.payload, self.db)
                mint.assert_not_called()
            setattr(self.user, field, original)

    async def test_jwt_alone_is_not_refresh_authority(self):
        app = FastAPI(); app.include_router(router)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://tele.test") as client:
            for token in ("expired-token", create_access_token(str(self.user.id), "patient", 2)):
                r = await client.post("/auth/session/renew", json={}, headers={"Authorization": "Bearer " + token})
                self.assertEqual(r.status_code, 422)

    async def test_legacy_access_is_rejected_when_enabled(self):
        with patch("app.core.dependencies.UserRepository.get_by_id", AsyncMock(return_value=self.user)):
            with self.assertRaises(HTTPException) as error:
                await get_current_user(create_access_token(str(self.user.id), "patient", 2), self.db)
        self.assertEqual(error.exception.status_code, 401)

    async def test_required_gate_keeps_legacy_rejected_during_rollback(self):
        with patch.multiple(settings, UNIFIED_SESSIONS_ENABLED=False, UNIFIED_SESSIONS_REQUIRED=True), patch(
                "app.core.dependencies.UserRepository.get_by_id", AsyncMock(return_value=self.user)):
            with self.assertRaises(HTTPException) as error:
                await get_current_user(create_access_token(str(self.user.id), "patient", 2), self.db)
        self.assertEqual(error.exception.status_code, 401)

    async def test_legacy_sso_response_cannot_bypass_cutover(self):
        legacy = SsoExchangeResponse(session_subject={"external_user_id": self.user.external_user_id, "display_name": "Demo", "role": "patient"},
                                     purpose="booking", expires_at="2030-01-01T00:00:00Z")
        with patch("app.api.sso.DentAIClient") as factory:
            factory.return_value.exchange_sso_ticket = AsyncMock(return_value=legacy)
            with self.assertRaises(HTTPException) as error:
                await sso_consume(SSOConsumeRequest(ticket="test"), self.db)
        self.assertEqual(error.exception.status_code, 401)
        self.db.execute.assert_not_called()

    async def test_linked_access_still_checks_revocation_with_feature_disabled(self):
        token = create_access_token(str(self.user.id), "patient", 2, session_id=str(self.sid))
        for enabled in (True, False):
            with patch.object(settings, "UNIFIED_SESSIONS_ENABLED", enabled), patch(
                "app.core.dependencies.UserRepository.get_by_id", AsyncMock(return_value=self.user)), patch.object(
                DentAIClient, "get_session_state", AsyncMock(side_effect=HTTPException(401, "revoked"))):
                with self.assertRaises(HTTPException): await get_current_user(token, self.db)

    async def test_session_client_rejects_other_subject_and_network_is_503(self):
        body = state(self.sid).model_dump(mode="json")
        body["external_user_id"] = "another-user"
        fake = AsyncMock(); fake.__aenter__.return_value = fake
        fake.post.return_value = httpx.Response(200, json=body, request=httpx.Request("POST", "http://dentai.test"))
        with patch("app.services.dentai_client.httpx.AsyncClient", return_value=fake):
            with self.assertRaises(HTTPException) as error:
                await DentAIClient().get_session_state(str(self.sid), self.user.external_user_id, 2, "patient")
            self.assertEqual(error.exception.status_code, 401)
            fake.post.side_effect = httpx.ConnectError("test")
            with self.assertRaises(HTTPException) as error:
                await DentAIClient().get_session_state(str(self.sid), self.user.external_user_id, 2, "patient")
            self.assertEqual(error.exception.status_code, 503)

    async def test_sso_session_errors_are_distinct_from_service_credential_errors(self):
        fake = AsyncMock(); fake.__aenter__.return_value = fake
        with patch("app.services.dentai_client.httpx.AsyncClient", return_value=fake):
            for status, code, expected in ((401, "session_invalid", 401), (403, "wrong_audience", 403), (401, "other", 502)):
                fake.post.return_value = httpx.Response(status, json={"code": code}, request=httpx.Request("POST", "http://dentai.test"))
                with self.assertRaises(HTTPException) as error:
                    await DentAIClient().exchange_sso_ticket("test-ticket", audience="patient")
                self.assertEqual(error.exception.status_code, expected)

    async def test_all_session_operations_distinguish_service_auth_from_session_errors(self):
        fake = AsyncMock(); fake.__aenter__.return_value = fake
        common = [(401, "service_auth_invalid", 503), (403, "service_scope_denied", 503),
                  (401, None, 503), (401, {"code": "session_revoked"}, 503),
                  (403, None, 503), (401, "session_expired", 401),
                  (401, "session_revoked", 401), (500, None, 503)]
        with patch("app.services.dentai_client.httpx.AsyncClient", return_value=fake):
            for operation in ("exchange", "state", "activity"):
                cases = [*common, (401, "session_grant_invalid", 401 if operation == "exchange" else 503),
                         (403, "session_audience_invalid", 403 if operation == "exchange" else 503)]
                for status, code, expected in cases:
                    with self.subTest(operation=operation, status=status, code=code):
                        fake.post.return_value = httpx.Response(status, json={"code": code}, request=httpx.Request("POST", "http://dentai.test"))
                        with self.assertRaises(HTTPException) as error:
                            await DentAIClient()._session_request(operation, {"session_id": str(self.sid)})
                        self.assertEqual(error.exception.status_code, expected)
                        if expected == 401 and operation == "exchange":
                            self.assertEqual(error.exception.detail["code"], "session_grant_invalid")
                            self.assertNotIn("session_id", error.exception.detail)
                        elif expected == 401:
                            self.assertEqual(error.exception.detail["code"], code)
                            self.assertEqual(error.exception.detail["session_id"], str(self.sid))

    async def test_me_reports_terminal_sid_only_after_signed_jwt_verification(self):
        from app.api.auth import router as auth_router
        from app.db.session import get_db

        app = FastAPI()
        app.include_router(auth_router)
        app.dependency_overrides[get_db] = lambda: self.db
        fake = AsyncMock()
        fake.__aenter__.return_value = fake
        fake.post.return_value = httpx.Response(401, json={"code": "session_revoked"})
        token = create_access_token(str(self.user.id), "patient", 2, session_id=str(self.sid))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://tele.test") as client:
            with patch("app.core.dependencies.UserRepository.get_by_id", AsyncMock(return_value=self.user)), patch(
                    "app.services.dentai_client.httpx.AsyncClient", return_value=fake):
                unknown = await client.get("/auth/me", headers={"Authorization": "Bearer bad-token"})
                self.assertEqual(unknown.status_code, 401)
                self.assertIsInstance(unknown.json()["detail"], str)
                fake.post.assert_not_awaited()

                revoked = await client.get("/auth/me", headers={"Authorization": "Bearer " + token})
                self.assertEqual(revoked.status_code, 401)
                self.assertEqual(revoked.json()["detail"]["code"], "session_revoked")
                self.assertEqual(revoked.json()["detail"]["session_id"], str(self.sid))

    async def test_late_logout_during_exchange_does_not_mint_token(self):
        with patch("app.api.browser_sessions.DentAIClient") as factory, patch("app.api.browser_sessions.create_access_token") as mint:
            factory.return_value.exchange_session_grant = AsyncMock(return_value=state(self.sid))
            factory.return_value.get_session_state = AsyncMock(side_effect=HTTPException(401, "revoked"))
            with self.assertRaises(HTTPException): await renew_session(self.payload, self.db)
            mint.assert_not_called()

    async def test_call_counts_activity_only_for_observed_participant_and_exact_session(self):
        _last_call_touch.clear()
        log = SimpleNamespace(room_id="demo-room", doctor_user_id=uuid4(), patient_user_id=self.user.id,
                              doctor_login_session_id=None, patient_login_session_id=self.sid)
        with patch('app.services.browser_sessions.room_participants', AsyncMock(return_value=set())), patch(
                'app.services.browser_sessions.DentAIClient') as factory:
            factory.return_value.get_session_state = AsyncMock(return_value=state(self.sid))
            factory.return_value.touch_call_session = AsyncMock(return_value=state(self.sid))
            self.assertIsNone(await check_call_sessions(log, {self.user.id: self.user}))
            factory.return_value.touch_call_session.assert_not_awaited()
        with patch('app.services.browser_sessions.room_participants', AsyncMock(return_value={'patient:' + str(self.user.id)})), patch(
                'app.services.browser_sessions.DentAIClient') as factory:
            factory.return_value.get_session_state = AsyncMock(return_value=state(self.sid))
            factory.return_value.touch_call_session = AsyncMock(return_value=state(self.sid))
            self.assertIsNone(await check_call_sessions(log, {self.user.id: self.user}))
            self.assertIsNone(await check_call_sessions(log, {self.user.id: self.user}))
            factory.return_value.touch_call_session.assert_awaited_once_with(str(self.sid), self.user.external_user_id, 2, 'patient')

    async def test_revoked_call_session_closes_only_room_linked_to_that_session(self):
        log = SimpleNamespace(room_id="demo-room", doctor_user_id=uuid4(), patient_user_id=self.user.id,
                              doctor_login_session_id=None, patient_login_session_id=self.sid)
        other_sid = uuid4()
        async def authority(sid, *args):
            if sid == str(self.sid): raise HTTPException(401, 'revoked')
            return state(other_sid)
        with patch('app.services.browser_sessions.room_participants', AsyncMock(return_value=set())), patch(
                'app.services.browser_sessions.DentAIClient') as factory:
            factory.return_value.get_session_state = AsyncMock(side_effect=authority)
            self.assertEqual(await check_call_sessions(log, {self.user.id: self.user}), 'login_session_revoked')
            log.patient_login_session_id = other_sid
            self.assertIsNone(await check_call_sessions(log, {self.user.id: self.user}))

    async def test_call_service_outage_fails_closed_and_legacy_call_rejected_when_enabled(self):
        log = SimpleNamespace(room_id="demo-room", doctor_user_id=uuid4(), patient_user_id=self.user.id,
                              doctor_login_session_id=None, patient_login_session_id=None)
        with patch('app.services.browser_sessions.room_participants', AsyncMock(return_value={'patient:' + str(self.user.id)})):
            self.assertEqual(await check_call_sessions(log, {self.user.id: self.user}), 'login_session_missing')
        with patch('app.services.browser_sessions.room_participants', AsyncMock(side_effect=TimeoutError())):
            self.assertEqual(await check_call_sessions(log, {self.user.id: self.user}), 'session_verification_unavailable')
        log.patient_login_session_id = self.sid
        with patch('app.services.browser_sessions.room_participants', AsyncMock(return_value=set())), patch(
                'app.services.browser_sessions.DentAIClient') as factory:
            factory.return_value.get_session_state = AsyncMock(side_effect=HTTPException(503, "service unavailable"))
            self.assertEqual(await check_call_sessions(log, {self.user.id: self.user}), 'session_verification_unavailable')
