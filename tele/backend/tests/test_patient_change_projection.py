"""ĐC-05: chiếu phương án cho đúng bệnh nhân, không lộ dữ liệu nội bộ."""
import os
import unittest
from datetime import timedelta
from unittest.mock import patch
from sqlalchemy import func, select
from app.models.appointment import Appointment
from app.models.appointment_change import AppointmentChangeProposal as Proposal, AppointmentChangeRequest as Request
from app.models.user import User
from app.repositories.appointment_repository import AppointmentRepository
from app.schemas.appointment_change_proposal import ProviderCancel
from app.services.appointment_metadata import appointment_outputs
from app.utils.datetime import as_utc_datetime
from tests import test_appointment_change_proposals as fixtures


@unittest.skipUnless(os.getenv('ACCOUNT_LOCK_TEST_DATABASE_URL'), 'Cần PostgreSQL kiểm thử riêng')
class PatientChangeProjectionTests(unittest.IsolatedAsyncioTestCase):
    drop_schema = fixtures.ChangeProposalPostgresTests.drop_schema
    mutate = fixtures.ChangeProposalPostgresTests.mutate
    new_request = fixtures.ChangeProposalPostgresTests.new_request
    call = fixtures.ChangeProposalPostgresTests.call
    make = fixtures.ChangeProposalPostgresTests.make
    decide = fixtures.ChangeProposalPostgresTests.decide
    counts = fixtures.ChangeProposalPostgresTests.counts
    assert_original = fixtures.ChangeProposalPostgresTests.assert_original

    async def asyncSetUp(self):
        await fixtures.ChangeProposalPostgresTests.asyncSetUp(self)
        clock = patch('app.services.appointment_attendance.call_join_now', side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)

    async def output(self, actor=None):
        async with self.factory() as db:
            appointment = await AppointmentRepository(db).get(self.ident)
            return (await appointment_outputs([appointment], db, await db.get(User, actor or self.patients[0])))[0]

    async def test_waiting_and_receipt_summaries_are_private_and_do_not_mutate_booking(self):
        req = await self.new_request()
        out = await self.output()
        self.assertEqual(out.active_change_request.id, req.id)
        self.assertIsNone(out.latest_change_proposal)
        prop = await self.make(request=req)
        counts = await self.counts()
        for _ in range(2):
            out = await self.output()
            self.assertEqual(out.latest_change_proposal.id, prop.id)
            self.assertEqual(out.latest_change_proposal.status, 'awaiting_patient')
            self.assertFalse(out.can_request_change)
            for private in ('NỘI BỘ', 'reason_internal', 'received_by_id', 'contact_last_four', 'note_internal'):
                self.assertNotIn(private, str(out.model_dump()))
        self.assertEqual(await self.counts(), counts)
        await self.assert_original()

    async def test_other_patient_reception_and_doctor_cannot_receive_patient_proposal_summary(self):
        await self.make()
        for actor in (self.patients[1], self.receptions[0], self.doctors[0], self.doctors[1]):
            self.assertIsNone((await self.output(actor)).latest_change_proposal)
        self.assertIsNotNone((await self.output()).latest_change_proposal)

    async def test_expiry_exact_boundary_and_stale_revision_have_effective_status(self):
        p = await self.make()
        self.now = as_utc_datetime(p.expires_at)
        self.assertEqual((await self.output()).latest_change_proposal.status, 'awaiting_patient')
        self.now += timedelta(microseconds=1)
        self.assertEqual((await self.output()).latest_change_proposal.status, 'expired')
        await self.mutate(Appointment, self.ident, schedule_revision=3)
        out = await self.output()
        self.assertEqual(out.latest_change_proposal.status, 'superseded')
        self.assertIsNone(out.active_change_request)

    async def test_phone_receipt_remains_discoverable_after_request_resolves(self):
        p = await self.make()
        await self.decide(p, phone=True)
        out = await self.output()
        self.assertIsNone(out.active_change_request)
        self.assertEqual(out.latest_change_proposal.status, 'applied')
        self.assertEqual(out.schedule_revision, 3)
        self.actor_id = self.patients[0]
        result = await self.client.get(f'/api/v1/appointment-change-proposals/{p.id}')
        self.assertEqual(result.status_code, 200, result.text)
        receipt = result.json()['decision']
        self.assertEqual((receipt['channel'], receipt['on_behalf']), ('phone', True))
        for private in ('0912345678', 'note_internal', 'contact_last_four', 'NỘI BỘ'):
            self.assertNotIn(private, result.text)

    async def test_latest_version_wins_and_provider_cancel_preserves_history(self):
        first = await self.make()
        second = await self.make(request=await self.new_request_reuse(first.request_id), version=1)
        self.assertEqual((await self.output()).latest_change_proposal.id, second.id)
        await self.call('provider_cancel', self.ident, ProviderCancel(
            expected_schedule_revision=2, reason='Cơ sở không thể tiếp nhận'))
        out = await self.output()
        self.assertEqual(out.latest_change_proposal.status, 'superseded')
        self.assertIsNone(out.active_change_request)
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(Proposal)), 2)

    async def new_request_reuse(self, ident):
        async with self.factory() as db:
            return await db.get(Request, ident)
