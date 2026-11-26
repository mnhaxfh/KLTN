"""ĐC-03: khả năng gửi và tóm tắt yêu cầu đúng quyền/snapshot cho giao diện."""
import os
import unittest
from app.models.appointment import Appointment
from app.models.medical_record import MedicalRecord
from app.models.user import User
from app.models.video_call_log import VideoCallLog
from app.repositories.appointment_repository import AppointmentRepository
from app.schemas.appointment_change import ChangeRequestAction
from app.services.appointment_change import AppointmentChangeService
from app.services.appointment_metadata import appointment_outputs
from tests import test_appointment_change_proposals as fixtures


@unittest.skipUnless(os.getenv('ACCOUNT_LOCK_TEST_DATABASE_URL'), 'Cần PostgreSQL kiểm thử riêng')
class DoctorChangeProjectionTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixtures.ChangeProposalPostgresTests.asyncSetUp
    drop_schema = fixtures.ChangeProposalPostgresTests.drop_schema
    mutate = fixtures.ChangeProposalPostgresTests.mutate
    new_request = fixtures.ChangeProposalPostgresTests.new_request

    async def output(self, actor=None):
        async with self.factory() as db:
            row = await AppointmentRepository(db).get(self.ident)
            return (await appointment_outputs([row], db, await db.get(User, actor or self.doctors[0])))[0]

    async def test_create_withdraw_updates_projection_without_exposing_internal_text(self):
        self.assertTrue((await self.output()).can_request_change)
        request = await self.new_request()
        output = await self.output()
        self.assertFalse(output.can_request_change)
        self.assertEqual(str(output.active_change_request.id), str(request.id))
        self.assertNotIn('NỘI BỘ', str(output.model_dump()))
        async with self.factory() as db:
            await AppointmentChangeService(db).act(request.id, 'withdrawn', ChangeRequestAction(expected_request_version=0),
                                                   await db.get(User, self.doctors[0]))
        output = await self.output()
        self.assertTrue(output.can_request_change)
        self.assertIsNone(output.active_change_request)

    async def test_other_roles_and_patient_receive_only_their_allowed_summary(self):
        await self.new_request(actor=self.receptions[0])
        self.assertIsNotNone((await self.output()).active_change_request)
        own_patient = await self.output(self.patients[0])
        self.assertFalse(own_patient.can_request_change)
        self.assertIsNotNone(own_patient.active_change_request)
        self.assertNotIn('NỘI BỘ', str(own_patient.model_dump()))
        for actor in (self.patients[1], self.receptions[0], self.doctors[1]):
            output = await self.output(actor)
            self.assertFalse(output.can_request_change)
            self.assertIsNone(output.active_change_request)

    async def test_stale_revision_does_not_hide_new_request_action(self):
        await self.new_request()
        await self.mutate(Appointment, self.ident, schedule_revision=3)
        output = await self.output()
        self.assertTrue(output.can_request_change)
        self.assertIsNone(output.active_change_request)

    async def test_any_call_and_soft_deleted_clinical_record_block_request_action(self):
        async with self.factory() as db:
            log = VideoCallLog(appointment_id=self.ident, room_id='legacy', schedule_revision=0)
            db.add(log)
            await db.commit()
            log_id = log.id
        self.assertFalse((await self.output()).can_request_change)
        async with self.factory() as db:
            await db.delete(await db.get(VideoCallLog, log_id))
            record = await db.get(MedicalRecord, self.record_id)
            record.doctor_id, record.deleted_at = self.doctors[0], self.now
            await db.commit()
        self.assertFalse((await self.output()).can_request_change)
