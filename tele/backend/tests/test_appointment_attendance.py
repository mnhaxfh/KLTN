"""Quá giờ, xác nhận vắng mặt và quyền vào phòng trên PostgreSQL riêng."""
import asyncio
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select

from app.core.config import settings
from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.medical_record import MedicalRecord
from app.models.notification import Notification
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.slot_repository import SlotRepository
from app.repositories.video_call_repository import VideoCallRepository
from app.schemas.appointment import AppointmentStatusUpdate
from app.services.appointment_attendance import time_policy
from app.services.appointment_metadata import appointment_outputs
from app.services.appointment_service import AppointmentService
from app.services.dentai_webhook import DentAIWebhookService
from app.services.video_service import VideoService
from tests import test_webhook_outbox as fixtures


class AttendancePolicyTests(unittest.TestCase):
    def test_deadline_boundary_includes_duration_and_grace(self):
        start = datetime(2026, 10, 16, 0, tzinfo=timezone.utc)
        row = SimpleNamespace(scheduled_at=start, duration_minutes=30, status='confirmed')
        with patch.object(settings, 'APPOINTMENT_GRACE_MINUTES', 10):
            self.assertTrue(time_policy(row, now=start+timedelta(minutes=39, seconds=59))['can_join'])
            policy = time_policy(row, now=start+timedelta(minutes=40))
        self.assertFalse(policy['can_join'])
        self.assertTrue(policy['can_mark_no_show'])
        self.assertEqual(policy['attendance_deadline'], start+timedelta(minutes=40))

    def test_naive_vietnam_date_and_configurable_zero_grace(self):
        row = SimpleNamespace(scheduled_at=datetime(2026, 10, 16, 0), duration_minutes=30, status='pending')
        with patch.object(settings, 'APPOINTMENT_GRACE_MINUTES', 0):
            policy = time_policy(row, now=datetime(2026, 10, 15, 17, 30, tzinfo=timezone.utc))
        self.assertTrue(policy['overdue_unconfirmed'])
        self.assertFalse(policy['can_mark_no_show'])

    def test_attended_session_can_continue_but_terminal_state_cannot(self):
        row = SimpleNamespace(scheduled_at=datetime(2020, 1, 1, tzinfo=timezone.utc), duration_minutes=30, status='confirmed')
        session = SimpleNamespace(patient_joined_at=datetime.now(timezone.utc))
        self.assertTrue(time_policy(row, ongoing=session)['can_join'])
        self.assertFalse(time_policy(row, ongoing=session)['can_mark_no_show'])
        for state in ('pending', 'rescheduled', 'no_show', 'cancelled', 'completed'):
            row.status = state
            self.assertFalse(time_policy(row, ongoing=session)['can_join'])

    def test_reason_is_required_and_limited(self):
        for reason in (None, '', '   ', 'x'*501):
            with self.assertRaises(ValidationError):
                AppointmentStatusUpdate(status='no_show', no_show_reason=reason)


@unittest.skipUnless(os.getenv('ACCOUNT_LOCK_TEST_DATABASE_URL'), 'Requires isolated PostgreSQL')
class AttendanceDatabaseTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixtures.WebhookOutboxTests.asyncSetUp
    asyncTearDown = fixtures.WebhookOutboxTests.asyncTearDown
    events = fixtures.WebhookOutboxTests.events

    def actor(self, role=UserRole.receptionist, uid=None):
        return SimpleNamespace(id=uid or self.doctor_id, role=role, security_version=0)

    async def overdue(self, state=AppointmentStatus.confirmed):
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            row.scheduled_at = datetime.now(timezone.utc)-timedelta(hours=2)
            row.duration_minutes = 30
            row.status = state
            await db.commit()

    async def mark(self, actor=None):
        async with self.factory() as db:
            return await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).update_status(
                self.appt_id, AppointmentStatusUpdate(status='no_show', no_show_reason='Đã liên hệ, bệnh nhân không tham gia.'), actor or self.actor())

    async def log(self, *, attended=False, ended=False):
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appt_id)
            row = VideoCallLog(appointment_id=self.appt_id, room_id='attendance-'+uuid4().hex,
                schedule_revision=appointment.schedule_revision,
                started_at=datetime.now(timezone.utc)-timedelta(hours=1), doctor_user_id=self.doctor_id,
                patient_user_id=self.patient_id, patient_joined_at=datetime.now(timezone.utc) if attended else None,
                ended_at=datetime.now(timezone.utc) if ended else None)
            db.add(row); await db.commit()
            return row.id

    async def assert_unchanged(self):
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            self.assertEqual(row.status, AppointmentStatus.confirmed)
            self.assertEqual(row.no_show_history, [])
            self.assertEqual(list((await db.scalars(select(Notification))).all()), [])
        self.assertEqual(await self.events(), [])

    async def test_reception_marks_absent_preserves_ai_record_and_atomic_notifications(self):
        await self.overdue()
        async with self.factory() as db:
            record = MedicalRecord(patient_id=self.patient_id, appointment_id=self.appt_id, source='dentai',
                dental_case_id=21, ai_diagnosis_text='AI giữ nguyên', doctor_diagnosis='', prescription='  ')
            db.add(record); await db.commit(); rid = record.id
        with patch('app.services.notification_service.NotificationService.publish', AsyncMock(side_effect=RuntimeError('socket offline'))):
            await self.mark()
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            self.assertEqual(row.status, AppointmentStatus.no_show)
            self.assertEqual(len(row.no_show_history), 1)
            entry = row.no_show_history[0]
            self.assertEqual(entry['actor_role'], 'receptionist')
            self.assertEqual(entry['actor_id'], str(self.doctor_id))
            self.assertTrue(entry['reason'])
            record = await db.get(MedicalRecord, rid)
            self.assertEqual(record.appointment_id, self.appt_id)
            self.assertEqual(record.ai_diagnosis_text, 'AI giữ nguyên')
            notices = list((await db.scalars(select(Notification))).all())
            self.assertEqual({n.user_id for n in notices}, {self.patient_id, self.doctor_id})
        events = await self.events()
        self.assertEqual(len(events), 1)
        self.assertEqual(json.loads(events[0].raw_body)['data']['status'], 'no_show')

    async def test_doctor_can_mark_only_own_confirmed_appointment(self):
        await self.overdue()
        with self.assertRaises(HTTPException) as error:
            await self.mark(self.actor(UserRole.doctor, uuid4()))
        self.assertEqual(error.exception.status_code, 403)
        with patch('app.services.notification_service.NotificationService.publish', AsyncMock()):
            await self.mark(self.actor(UserRole.doctor))

    async def test_patient_and_admin_cannot_mark(self):
        await self.overdue()
        for role in (UserRole.patient, UserRole.admin):
            with self.assertRaises(HTTPException) as error:
                await self.mark(self.actor(role, self.patient_id))
            self.assertEqual(error.exception.status_code, 403)
        await self.assert_unchanged()

    async def test_patient_cannot_turn_absence_into_cancellation(self):
        await self.overdue()
        with patch('app.services.notification_service.NotificationService.publish', AsyncMock()): await self.mark()
        async with self.factory() as db:
            service = AppointmentService(AppointmentRepository(db), SlotRepository(db), db)
            with self.assertRaises(HTTPException) as error:
                await service.update_status(self.appt_id, AppointmentStatusUpdate(status='cancelled', cancel_reason='Đổi ý'),
                    self.actor(UserRole.patient, self.patient_id))
            self.assertEqual(error.exception.status_code, 409)
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            self.assertEqual(row.status, AppointmentStatus.no_show)
            self.assertEqual(len(row.no_show_history), 1)
        self.assertEqual(len(await self.events()), 1)

    async def test_before_deadline_and_pending_are_rejected(self):
        with self.assertRaises(HTTPException) as error:
            await self.mark()
        self.assertEqual(error.exception.status_code, 409)
        await self.overdue(AppointmentStatus.pending)
        with self.assertRaises(HTTPException) as error:
            await self.mark()
        self.assertEqual(error.exception.status_code, 400)

    async def test_pending_overdue_requires_reschedule_before_confirmation(self):
        await self.overdue(AppointmentStatus.pending)
        async with self.factory() as db:
            service = AppointmentService(AppointmentRepository(db), SlotRepository(db), db)
            with self.assertRaises(HTTPException) as error:
                await service.update_status(self.appt_id, AppointmentStatusUpdate(status='confirmed'), self.actor())
            self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(await self.events(), [])

    async def test_waiting_doctor_room_is_closed_and_cached_token_room_revoked(self):
        await self.overdue(); lid = await self.log()
        with patch('app.services.appointment_attendance.room_participants', AsyncMock(return_value={f'doctor:{self.doctor_id}'})), \
             patch('app.services.appointment_attendance.close_room', AsyncMock()) as close, \
             patch('app.services.notification_service.NotificationService.publish', AsyncMock()):
            await self.mark(); close.assert_awaited_once()
        async with self.factory() as db:
            row = await db.get(VideoCallLog, lid)
            self.assertIsNotNone(row.ended_at)
            self.assertIsNotNone(row.revoked_at)
            self.assertEqual(row.end_reason, 'appointment_no_show')

    async def test_live_patient_cannot_be_marked_absent(self):
        await self.overdue(); lid = await self.log()
        with patch('app.services.appointment_attendance.room_participants', AsyncMock(return_value={f'patient:{self.patient_id}'})), \
             patch('app.services.appointment_attendance.close_room', AsyncMock()) as close:
            with self.assertRaises(HTTPException) as error: await self.mark()
            self.assertEqual(error.exception.status_code, 409)
            close.assert_not_awaited()
        await self.assert_unchanged()
        async with self.factory() as db:
            self.assertIsNotNone((await db.get(VideoCallLog, lid)).patient_joined_at)
        # Phiên đã quan sát không bị ghi vắng khi bệnh nhân mất mạng trước lần polling tiếp.
        with patch('app.services.appointment_attendance.room_participants', AsyncMock(return_value=set())) as probe:
            with self.assertRaises(HTTPException) as error: await self.mark()
            self.assertEqual(error.exception.status_code, 409)
            probe.assert_not_awaited()
        await self.assert_unchanged()

    async def seed_legacy_rescheduled_booking(self):
        # Dữ liệu lịch đã đổi sau một cuộc gọi có thể còn từ phiên bản cũ.
        # ĐC-02 cấm tạo tình huống này qua API; gieo fixture trực tiếp để tiếp
        # tục kiểm tra tương thích và cô lập phòng/điểm danh giữa các revision.
        from app.utils.datetime import as_utc_datetime
        async with self.factory() as db:
            start = (datetime.now(timezone.utc)+timedelta(days=2)).replace(tzinfo=None, second=0, microsecond=0)
            schedule = DoctorSchedule(doctor_id=self.doctor_id, work_date=start.date())
            db.add(schedule)
            await db.flush()
            slot = DoctorTimeSlot(schedule_id=schedule.id, doctor_id=self.doctor_id,
                start_time=start, end_time=start+timedelta(minutes=30), status='BOOKED',
                reserved_by_patient_id=self.patient_id)
            db.add(slot)
            await db.flush()
            appointment = await db.get(Appointment, self.appt_id, with_for_update=True)
            if appointment.slot_id:
                await SlotRepository(db).release(appointment.slot_id, commit=False)
            appointment.slot_id, appointment.scheduled_at = slot.id, as_utc_datetime(start)
            appointment.schedule_revision += 1
            appointment.status = AppointmentStatus.confirmed
            await db.commit()

    async def test_old_attended_session_does_not_block_absence_of_rescheduled_booking(self):
        await self.overdue(); lid = await self.log(attended=True, ended=True)
        await self.seed_legacy_rescheduled_booking(); await self.overdue()
        async with self.factory() as db:
            row = await AppointmentRepository(db).get(self.appt_id)
            self.assertEqual(row.schedule_revision, 1)
            with patch('app.services.appointment_metadata.DentAIClient.get_appointment_metadata', AsyncMock(return_value={})):
                output = (await appointment_outputs([row], db, self.actor()))[0]
            self.assertTrue(output.can_mark_no_show)
            self.assertFalse(output.can_join)
        with patch('app.services.notification_service.NotificationService.publish', AsyncMock()): await self.mark()
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            self.assertEqual(row.status, AppointmentStatus.no_show)
            self.assertEqual(row.no_show_history[0]['schedule_revision'], 1)
            old = await db.get(VideoCallLog, lid)
            self.assertEqual(old.schedule_revision, 0)
            self.assertIsNotNone(old.patient_joined_at)

    async def test_old_live_session_cannot_be_reused_for_rescheduled_booking(self):
        from app.services.account_state import account_monitor_tick
        await self.overdue(); old_id = await self.log(attended=True)
        await self.seed_legacy_rescheduled_booking()
        async def assert_join_waits_for_old_room():
            async with self.factory() as db:
                actor = await db.get(User, self.patient_id)
                appointment = await db.get(Appointment, self.appt_id)
                with patch('app.services.video_service.ensure_room', AsyncMock()) as create, \
                     patch('app.services.appointment_attendance.call_join_now', return_value=appointment.scheduled_at):
                    with self.assertRaises(HTTPException) as error:
                        await VideoService(AppointmentRepository(db), VideoCallRepository(db)).join(self.appt_id, actor)
                    self.assertEqual(error.exception.status_code, 409)
                    create.assert_not_awaited()
        await assert_join_waits_for_old_room()
        with patch('app.services.account_state.AsyncSessionLocal', self.factory), \
             patch('app.services.account_state._monitor_user', AsyncMock()), \
             patch('app.services.account_state.close_room', AsyncMock(side_effect=OSError('offline'))):
            await account_monitor_tick()
        await assert_join_waits_for_old_room()
        with patch('app.services.account_state.AsyncSessionLocal', self.factory), \
             patch('app.services.account_state._monitor_user', AsyncMock()), \
             patch('app.services.account_state.close_room', AsyncMock()):
            await account_monitor_tick()
        async with self.factory() as db:
            video_repo = VideoCallRepository(db)
            self.assertIsNone(await video_repo.get_ongoing(self.appt_id))
            self.assertIsNone(await video_repo.get_latest(self.appt_id))
            actor = await db.get(User, self.doctor_id)
            service = VideoService(AppointmentRepository(db), video_repo)
            appointment = await db.get(Appointment, self.appt_id)
            with patch('app.services.video_service.check_linked_user', AsyncMock()), \
                 patch('app.services.video_service.ensure_room', AsyncMock()), \
                 patch('app.services.appointment_attendance.call_join_now', return_value=appointment.scheduled_at), \
                 patch('app.services.video_service.generate_token', return_value='demo-token'):
                result = await service.join(self.appt_id, actor)
            current = await video_repo.get_ongoing(self.appt_id)
            self.assertEqual(current.schedule_revision, 1)
            self.assertIsNone(current.patient_joined_at)
            self.assertFalse(current.patient_token_issued)
            self.assertNotEqual(current.id, old_id)
            self.assertEqual(result['room_name'], current.room_id)
        await self.overdue()
        with patch('app.services.appointment_attendance.room_participants', AsyncMock(return_value=set())), \
             patch('app.services.appointment_attendance.close_room', AsyncMock()), \
             patch('app.services.notification_service.NotificationService.publish', AsyncMock()):
            await self.mark()
        async with self.factory() as db:
            old = await db.get(VideoCallLog, old_id)
            self.assertIsNotNone(old.patient_joined_at)
            self.assertEqual(old.schedule_revision, 0)

    async def test_new_revision_attendance_still_blocks_absence(self):
        await self.seed_legacy_rescheduled_booking(); await self.overdue()
        await self.log(attended=True, ended=True)
        with self.assertRaises(HTTPException) as error: await self.mark()
        self.assertEqual(error.exception.status_code, 409)

    async def test_failed_reschedule_does_not_advance_revision(self):
        async with self.factory() as db:
            # Giữ kiểm thử đường legacy pending; lịch confirmed phải dùng phương án.
            appointment = await db.get(Appointment, self.appt_id)
            appointment.status = AppointmentStatus.pending
            await db.flush()
            repo = SimpleNamespace(reserve_and_confirm_by_time=AsyncMock(return_value=None))
            with self.assertRaises(HTTPException):
                await AppointmentService(AppointmentRepository(db), repo, db).update_status(self.appt_id,
                    AppointmentStatusUpdate(status='rescheduled', scheduled_at=datetime.now(timezone.utc)+timedelta(days=2)), self.actor())
        async with self.factory() as db:
            self.assertEqual((await db.get(Appointment, self.appt_id)).schedule_revision, 0)
        self.assertEqual(await self.events(), [])

    async def test_monitor_retires_old_revision_even_when_doctor_is_unchanged(self):
        from app.services.account_state import account_monitor_tick
        lid = await self.log(attended=True)
        await self.seed_legacy_rescheduled_booking()
        with patch('app.services.account_state.AsyncSessionLocal', self.factory), \
             patch('app.services.account_state._monitor_user', AsyncMock()), \
             patch('app.services.account_state.close_room', AsyncMock()) as close:
            await account_monitor_tick()
            close.assert_awaited_once()
        async with self.factory() as db:
            old = await db.get(VideoCallLog, lid)
            self.assertEqual(old.end_reason, 'appointment_changed')
            self.assertIsNotNone(old.ended_at)
            self.assertIsNotNone(old.patient_joined_at)

    async def test_schedule_revision_migration_preserves_history_and_blocks_unsafe_downgrade(self):
        from alembic.migration import MigrationContext
        from alembic.operations import Operations
        from sqlalchemy import text
        from importlib.util import spec_from_file_location, module_from_spec
        lid = await self.log(attended=True, ended=True)
        spec = spec_from_file_location('revision_migration', 'alembic/versions/n2d3e4f5a6b7_attendance_schedule_revision.py')
        migration = module_from_spec(spec); spec.loader.exec_module(migration)
        def invoke(conn, method):
            with Operations.context(MigrationContext.configure(conn)): method()
        async with self.engine.begin() as conn:
            await conn.execute(text('ALTER TABLE video_call_logs DROP COLUMN schedule_revision'))
            await conn.execute(text('ALTER TABLE appointments DROP COLUMN schedule_revision'))
            await conn.run_sync(lambda sync: invoke(sync, migration.upgrade))
            row = (await conn.execute(text('SELECT schedule_revision, status FROM appointments'))).one()
            self.assertEqual(row.schedule_revision, 0)
            self.assertEqual(row.status, 'confirmed')
            old = (await conn.execute(text('SELECT schedule_revision, patient_joined_at FROM video_call_logs WHERE id=:id'), {'id':lid})).one()
            self.assertEqual(old.schedule_revision, 0)
            self.assertIsNotNone(old.patient_joined_at)
            await conn.run_sync(lambda sync: invoke(sync, migration.downgrade))
            await conn.run_sync(lambda sync: invoke(sync, migration.upgrade))
            await conn.execute(text('UPDATE appointments SET schedule_revision=1'))
            with self.assertRaises(RuntimeError): await conn.run_sync(lambda sync: invoke(sync, migration.downgrade))

    async def test_previous_verified_attendance_is_retained_after_room_ends(self):
        await self.overdue(); await self.log(attended=True, ended=True)
        with self.assertRaises(HTTPException) as error: await self.mark()
        self.assertEqual(error.exception.status_code, 409)
        await self.assert_unchanged()

    async def test_livekit_probe_or_delete_failure_never_commits_absence(self):
        await self.overdue(); await self.log()
        for fail_probe in (True, False):
            with patch('app.services.appointment_attendance.room_participants', AsyncMock(
                    side_effect=RuntimeError('offline') if fail_probe else None, return_value=set())), \
                 patch('app.services.appointment_attendance.close_room', AsyncMock(side_effect=RuntimeError('offline'))):
                with self.assertRaises(HTTPException) as error: await self.mark()
                self.assertEqual(error.exception.status_code, 503)
            await self.assert_unchanged()

    async def test_clinical_result_blocks_absence_but_ai_alone_does_not(self):
        await self.overdue()
        async with self.factory() as db:
            db.add(MedicalRecord(patient_id=self.patient_id, appointment_id=self.appt_id, doctor_diagnosis='Đã tư vấn'))
            await db.commit()
        with self.assertRaises(HTTPException) as error: await self.mark()
        self.assertEqual(error.exception.status_code, 409)
        await self.assert_unchanged()

    async def test_outbox_failure_rolls_back_history_and_notifications(self):
        await self.overdue()
        with patch.object(DentAIWebhookService, 'emit_appointment_updated', AsyncMock(side_effect=RuntimeError('outbox error'))):
            with self.assertRaises(RuntimeError): await self.mark()
        await self.assert_unchanged()

    async def test_concurrent_duplicate_confirmation_creates_one_event_and_two_notices(self):
        await self.overdue()
        with patch('app.services.notification_service.NotificationService.publish', AsyncMock()):
            results = await asyncio.gather(self.mark(), self.mark(), return_exceptions=True)
        self.assertEqual(sum(isinstance(r, HTTPException) for r in results), 1)
        self.assertEqual(len(await self.events()), 1)
        async with self.factory() as db:
            self.assertEqual(len((await db.get(Appointment, self.appt_id)).no_show_history), 1)
            self.assertEqual(len(list((await db.scalars(select(Notification))).all())), 2)

    async def test_reschedule_keeps_absence_history_and_ai_context(self):
        await self.overdue()
        with patch('app.services.notification_service.NotificationService.publish', AsyncMock()): await self.mark()
        async with self.factory() as db:
            start = (datetime.now(timezone.utc)+timedelta(days=2)).replace(tzinfo=None, second=0, microsecond=0)
            schedule = DoctorSchedule(doctor_id=self.doctor_id, work_date=start.date())
            db.add(schedule); await db.flush()
            db.add(DoctorTimeSlot(schedule_id=schedule.id, doctor_id=self.doctor_id,
                start_time=start, end_time=start+timedelta(minutes=30), status='AVAILABLE'))
            await db.commit()
        async with self.factory() as db:
            with patch('app.services.notification_service.NotificationService.notify', AsyncMock()):
                row = await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).update_status(
                    self.appt_id, AppointmentStatusUpdate(status='rescheduled', scheduled_at=start), self.actor())
            self.assertEqual(row.status, AppointmentStatus.rescheduled)
            self.assertEqual(len(row.no_show_history), 1)
        self.assertEqual(len(await self.events()), 2)

    async def test_metadata_permissions_and_verified_attendance(self):
        await self.overdue()
        async def output(actor):
            async with self.factory() as db:
                row = await AppointmentRepository(db).get(self.appt_id)
                with patch('app.services.appointment_metadata.DentAIClient.get_appointment_metadata', AsyncMock(return_value={})):
                    return (await appointment_outputs([row], db, actor))[0]
        for actor, allowed in ((self.actor(), True), (self.actor(UserRole.doctor), True),
                (self.actor(UserRole.patient, self.patient_id), False), (self.actor(UserRole.doctor, uuid4()), False)):
            row = await output(actor)
            self.assertTrue(row.is_overdue)
            self.assertFalse(row.can_join)
            self.assertEqual(row.can_mark_no_show, allowed)
        await self.log(attended=True)
        row = await output(self.actor())
        self.assertTrue(row.can_join)
        self.assertFalse(row.can_mark_no_show)

    async def test_join_overdue_unattended_denied_without_creating_room(self):
        await self.overdue()
        async with self.factory() as db:
            actor = await db.get(User, self.patient_id)
            with patch('app.services.video_service.ensure_room', AsyncMock()) as create:
                with self.assertRaises(HTTPException) as error:
                    await VideoService(AppointmentRepository(db), VideoCallRepository(db)).join(self.appt_id, actor)
                self.assertEqual(error.exception.status_code, 409)
                create.assert_not_awaited()

    async def test_unattended_token_expires_no_later_than_deadline(self):
        async with self.factory() as db:
            row = await db.get(Appointment, self.appt_id)
            row.scheduled_at = datetime.now(timezone.utc)-timedelta(minutes=39)
            await db.commit()
        await self.log()
        async with self.factory() as db:
            actor = await db.get(User, self.patient_id)
            with patch('app.services.video_service.check_linked_user', AsyncMock()), \
                 patch('app.services.video_service.room_exists', AsyncMock(return_value=True)), \
                 patch('app.services.video_service.generate_token', return_value='demo-token') as token:
                await VideoService(AppointmentRepository(db), VideoCallRepository(db)).join(self.appt_id, actor)
            ttl = token.call_args.kwargs['ttl']
            self.assertGreater(ttl.total_seconds(), 0)
            self.assertLessEqual(ttl.total_seconds(), 60)

    async def test_join_verified_session_after_deadline_and_no_recreation_of_ended_room(self):
        await self.overdue(); await self.log(attended=True)
        for exists in (True, False):
            async with self.factory() as db:
                actor = await db.get(User, self.patient_id)
                with patch('app.services.video_service.check_linked_user', AsyncMock()), \
                     patch('app.services.video_service.room_exists', AsyncMock(return_value=exists)), \
                     patch('app.services.video_service.ensure_room', AsyncMock()) as create, \
                     patch('app.services.video_service.generate_token', return_value='demo-token'):
                    service = VideoService(AppointmentRepository(db), VideoCallRepository(db))
                    if exists:
                        self.assertEqual((await service.join(self.appt_id, actor))['token'], 'demo-token')
                    else:
                        with self.assertRaises(HTTPException) as error: await service.join(self.appt_id, actor)
                        self.assertEqual(error.exception.status_code, 409)
                    create.assert_not_awaited()

        async with self.factory() as db:
            self.assertIsNone(await VideoCallRepository(db).get_ongoing(self.appt_id))

    async def test_room_status_persists_server_verified_patient_attendance(self):
        await self.overdue(); lid = await self.log()
        async with self.factory() as db:
            actor = await db.get(User, self.patient_id)
            with patch('app.services.appointment_attendance.room_participants', AsyncMock(return_value={f'patient:{self.patient_id}'})):
                result = await VideoService(AppointmentRepository(db), VideoCallRepository(db)).get_room_status(self.appt_id, actor)
            self.assertEqual(result['call_state'], 'ongoing')
            self.assertTrue(result['can_join'])
        async with self.factory() as db:
            self.assertIsNotNone((await db.get(VideoCallLog, lid)).patient_joined_at)

    async def test_absence_wins_race_and_blocks_new_call(self):
        await self.overdue()
        committing, release = asyncio.Event(), asyncio.Event()
        original = DentAIWebhookService.emit_appointment_updated
        async def pause(service, appointment, db):
            event = await original(service, appointment, db)
            committing.set(); await release.wait()
            return event
        async def join():
            async with self.factory() as db:
                actor = await db.get(User, self.patient_id)
                return await VideoService(AppointmentRepository(db), VideoCallRepository(db)).join(self.appt_id, actor)
        with patch.object(DentAIWebhookService, 'emit_appointment_updated', pause), \
             patch('app.services.notification_service.NotificationService.publish', AsyncMock()), \
             patch('app.services.video_service.ensure_room', AsyncMock()) as create:
            marking = asyncio.create_task(self.mark()); joining = None
            try:
                await asyncio.wait_for(committing.wait(), 5)
                joining = asyncio.create_task(join())
                with self.assertRaises(asyncio.TimeoutError):
                    await asyncio.wait_for(asyncio.shield(joining), .2)
                release.set(); await asyncio.wait_for(marking, 5)
                with self.assertRaises(HTTPException): await asyncio.wait_for(joining, 5)
                create.assert_not_awaited()
            finally:
                release.set()
                await asyncio.gather(marking, *([joining] if joining else []), return_exceptions=True)

    async def test_migration_preserves_old_status_and_refuses_history_loss(self):
        from alembic.migration import MigrationContext
        from alembic.operations import Operations
        from sqlalchemy import text
        from importlib.util import spec_from_file_location, module_from_spec
        spec = spec_from_file_location('attendance_migration', 'alembic/versions/m1c2d3e4f5a6_appointment_no_show.py')
        migration = module_from_spec(spec); spec.loader.exec_module(migration)
        def invoke(conn, method):
            with Operations.context(MigrationContext.configure(conn)): method()
        async with self.engine.begin() as conn:
            await conn.execute(text('ALTER TABLE appointments DROP COLUMN no_show_history'))
            await conn.execute(text('ALTER TABLE video_call_logs DROP COLUMN patient_joined_at'))
            await conn.run_sync(lambda sync: invoke(sync, migration.upgrade))
            row = (await conn.execute(text('SELECT status, no_show_history FROM appointments'))).one()
            self.assertEqual(row.status, 'confirmed'); self.assertEqual(row.no_show_history, [])
            await conn.run_sync(lambda sync: invoke(sync, migration.downgrade))
            await conn.run_sync(lambda sync: invoke(sync, migration.upgrade))
            await conn.execute(text("UPDATE appointments SET no_show_history = '[{\"reason\": \"test\"}]'::jsonb"))
            with self.assertRaises(RuntimeError):
                await conn.run_sync(lambda sync: invoke(sync, migration.downgrade))

    @unittest.skipUnless(os.getenv('LIVEKIT_ATTENDANCE_TEST_URL'), 'Requires isolated LiveKit and RTC SDK')
    async def test_real_livekit_rejected_absence_keeps_evidence_after_disconnect(self):
        from livekit import rtc
        from app.utils.livekit_client import ensure_room, close_room, generate_token, room_exists
        await self.overdue(); lid = await self.log()
        async with self.factory() as db: name = (await db.get(VideoCallLog, lid)).room_id
        patient = rtc.Room()
        url = os.environ['LIVEKIT_ATTENDANCE_TEST_URL']
        with patch.object(settings, 'LIVEKIT_URL', url):
            try:
                await ensure_room(name)
                await asyncio.wait_for(patient.connect(url, generate_token(name, f'patient:{self.patient_id}', 'Test patient')), 15)
                with self.assertRaises(HTTPException) as error: await self.mark()
                self.assertEqual(error.exception.status_code, 409)
                async with self.factory() as db:
                    self.assertIsNotNone((await db.get(VideoCallLog, lid)).patient_joined_at)
                await patient.disconnect()
                with self.assertRaises(HTTPException) as error: await self.mark()
                self.assertEqual(error.exception.status_code, 409)
                await self.assert_unchanged()
            finally:
                await patient.disconnect()
                if await room_exists(name): await close_room(name)

    @unittest.skipUnless(os.getenv('LIVEKIT_ATTENDANCE_TEST_URL'), 'Requires isolated LiveKit and RTC SDK')
    async def test_real_livekit_patient_attendance_and_reconnect_after_deadline(self):
        from livekit import rtc
        from app.utils.livekit_client import ensure_room, close_room, generate_token, room_participants
        lid = await self.log()
        async with self.factory() as db: name = (await db.get(VideoCallLog, lid)).room_id
        doctor, patient, reconnect = rtc.Room(), rtc.Room(), rtc.Room()
        url = os.environ['LIVEKIT_ATTENDANCE_TEST_URL']
        with patch.object(settings, 'LIVEKIT_URL', url), patch.object(settings, 'LIVEKIT_PUBLIC_URL', url):
            try:
                await ensure_room(name)
                await asyncio.wait_for(doctor.connect(url, generate_token(name, f'doctor:{self.doctor_id}', 'Test doctor')), 15)
                await asyncio.wait_for(patient.connect(url, generate_token(name, f'patient:{self.patient_id}', 'Test patient')), 15)
                audio = rtc.LocalAudioTrack.create_audio_track('test', rtc.AudioSource(48000, 1))
                await patient.local_participant.publish_track(audio)
                self.assertEqual(len(await room_participants(name)), 2)
                async with self.factory() as db:
                    actor = await db.get(User, self.patient_id)
                    await VideoService(AppointmentRepository(db), VideoCallRepository(db)).get_room_status(self.appt_id, actor)
                await self.overdue()
                with self.assertRaises(HTTPException) as error: await self.mark()
                self.assertEqual(error.exception.status_code, 409)
                await patient.disconnect()
                async with self.factory() as db:
                    actor = await db.get(User, self.patient_id)
                    with patch('app.services.video_service.check_linked_user', AsyncMock()):
                        result = await VideoService(AppointmentRepository(db), VideoCallRepository(db)).join(self.appt_id, actor)
                await asyncio.wait_for(reconnect.connect(url, result['token']), 15)
                self.assertEqual(reconnect.connection_state, rtc.ConnectionState.CONN_CONNECTED)
                self.assertEqual(doctor.connection_state, rtc.ConnectionState.CONN_CONNECTED)
            finally:
                for room in (doctor, patient, reconnect): await room.disconnect()
                await close_room(name)

    @unittest.skipUnless(os.getenv('LIVEKIT_ATTENDANCE_TEST_URL'), 'Requires isolated LiveKit and RTC SDK')
    async def test_real_livekit_absence_closes_waiting_room_and_rejects_cached_token(self):
        from livekit import rtc
        from app.utils.livekit_client import ensure_room, close_room, generate_token, room_exists
        await self.overdue(); lid = await self.log()
        async with self.factory() as db: name = (await db.get(VideoCallLog, lid)).room_id
        doctor, late_patient = rtc.Room(), rtc.Room()
        disconnected = asyncio.Event()
        doctor.on('disconnected', lambda *args: disconnected.set())
        url = os.environ['LIVEKIT_ATTENDANCE_TEST_URL']
        with patch.object(settings, 'LIVEKIT_URL', url):
            try:
                await ensure_room(name)
                cached_token = generate_token(name, f'patient:{self.patient_id}', 'Test patient')
                await asyncio.wait_for(doctor.connect(url, generate_token(name, f'doctor:{self.doctor_id}', 'Test doctor')), 15)
                with patch('app.services.notification_service.NotificationService.publish', AsyncMock()): await self.mark()
                await asyncio.wait_for(disconnected.wait(), 10)
                self.assertFalse(await room_exists(name))
                with self.assertRaises(rtc.ConnectError):
                    await asyncio.wait_for(late_patient.connect(url, cached_token), 15)
            finally:
                await doctor.disconnect(); await late_patient.disconnect()
                if await room_exists(name): await close_room(name)


if __name__ == '__main__':
    unittest.main()
