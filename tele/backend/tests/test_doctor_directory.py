import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

from fastapi import HTTPException
import httpx

from app.services.doctor_directory import doctor_directory_outputs
from app.services.dentai_client import DentAIClient


class DoctorDirectoryOutputTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.uid = uuid4()
        self.doctor = SimpleNamespace(doctor_id=self.uid, full_name='Nguyễn Văn A',
            specialty='Dentistry', experience_years=3, approval_status='approved',
            created_at=datetime.now(timezone.utc))
        self.user = SimpleNamespace(id=self.uid, identity_source='dentai',
            external_user_id='dent-user-a', email='dent-user-a@dentai.local')
        self.db = AsyncMock()
        self.db.execute.return_value = Mock()
        self.db.execute.return_value.scalars.return_value = [self.user]

    async def test_linked_doctor_uses_original_email_without_mutating_login(self):
        with patch.object(DentAIClient, 'get_doctor_emails', AsyncMock(return_value={'dent-user-a': 'actual@example.test'})) as upstream:
            result = await doctor_directory_outputs([self.doctor], self.db)
        upstream.assert_awaited_once_with(['dent-user-a'])
        self.assertEqual(result[0].email, 'actual@example.test')
        self.assertEqual(result[0].doctor_id, self.uid)
        self.assertEqual(self.user.email, 'dent-user-a@dentai.local')
        self.db.commit.assert_not_awaited()

    async def test_local_doctor_uses_own_email_without_upstream_request(self):
        self.user.identity_source = 'local'
        self.user.email = 'local@example.test'
        with patch.object(DentAIClient, 'get_doctor_emails', AsyncMock()) as upstream:
            result = await doctor_directory_outputs([self.doctor], self.db)
        upstream.assert_not_awaited()
        self.assertEqual(result[0].email, 'local@example.test')

    async def test_upstream_outage_or_missing_identity_never_uses_synthetic_email(self):
        for behavior in ({'side_effect': HTTPException(503, 'offline')}, {'return_value': {}}):
            with patch.object(DentAIClient, 'get_doctor_emails', AsyncMock(**behavior)):
                result = await doctor_directory_outputs([self.doctor], self.db)
            self.assertIsNone(result[0].email)
            self.assertEqual(result[0].full_name, self.doctor.full_name)

    async def test_large_directory_is_batched_at_100_ids(self):
        docs, users = [], []
        for index in range(201):
            uid = uuid4()
            docs.append(SimpleNamespace(**{**vars(self.doctor), 'doctor_id': uid}))
            users.append(SimpleNamespace(id=uid, identity_source='dentai', external_user_id=f'external-{index}', email='synthetic@dentai.local'))
        self.db.execute.return_value.scalars.return_value = users
        async def fetch(ids):
            self.assertLessEqual(len(ids), 100)
            return {ident: f'{ident}@example.test' for ident in ids}
        with patch.object(DentAIClient, 'get_doctor_emails', AsyncMock(side_effect=fetch)) as upstream:
            result = await doctor_directory_outputs(docs, self.db)
        self.assertEqual(upstream.await_count, 3)
        self.assertEqual(len(result), 201)
        self.assertTrue(all(row.email for row in result))

    async def test_client_uses_service_auth_and_rejects_unrequested_identity(self):
        original_client = httpx.AsyncClient
        seen = []
        def respond(request):
            seen.append(request)
            return httpx.Response(200, json={'emails': {'different-user': 'other@example.test'}})
        transport = httpx.MockTransport(respond)
        with patch('app.services.dentai_client.httpx.AsyncClient',
                   side_effect=lambda **kwargs: original_client(transport=transport, **kwargs)):
            with self.assertRaises(HTTPException) as error:
                await DentAIClient('http://dentai.test', 'service-test-token').get_doctor_emails(['dent-user-a'])
        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(seen[0].url.path, '/api/v1/integrations/telemedicine/sync/doctor-directory/')
        self.assertEqual(seen[0].headers['Authorization'], 'Bearer service-test-token')


if __name__ == '__main__':
    unittest.main()
