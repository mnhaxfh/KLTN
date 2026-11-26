"""H5: server-enforced call opening, credentials and concurrent authority changes.

HTTP tests use the real FastAPI routes and PostgreSQL row locks in a unique schema.
LiveKit provisioning and signing are observed so denied calls cannot issue media
credentials or leave a call log behind.
"""
import asyncio
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI
from sqlalchemy import func, select

from app.api.appointment import router as appointment_router
from app.api.video import router as video_router
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor import ApprovalStatus, Doctor
from app.models.livekit_event import LiveKitEvent
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog
from app.services.appointment_attendance import time_policy
from app.services.video_service import VideoService
from tests import test_webhook_outbox as fixtures


UTC = timezone.utc
VN = timezone(timedelta(hours=7))
START = datetime(2026, 10, 24, 1, 0, tzinfo=UTC)
OPENING = START - timedelta(minutes=10)


class CallJoinWindowPolicyTests(unittest.TestCase):
    def row(self):
        return SimpleNamespace(scheduled_at=START, duration_minutes=30,
            status='confirmed', schedule_revision=3)

    def test_one_microsecond_before_opening_is_denied(self):
        policy = time_policy(self.row(), now=OPENING-timedelta(microseconds=1))
        self.assertFalse(policy['can_join'])
        self.assertTrue(policy['join_too_early'])
        self.assertTrue(policy['join_block_reason'])
        self.assertFalse(policy['can_mark_no_show'])
        self.assertFalse(policy['is_overdue'])

    def test_doctor_can_enter_days_early_but_deadline_still_applies(self):
        row = self.row()
        policy = time_policy(row, now=START-timedelta(days=2), viewer_role='doctor')
        self.assertTrue(policy['can_join'])
        self.assertFalse(policy['join_too_early'])
        self.assertFalse(time_policy(row, now=START+timedelta(hours=2), viewer_role='doctor')['can_join'])
        for state in ('pending', 'rescheduled', 'cancelled', 'completed', 'no_show'):
            row.status = state
            self.assertFalse(time_policy(row, now=START-timedelta(days=2), viewer_role='doctor')['can_join'])

    def test_patient_can_enter_when_current_doctor_has_opened_session(self):
        row = self.row()
        row.doctor_id, row.patient_id = uuid4(), uuid4()
        log = SimpleNamespace(patient_joined_at=None,
            schedule_revision=row.schedule_revision, doctor_user_id=row.doctor_id, patient_user_id=row.patient_id)
        policy = time_policy(row, ongoing=log, now=START-timedelta(minutes=30), doctor_opened=True)
        self.assertTrue(policy['can_join'])
        self.assertFalse(policy['join_too_early'])
        self.assertFalse(time_policy(row, ongoing=log, now=START-timedelta(minutes=30))['can_join'])
        for field, value in (('schedule_revision', 2),
                             ('doctor_user_id', uuid4()), ('patient_user_id', uuid4()),
                             ('ended_at', START), ('revoked_at', START)):
            with self.subTest(field=field):
                invalid = SimpleNamespace(**{**vars(log), field: value})
                self.assertFalse(time_policy(row, ongoing=invalid, now=START-timedelta(minutes=30),
                                             doctor_opened=True)['can_join'])

    def test_exact_opening_is_inclusive(self):
        policy = time_policy(self.row(), now=OPENING)
        self.assertTrue(policy['can_join'])
        self.assertFalse(policy['join_too_early'])
        self.assertIsNone(policy['join_block_reason'])
        self.assertEqual(policy['join_opens_at'], OPENING)

    def test_one_microsecond_after_opening_is_allowed(self):
        self.assertTrue(time_policy(self.row(), now=OPENING+timedelta(microseconds=1))['can_join'])

    def test_policy_timestamps_are_vietnam_time(self):
        policy = time_policy(self.row(), now=OPENING)
        for field in ('join_opens_at', 'server_time', 'scheduled_end_at', 'attendance_deadline'):
            self.assertEqual(policy[field].utcoffset(), timedelta(hours=7), field)
        self.assertEqual(policy['join_opens_at'].hour, 7)
        self.assertEqual(policy['join_opens_at'].minute, 50)

    def test_naive_vietnam_schedule_matches_aware_utc(self):
        naive = self.row()
        naive.scheduled_at = datetime(2026, 10, 24, 8, 0)
        self.assertEqual(time_policy(naive, now=OPENING), time_policy(self.row(), now=OPENING))

    def test_naive_vietnam_now_matches_aware_utc(self):
        policy = time_policy(self.row(), now=datetime(2026, 10, 24, 7, 50))
        self.assertTrue(policy['can_join'])
        self.assertEqual(policy['server_time'], OPENING)

    def test_midnight_opening_belongs_to_previous_vietnam_date(self):
        row = self.row()
        row.scheduled_at = datetime(2026, 10, 24, 0, 5, tzinfo=VN)
        opening = datetime(2026, 10, 23, 23, 55, tzinfo=VN)
        policy = time_policy(row, now=opening)
        self.assertTrue(policy['can_join'])
        self.assertEqual(policy['join_opens_at'].date(), opening.date())
        self.assertFalse(time_policy(row, now=opening-timedelta(microseconds=1))['can_join'])

    def test_every_nonconfirmed_state_is_denied_even_with_attendance(self):
        row = self.row()
        attended = SimpleNamespace(patient_joined_at=START, schedule_revision=3)
        for state in ('pending', 'rescheduled', 'cancelled', 'completed', 'no_show'):
            for now in (OPENING-timedelta(microseconds=1), OPENING, START+timedelta(hours=2)):
                with self.subTest(state=state, now=now):
                    row.status = state
                    self.assertFalse(time_policy(row, now=now, ongoing=attended)['can_join'])

    def test_verified_legacy_room_cannot_bypass_future_opening(self):
        attended = SimpleNamespace(patient_joined_at=START-timedelta(days=1), schedule_revision=3)
        policy = time_policy(self.row(), now=OPENING-timedelta(microseconds=1), ongoing=attended)
        self.assertFalse(policy['can_join'])
        self.assertTrue(policy['join_too_early'])

    def test_old_revision_attendance_cannot_extend_deadline(self):
        attended = SimpleNamespace(patient_joined_at=START, schedule_revision=2)
        policy = time_policy(self.row(), now=START+timedelta(hours=2), ongoing=attended)
        self.assertFalse(policy['can_join'])
        self.assertTrue(policy['can_mark_no_show'])

    def test_current_verified_session_can_reconnect_after_deadline(self):
        attended = SimpleNamespace(patient_joined_at=START, schedule_revision=3)
        policy = time_policy(self.row(), now=START+timedelta(hours=2), ongoing=attended)
        self.assertTrue(policy['can_join'])
        self.assertFalse(policy['can_mark_no_show'])
        self.assertTrue(policy['is_overdue'])

    def test_deadline_remains_exclusive_and_respects_grace(self):
        with patch.object(settings, 'APPOINTMENT_GRACE_MINUTES', 10):
            deadline = START+timedelta(minutes=40)
            self.assertTrue(time_policy(self.row(), now=deadline-timedelta(microseconds=1))['can_join'])
            policy = time_policy(self.row(), now=deadline)
        self.assertFalse(policy['can_join'])
        self.assertTrue(policy['can_mark_no_show'])
        self.assertEqual(policy['attendance_deadline'], deadline)


@unittest.skipUnless(os.getenv('ACCOUNT_LOCK_TEST_DATABASE_URL'), 'Requires isolated PostgreSQL')
class CallJoinWindowHTTPTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await fixtures.WebhookOutboxTests.asyncSetUp(self)
        self.now = OPENING
        self.actor_id = self.patient_id
        self.ensure = self.enterContext(patch('app.services.video_service.ensure_room', AsyncMock()))
        self.token = self.enterContext(patch('app.services.video_service.generate_token', return_value='signed-media-credential'))
        self.exists = self.enterContext(patch('app.services.video_service.room_exists', AsyncMock(return_value=True)))
        self.check = self.enterContext(patch('app.services.video_service.check_linked_user', AsyncMock()))
        self.probe = self.enterContext(patch('app.services.appointment_attendance.room_participants', AsyncMock(return_value=set())))
        self.enterContext(patch('app.services.appointment_attendance.call_join_now', side_effect=lambda: self.now))
        self.enterContext(patch('app.services.appointment_metadata.DentAIClient.get_appointment_metadata', AsyncMock(return_value={})))
        await self.set_appointment(scheduled_at=START, duration_minutes=30)

        async def session():
            async with self.factory() as db:
                yield db

        async def current_user():
            async with self.factory() as db:
                return await db.get(User, self.actor_id)

        app = FastAPI()
        app.include_router(video_router, prefix='/api/v1')
        app.include_router(appointment_router, prefix='/api/v1')
        app.dependency_overrides[get_db] = session
        app.dependency_overrides[get_current_user] = current_user
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False), base_url='http://test')

    async def asyncTearDown(self):
        if hasattr(self, 'client'):
            await self.client.aclose()
        await fixtures.WebhookOutboxTests.asyncTearDown(self)

    async def set_appointment(self, **values):
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appt_id)
            for key, value in values.items():
                setattr(appointment, key, value)
            await db.commit()

    async def join(self):
        return await self.client.post('/api/v1/video/join', json={'appointment_id': str(self.appt_id)})

    async def logs(self):
        async with self.factory() as db:
            return list((await db.scalars(select(VideoCallLog).where(VideoCallLog.appointment_id == self.appt_id))).all())

    async def log(self, *, attended=False, ended=False, revision=0):
        async with self.factory() as db:
            row = VideoCallLog(appointment_id=self.appt_id, room_id='h5-'+uuid4().hex,
                schedule_revision=revision, started_at=START-timedelta(minutes=15),
                doctor_user_id=self.doctor_id, patient_user_id=self.patient_id,
                doctor_security_version=0, patient_security_version=0,
                patient_token_issued=False, patient_joined_at=START if attended else None,
                ended_at=START+timedelta(minutes=1) if ended else None)
            db.add(row)
            await db.commit()
            return row

    async def doctor_event(self, log, identity=None):
        async with self.factory() as db:
            db.add(LiveKitEvent(event_id='EV_'+uuid4().hex, payload_hash='0'*64,
                event_type='participant_joined', call_log_id=log.id,
                participant_identity=identity or f'doctor:{self.doctor_id}', occurred_at=self.now))
            await db.commit()

    async def add_doctor(self):
        uid = uuid4()
        async with self.factory() as db:
            db.add(User(id=uid, email=f'{uid}@test.invalid', hashed_password='test', role=UserRole.doctor,
                identity_source='dentai', external_user_id=str(uid)))
            await db.flush()
            db.add(Doctor(doctor_id=uid, full_name='Replacement doctor', approval_status=ApprovalStatus.approved))
            await db.commit()
        return uid

    async def assert_no_credentials(self, response, code=409, *, log_count=0):
        self.assertEqual(response.status_code, code, response.text)
        self.assertNotIn('token', response.json())
        self.ensure.assert_not_awaited()
        self.token.assert_not_called()
        self.assertEqual(len(await self.logs()), log_count)

    async def policies(self):
        listed = await self.client.get('/api/v1/appointments')
        room = await self.client.get(f'/api/v1/video/room/{self.appt_id}')
        self.assertEqual(listed.status_code, 200, listed.text)
        self.assertEqual(room.status_code, 200, room.text)
        rows = [row for row in listed.json() if row['id'] == str(self.appt_id)]
        self.assertEqual(len(rows), 1)
        return rows[0], room.json()

    async def test_patient_early_post_is_409_without_room_token_or_log(self):
        self.now = OPENING-timedelta(microseconds=1)
        await self.assert_no_credentials(await self.join())
        self.exists.assert_not_awaited()
        self.check.assert_not_awaited()

    async def test_doctor_early_post_creates_room_without_opening_it_for_patient_yet(self):
        self.actor_id = self.doctor_id
        self.now = START-timedelta(days=1)
        response = await self.join()
        self.assertEqual(response.status_code, 200, response.text)
        self.ensure.assert_awaited_once()
        self.assertEqual(len(await self.logs()), 1)
        self.actor_id = self.patient_id
        self.ensure.reset_mock()
        self.token.reset_mock()
        await self.assert_no_credentials(await self.join(), log_count=1)
        self.exists.assert_not_awaited()

    async def test_room_provisioning_failures_return_503_without_credentials_and_allow_retry(self):
        for failure in (ConnectionError("synthetic connection refused"),
                        RuntimeError("synthetic SDK failure"), TimeoutError("synthetic timeout")):
            with self.subTest(failure=type(failure).__name__):
                self.ensure.side_effect = failure
                self.ensure.reset_mock()
                self.token.reset_mock()
                response = await self.join()
                self.assertEqual(response.status_code, 503, response.text)
                self.assertEqual(response.json()["detail"], "Không thể tạo phòng LiveKit; vui lòng thử lại.")
                self.assertNotIn("token", response.json())
                self.ensure.assert_awaited_once()
                self.token.assert_not_called()
                self.assertEqual(await self.logs(), [])
                # Giao dịch khác lấy được khóa lịch hẹn sau lần tạo phòng lỗi.
                async with self.factory() as db:
                    await asyncio.wait_for(db.scalar(select(Appointment).where(
                        Appointment.id == self.appt_id).with_for_update(nowait=True)), timeout=2)
        self.ensure.side_effect = None
        self.ensure.reset_mock()
        response = await self.join()
        self.assertEqual(response.status_code, 200, response.text)
        self.ensure.assert_awaited_once()
        self.token.assert_called_once()
        self.assertEqual(len(await self.logs()), 1)

    async def test_real_room_creation_timeout_cancels_provisioning_without_token_or_log(self):
        from app.services import video_service
        original_wait_for = asyncio.wait_for
        cancelled = asyncio.Event()

        async def slow_room(_room):
            try:
                await asyncio.Event().wait()
            finally:
                cancelled.set()

        async def short_timeout(awaitable, timeout):
            self.assertEqual(timeout, 5)
            return await original_wait_for(awaitable, timeout=0.01)

        self.ensure.side_effect = slow_room
        with patch.object(video_service.asyncio, "wait_for", side_effect=short_timeout):
            response = await self.join()
        self.assertEqual(response.status_code, 503, response.text)
        self.assertTrue(cancelled.is_set())
        self.token.assert_not_called()
        self.assertEqual(await self.logs(), [])

    async def test_patient_enters_early_from_livekit_probe_without_writing_evidence(self):
        self.now = START-timedelta(hours=1)
        log = await self.log()
        self.probe.return_value = {f'doctor:{self.doctor_id}'}
        response = await self.client.get(f'/api/v1/video/room/{self.appt_id}')
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(response.json()['can_join'])
        listed, room = await self.policies()
        # Danh sách chỉ đọc webhook đã lưu; fallback hiện diện không ghi DB.
        self.assertFalse(listed['can_join'])
        self.assertFalse(room['join_too_early'])
        response = await self.join()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['room_name'], log.room_id)
        saved, = await self.logs()
        self.assertIsNone(saved.patient_joined_at)
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(LiveKitEvent)), 0)

    async def test_existing_doctor_receipt_opens_list_room_and_join_after_disconnect(self):
        self.now = START-timedelta(hours=1)
        log = await self.log()
        await self.doctor_event(log)
        self.probe.return_value = set()
        listed, room = await self.policies()
        self.assertTrue(listed['can_join'])
        self.assertTrue(room['can_join'])
        response = await self.join()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['room_name'], log.room_id)

    async def test_missing_webhook_and_absent_doctor_do_not_open_room_early(self):
        self.now = START-timedelta(hours=1)
        await self.log()
        self.probe.return_value = set()
        await self.assert_no_credentials(await self.join(), log_count=1)

    async def test_wrong_doctor_identity_does_not_open_early_room(self):
        self.now = START-timedelta(hours=1)
        log = await self.log()
        await self.doctor_event(log, identity=f'doctor:{uuid4()}')
        self.probe.return_value = {f'doctor:{uuid4()}', f'patient:{self.patient_id}'}
        await self.assert_no_credentials(await self.join(), log_count=1)

    async def test_missing_livekit_room_cannot_be_recreated_early_by_patient(self):
        self.now = START-timedelta(hours=1)
        await self.log()
        self.probe.return_value = {f'doctor:{self.doctor_id}'}
        self.exists.return_value = False
        await self.assert_no_credentials(await self.join(), log_count=1)
        saved, = await self.logs()
        self.assertIsNotNone(saved.ended_at)
        listed, room = await self.policies()
        self.assertFalse(listed['can_join'])
        self.assertFalse(room['can_join'])

    async def test_livekit_probe_failure_does_not_issue_early_credentials(self):
        self.now = START-timedelta(hours=1)
        await self.log()
        self.probe.side_effect = RuntimeError('LiveKit unavailable')
        await self.assert_no_credentials(await self.join(), 503, log_count=1)

    async def test_patient_can_create_room_exactly_at_opening(self):
        result = await self.join()
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()['token'], 'signed-media-credential')
        self.ensure.assert_awaited_once()
        self.token.assert_called_once()
        self.assertEqual(self.token.call_args.args[1], f'patient:{self.patient_id}')
        log, = await self.logs()
        self.assertTrue(log.patient_token_issued)
        self.assertIsNone(log.patient_joined_at)
        self.assertEqual(log.schedule_revision, 0)

    async def test_doctor_can_create_room_exactly_at_opening(self):
        self.actor_id = self.doctor_id
        result = await self.join()
        self.assertEqual(result.status_code, 200, result.text)
        self.ensure.assert_awaited_once()
        self.assertEqual(self.token.call_args.args[1], f'doctor:{self.doctor_id}')
        log, = await self.logs()
        self.assertFalse(log.patient_token_issued)

    async def test_list_and_room_agree_before_and_at_opening_for_both_actors(self):
        for actor_id in (self.patient_id, self.doctor_id):
            self.actor_id = actor_id
            for now, expected in ((OPENING-timedelta(microseconds=1), False), (OPENING, True)):
                with self.subTest(actor=actor_id, now=now):
                    self.now = now
                    listed, room = await self.policies()
                    for field in ('can_join', 'join_too_early', 'join_block_reason', 'join_opens_at',
                                  'server_time', 'attendance_deadline', 'schedule_revision'):
                        self.assertEqual(listed[field], room[field], field)
                    allowed = expected or actor_id == self.doctor_id
                    self.assertEqual(room['can_join'], allowed)
                    self.assertEqual(room['join_too_early'], not allowed)
                    self.assertEqual(room['schedule_revision'], 0)
                    self.assertEqual(datetime.fromisoformat(room['join_opens_at']), OPENING)
                    for field in ('join_opens_at', 'server_time', 'attendance_deadline'):
                        self.assertTrue(room[field].endswith('+07:00'), (field, room[field]))
        self.assertEqual(await self.logs(), [])

    async def test_pending_or_rescheduled_never_becomes_joinable_at_opening(self):
        for state in (AppointmentStatus.pending, AppointmentStatus.rescheduled):
            await self.set_appointment(status=state)
            self.actor_id = self.patient_id
            listed, room = await self.policies()
            self.assertFalse(listed['can_join'])
            self.assertFalse(room['can_join'])
            self.assertTrue(room['join_block_reason'])
            await self.assert_no_credentials(await self.join(), 400)
            self.actor_id = self.doctor_id
            await self.assert_no_credentials(await self.join(), 403)

    async def test_foreign_doctor_cannot_gain_access_through_direct_room_url(self):
        self.actor_id = await self.add_doctor()
        room = await self.client.get(f'/api/v1/video/room/{self.appt_id}')
        self.assertEqual(room.status_code, 403, room.text)
        await self.assert_no_credentials(await self.join(), 403)

    async def test_reassigned_old_doctor_cannot_join_even_after_opening(self):
        new_doctor = await self.add_doctor()
        await self.set_appointment(doctor_id=new_doctor, schedule_revision=1)
        self.actor_id = self.doctor_id
        await self.assert_no_credentials(await self.join(), 403)

    async def test_verified_legacy_room_cannot_override_future_opening(self):
        old = await self.log(attended=True)
        self.now = OPENING-timedelta(microseconds=1)
        await self.assert_no_credentials(await self.join(), log_count=1)
        self.probe.assert_awaited_once()
        self.exists.assert_not_awaited()
        log, = await self.logs()
        self.assertEqual(log.id, old.id)
        self.assertFalse(log.patient_token_issued)
        self.assertIsNone(log.ended_at)

    async def test_verified_current_session_reconnects_after_deadline(self):
        old = await self.log(attended=True)
        self.now = START+timedelta(hours=2)
        result = await self.join()
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()['room_name'], old.room_id)
        self.ensure.assert_not_awaited()
        self.token.assert_called_once()
        self.assertEqual(len(await self.logs()), 1)

    async def test_ended_verified_session_cannot_be_recreated_after_deadline(self):
        await self.log(attended=True, ended=True)
        self.now = START+timedelta(hours=2)
        await self.assert_no_credentials(await self.join(), log_count=1)

    async def test_old_revision_attendance_does_not_extend_new_deadline(self):
        await self.log(attended=True, ended=True)
        await self.set_appointment(schedule_revision=1)
        self.now = START+timedelta(hours=2)
        await self.assert_no_credentials(await self.join(), log_count=1)
        listed, room = await self.policies()
        self.assertFalse(listed['can_join'])
        self.assertFalse(room['can_join'])
        self.assertEqual(room['schedule_revision'], 1)

    async def test_unattended_credentials_expire_by_deadline(self):
        self.now = START+timedelta(minutes=39)
        await self.log()
        result = await self.join()
        self.assertEqual(result.status_code, 200, result.text)
        self.assertGreater(self.token.call_args.kwargs['ttl'].total_seconds(), 0)
        self.assertLessEqual(self.token.call_args.kwargs['ttl'].total_seconds(), 60)
        self.ensure.assert_not_awaited()

    async def test_appointment_moved_while_join_waits_uses_fresh_opening(self):
        async with self.factory() as holder:
            appointment = await holder.get(Appointment, self.appt_id, with_for_update=True)
            task = asyncio.create_task(self.join())
            try:
                await asyncio.sleep(.15)
                self.assertFalse(task.done())
                appointment.scheduled_at = START+timedelta(hours=1)
                appointment.schedule_revision += 1
                await holder.commit()
                response = await asyncio.wait_for(task, 5)
            finally:
                await holder.rollback()
                if not task.done():
                    task.cancel()
                await asyncio.gather(task, return_exceptions=True)
        await self.assert_no_credentials(response)
        listed, room = await self.policies()
        self.assertTrue(listed['join_too_early'])
        self.assertEqual(room['schedule_revision'], 1)
        self.assertEqual(datetime.fromisoformat(room['join_opens_at']), OPENING+timedelta(hours=1))

    async def join_waiting_for_user(self, mutate):
        ready = asyncio.Event()
        original = VideoService._get_authorized_appointment

        async def announced(service, *args, **kwargs):
            result = await original(service, *args, **kwargs)
            ready.set()
            return result

        async with self.factory() as holder:
            user = await holder.get(User, self.patient_id, with_for_update=True)
            with patch.object(VideoService, '_get_authorized_appointment', announced):
                task = asyncio.create_task(self.join())
                try:
                    await asyncio.wait_for(ready.wait(), 5)
                    await asyncio.sleep(.15)
                    self.assertFalse(task.done())
                    mutate(user)
                    await holder.commit()
                    return await asyncio.wait_for(task, 5)
                finally:
                    await holder.rollback()
                    if not task.done():
                        task.cancel()
                    await asyncio.gather(task, return_exceptions=True)

    async def test_window_is_rechecked_after_waiting_for_participant_lock(self):
        def move_clock(_):
            self.now = OPENING-timedelta(microseconds=1)
        await self.assert_no_credentials(await self.join_waiting_for_user(move_clock))

    async def test_login_revoked_while_waiting_for_user_lock_issues_no_token(self):
        def revoke(user):
            user.security_version += 1
        await self.assert_no_credentials(await self.join_waiting_for_user(revoke), 401)

    async def test_deadline_crossed_during_slow_room_creation_rolls_back_log(self):
        async def slow_room(_):
            self.now = START+timedelta(minutes=40)
        self.ensure.side_effect = slow_room
        response = await self.join()
        self.assertEqual(response.status_code, 409, response.text)
        self.ensure.assert_awaited_once()
        self.token.assert_not_called()
        self.assertEqual(await self.logs(), [])

    async def test_clock_before_opening_during_final_authority_check_issues_no_token(self):
        calls = 0

        async def authority(_):
            nonlocal calls
            calls += 1
            if calls >= 3:
                self.now = OPENING-timedelta(microseconds=1)
        self.check.side_effect = authority
        response = await self.join()
        self.assertEqual(response.status_code, 409, response.text)
        self.token.assert_not_called()
        self.assertEqual(await self.logs(), [])

    async def test_reschedule_waits_for_room_creation_then_new_join_is_blocked(self):
        creating, release = asyncio.Event(), asyncio.Event()

        async def slow_room(_):
            creating.set()
            await release.wait()

        async def reschedule():
            async with self.factory() as db:
                appointment = await db.get(Appointment, self.appt_id, with_for_update=True)
                appointment.scheduled_at = START+timedelta(hours=1)
                appointment.schedule_revision += 1
                await db.commit()

        self.ensure.side_effect = slow_room
        joining = asyncio.create_task(self.join())
        changing = None
        try:
            await asyncio.wait_for(creating.wait(), 5)
            changing = asyncio.create_task(reschedule())
            await asyncio.sleep(.15)
            self.assertFalse(changing.done(), 'Reschedule must wait for appointment authority lock')
            self.token.assert_not_called()
            release.set()
            result = await asyncio.wait_for(joining, 5)
            self.assertEqual(result.status_code, 200, result.text)
            await asyncio.wait_for(changing, 5)
            self.ensure.reset_mock()
            self.token.reset_mock()
            await self.assert_no_credentials(await self.join(), log_count=1)
        finally:
            release.set()
            await asyncio.gather(joining, *([changing] if changing else []), return_exceptions=True)
