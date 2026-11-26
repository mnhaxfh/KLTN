import unittest
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException
from app.api.account_state import DoctorWorkdaysInput, doctor_workdays
from app.models.user import UserRole
from app.models.doctor import ApprovalStatus


class DoctorWorkdaysTests(unittest.IsolatedAsyncioTestCase):
    def payload(self):
        return DoctorWorkdaysInput(external_user_id='dentai_user_test', from_date=date(2026, 11, 1), to_date=date(2026, 11, 30))

    async def test_queries_only_linked_approved_doctor(self):
        db = AsyncMock()
        user = SimpleNamespace(id=uuid4(), role=UserRole.doctor, is_active=True)
        db.scalar.return_value = user
        db.get.return_value = SimpleNamespace(approval_status=ApprovalStatus.approved)
        with patch('app.api.account_state.DoctorScheduleRepository') as repository:
            repository.return_value.list_for_doctor = AsyncMock(return_value=['own-day'])
            result = await doctor_workdays(self.payload(), db)
        self.assertEqual(result, ['own-day'])
        repository.return_value.list_for_doctor.assert_awaited_once_with(user.id, date(2026, 11, 1), date(2026, 11, 30))
        sql = str(db.scalar.call_args.args[0])
        self.assertIn('external_user_id', sql)
        self.assertIn('identity_source', sql)

    async def test_locked_wrong_role_and_pending_doctors_are_rejected(self):
        for active, role, approval in ((False, UserRole.doctor, ApprovalStatus.approved), (True, UserRole.patient, ApprovalStatus.approved), (True, UserRole.doctor, ApprovalStatus.pending)):
            db = AsyncMock()
            db.scalar.return_value = SimpleNamespace(id=uuid4(), role=role, is_active=active)
            db.get.return_value = SimpleNamespace(approval_status=approval)
            with self.assertRaises(HTTPException) as error:
                await doctor_workdays(self.payload(), db)
            self.assertEqual(error.exception.status_code, 403)

    async def test_invalid_period_never_queries_database(self):
        db = AsyncMock()
        payload = self.payload().model_copy(update={'to_date': date(2027, 3, 2)})
        with self.assertRaises(HTTPException) as error:
            await doctor_workdays(payload, db)
        self.assertEqual(error.exception.status_code, 400)
        db.scalar.assert_not_awaited()


class DoctorWorkdaysSignatureTests(unittest.TestCase):
    def test_http_route_rejects_unsigned_tampered_and_expired_requests(self):
        import hashlib, hmac, json, time
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from app.api.account_state import router, settings, get_db
        app = FastAPI()
        app.include_router(router, prefix='/api/v1')
        db = AsyncMock()
        async def fake_db():
            yield db
        app.dependency_overrides[get_db] = fake_db
        secret = 'doctor-workdays-test-secret-at-least-32'
        raw = json.dumps({'external_user_id': 'dentai_user_test', 'from_date': '2026-11-01', 'to_date': '2026-11-30'}).encode()
        stamp = str(int(time.time()))
        sig = hmac.new(secret.encode(), stamp.encode()+b'.'+raw, hashlib.sha256).hexdigest()
        with patch.object(settings, 'TELEMEDICINE_WEBHOOK_SECRET', secret), TestClient(app) as client:
            for body, headers in ((raw, {}), (raw.replace(b'dentai_user_test', b'dentai_user_other'), {'X-DentAI-Timestamp': stamp, 'X-DentAI-Signature': sig}), (raw, {'X-DentAI-Timestamp': '0', 'X-DentAI-Signature': sig})):
                response = client.post('/api/v1/integrations/dentai/doctor-workdays', content=body, headers={'Content-Type': 'application/json', **headers})
                self.assertEqual(response.status_code, 401)
        db.scalar.assert_not_awaited()
