"""ĐC-04: gợi ý đúng bác sĩ/giờ/hạn cho lễ tân, không giữ chỗ hoặc lộ liên hệ."""
import os
import unittest
from datetime import timedelta
from uuid import uuid4
from app.models.appointment import Appointment
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.medical_record import MedicalRecord
from app.models.user import User
from app.services.appointment_change_proposal import AppointmentChangeProposalService
from app.utils.datetime import as_utc_datetime
from tests import test_appointment_change_proposals as fixtures


@unittest.skipUnless(os.getenv('ACCOUNT_LOCK_TEST_DATABASE_URL'), 'Cần PostgreSQL kiểm thử riêng')
class ReceptionOptionsTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixtures.ChangeProposalPostgresTests.asyncSetUp
    drop_schema = fixtures.ChangeProposalPostgresTests.drop_schema
    mutate = fixtures.ChangeProposalPostgresTests.mutate

    async def options(self):
        async with self.factory() as db:
            return await AppointmentChangeProposalService(db).options(
                self.ident, self.start.date(), await db.get(User, self.receptions[0]))

    async def test_same_time_still_available_between_sixty_and_thirty_minutes_without_reserving(self):
        self.now = as_utc_datetime(self.start) - timedelta(minutes=45)
        out = await self.options()
        self.assertEqual(len(out.options), 3)
        self.assertEqual(out.schedule_revision, 2)
        self.assertTrue(all(as_utc_datetime(o.expires_at) == as_utc_datetime(self.start) - timedelta(minutes=30) for o in out.options))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, self.slots[1])).status, 'AVAILABLE')
            self.assertEqual((await db.get(Appointment, self.ident)).schedule_revision, 2)

    async def test_exact_cutoff_allowed_after_cutoff_empty(self):
        self.now = as_utc_datetime(self.start) - timedelta(minutes=30)
        self.assertEqual(len((await self.options()).options), 3)
        self.now += timedelta(microseconds=1)
        self.assertEqual((await self.options()).options, [])

    async def test_filters_wrong_duration_inactive_schedule_and_blocked_slot(self):
        await self.mutate(DoctorTimeSlot, self.slots[1], end_time=self.start + timedelta(minutes=60))
        await self.mutate(DoctorSchedule, self.schedules[2], is_active=False)
        await self.mutate(DoctorTimeSlot, self.slots[3], status='BLOCKED')
        self.assertEqual((await self.options()).options, [])

    async def test_reschedule_options_use_earlier_sixty_minute_cutoff_and_patient_overlap(self):
        start = self.start + timedelta(hours=1)
        async with self.factory() as db:
            db.add(DoctorTimeSlot(schedule_id=self.schedules[0], doctor_id=self.doctors[0],
                start_time=start, end_time=start + timedelta(minutes=30), status='AVAILABLE'))
            await db.commit()
        out = await self.options()
        target = next(o for o in out.options if o.doctor_id == self.doctors[0])
        self.assertEqual(as_utc_datetime(target.expires_at), as_utc_datetime(self.start) - timedelta(minutes=60))
        async with self.factory() as db:
            db.add(Appointment(id=uuid4(), patient_id=self.patients[0], doctor_id=self.doctors[2],
                scheduled_at=as_utc_datetime(start), duration_minutes=30, status='confirmed', reason='Lịch khác'))
            await db.commit()
        self.assertFalse(any(o.doctor_id == self.doctors[0] for o in (await self.options()).options))

    async def test_http_roles_private_data_invalid_date_and_clinical_block(self):
        path = f'/api/v1/appointments/{self.ident}/change-options'
        for actor in (self.doctors[0], self.patients[0]):
            self.actor_id = actor
            self.assertEqual((await self.client.get(path, params={'target_date': str(self.start.date())})).status_code, 403)
        self.actor_id = self.receptions[0]
        result = await self.client.get(path, params={'target_date': str(self.start.date())})
        self.assertEqual(result.status_code, 200, result.text)
        for private in ('phone', 'reason_internal', 'patient_id', '0912345678'):
            self.assertNotIn(private, result.text)
        self.assertEqual((await self.client.get(path, params={'target_date': 'invalid'})).status_code, 422)
        self.assertEqual((await self.client.get(path, params={'target_date': '9999-12-31'})).status_code, 422)
        await self.mutate(MedicalRecord, self.record_id, doctor_diagnosis='Đã khám', deleted_at=self.now)
        self.assertEqual((await self.client.get(path, params={'target_date': str(self.start.date())})).status_code, 409)
