"""Security regressions; PostgreSQL/LiveKit tests opt into isolated test services."""
import asyncio
import hashlib
import hmac
import os
import time
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

from fastapi import HTTPException
from starlette.requests import Request
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy.pool import NullPool

import app.models
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.receptionist import Receptionist
from app.db.database import Base
from app.models.user import User, UserRole
from app.models.patient import Patient
from app.models.doctor import Doctor, ApprovalStatus
from app.models.appointment import Appointment, AppointmentStatus
from app.models.video_call_log import VideoCallLog
from app.models.account_state import DentAIAccountState
from app.services.account_state import apply_snapshot, enforce_snapshot
from app.services.dentai_client import AccountStateResponse, DentAIClient
from app.core.dependencies import get_current_user
from app.core.security import create_access_token
from app.api.account_state import verify_account_signature
from app.core.config import settings
from app.websocket.manager import manager
from app.services.video_service import VideoService
from app.repositories.video_call_repository import VideoCallRepository
from app.services.transcript_service import TranscriptService
from app.utils.livekit_client import generate_token


class AccountSecurityTests(unittest.IsolatedAsyncioTestCase):
    async def test_old_token_rejected_after_unlock_and_source_is_required(self):
        user = SimpleNamespace(id=uuid4(), security_version=2, is_active=True,
                               role=UserRole.patient, identity_source='dentai', external_user_id='dentai_user_test')
        with patch('app.core.dependencies.UserRepository.get_by_id', AsyncMock(return_value=user)):
            with self.assertRaises(HTTPException) as error:
                await get_current_user(create_access_token(str(user.id), 'patient', 0), AsyncMock())
            self.assertEqual(error.exception.status_code, 401)
            token = create_access_token(str(user.id), 'patient', 2)
            with patch.object(DentAIClient, 'get_account_state', AsyncMock(side_effect=HTTPException(503, 'offline'))):
                with self.assertRaises(HTTPException) as error:
                    await get_current_user(token, AsyncMock())
                self.assertEqual(error.exception.status_code, 503)
            for active, version in ((False, 2), (True, 3)):
                snapshot = AccountStateResponse(external_user_id=user.external_user_id, active=active, version=version, role='patient')
                with patch.object(DentAIClient, 'get_account_state', AsyncMock(return_value=snapshot)):
                    with self.assertRaises(HTTPException):
                        await get_current_user(token, AsyncMock())

    async def test_invalid_and_expired_token_rejected_without_db_access(self):
        from jose import jwt
        expired = jwt.encode({'sub': str(uuid4()), 'exp': 1}, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
        for token in ('invalid', expired, create_access_token('not-a-uuid', 'patient')):
            db = AsyncMock()
            with self.assertRaises(HTTPException) as error:
                await get_current_user(token, db)
            self.assertEqual(error.exception.status_code, 401)
            db.execute.assert_not_called()

    async def test_signed_sync_rejects_tampering_and_stale_timestamp(self):
        body = b'{"version":1}'
        stamp = str(int(time.time()))
        signature = hmac.new(settings.TELEMEDICINE_WEBHOOK_SECRET.encode(), stamp.encode()+b'.'+body, hashlib.sha256).hexdigest()
        async def request(raw, timestamp, sig):
            async def receive(): return {'type':'http.request', 'body':raw, 'more_body':False}
            return Request({'type':'http', 'headers':[(b'x-dentai-timestamp', timestamp.encode()), (b'x-dentai-signature', sig.encode())]}, receive)
        await verify_account_signature(await request(body, stamp, signature))
        for raw, ts, sig in ((b'{"version":2}', stamp, signature), (body, '0', signature), (body, stamp, 'bad')):
            with self.assertRaises(HTTPException) as error:
                await verify_account_signature(await request(raw, ts, sig))
            self.assertEqual(error.exception.status_code, 401)

    async def test_websocket_checks_account_before_accept(self):
        from app.websocket.notification_socket import notification_ws
        ws = AsyncMock()
        db_factory = Mock(return_value=AsyncMock())
        db_factory.return_value.__aexit__.return_value = False
        with patch('app.websocket.notification_socket.AsyncSessionLocal', db_factory), patch(
            'app.websocket.notification_socket.get_current_user', AsyncMock(side_effect=HTTPException(401, 'revoked'))):
            await notification_ws(ws, 'old-token')
        ws.accept.assert_not_awaited()
        ws.close.assert_awaited_once_with(code=4401)

    async def test_room_parser_supports_legacy_and_nonce_names(self):
        appt_id = uuid4()
        service = TranscriptService(None, None)
        for name in (f'appointment-{appt_id}', f'appointment-{appt_id}-session-{uuid4().hex}'):
            self.assertEqual(service._parse_appointment_id(name), appt_id)
        with self.assertRaises(HTTPException): service._parse_appointment_id('appointment-invalid')


@unittest.skipUnless(os.getenv('ACCOUNT_LOCK_TEST_DATABASE_URL'), 'Set ACCOUNT_LOCK_TEST_DATABASE_URL to a test PostgreSQL')
class AccountStatePostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        # Bộ này chủ đích dùng cả danh tính Tele cũ để kiểm thu hồi/phòng gọi.
        # Chính sách production/SSO-only được kiểm riêng trong test_local_auth_policy.
        local_policy = patch.multiple(settings, APP_ENV="test", TELE_LOCAL_AUTH_ENABLED=True)
        local_policy.start()
        self.addCleanup(local_policy.stop)
        self.schema = 'account_lock_test_' + uuid4().hex
        self.engine = create_async_engine(os.environ['ACCOUNT_LOCK_TEST_DATABASE_URL'], poolclass=NullPool,
                                          connect_args={'server_settings': {'search_path': self.schema}})
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        self.patch_db = patch('app.services.account_state.AsyncSessionLocal', self.factory)
        self.patch_db.start()
        self.patient_id, self.doctor_id, self.appt_id = uuid4(), uuid4(), uuid4()
        self.external_id = 'dentai_user_' + uuid4().hex
        async with self.factory() as db:
            db.add_all([User(id=self.patient_id, email=f'{self.patient_id}@test.invalid', hashed_password='test',
                             role=UserRole.patient, identity_source='dentai', external_user_id=self.external_id),
                        User(id=self.doctor_id, email=f'{self.doctor_id}@test.invalid', hashed_password='test', role=UserRole.doctor)])
            await db.flush()
            db.add_all([Patient(patient_id=self.patient_id, full_name='Test patient'),
                        Doctor(doctor_id=self.doctor_id, full_name='Test doctor', approval_status=ApprovalStatus.approved)])
            await db.flush()
            db.add(Appointment(id=self.appt_id, doctor_id=self.doctor_id, patient_id=self.patient_id,
                               scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed))
            await db.commit()

    async def asyncTearDown(self):
        self.patch_db.stop()
        manager.active_connections.clear()
        manager.tokens.clear()
        async with self.engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        await self.engine.dispose()

    def snapshot(self, version, active=True, role='patient'):
        return AccountStateResponse(external_user_id=self.external_id, version=version, active=active, role=role)

    async def apply(self, snapshot):
        async with self.factory() as db: return await apply_snapshot(snapshot, db)

    async def add_log(self, room='test-room', version=0, *, schedule_revision=None):
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appt_id)
            log = VideoCallLog(appointment_id=self.appt_id, room_id=room, started_at=datetime.now(timezone.utc),
                               schedule_revision=(appointment.schedule_revision if schedule_revision is None else schedule_revision),
                               doctor_user_id=self.doctor_id, patient_user_id=self.patient_id,
                               patient_security_version=version, doctor_security_version=0)
            db.add(log)
            await db.commit()
            return log.id

    async def reschedule_to_new_doctor(self):
        """Đổi lịch chưa khám qua yêu cầu → phương án → bệnh nhân đồng ý.

        Các ca thu hồi phòng sẽ thêm snapshot cuộc gọi lịch sử SAU bước này.
        Luồng hiện tại chủ động chặn điều chỉnh lịch đã có cuộc gọi/nội dung khám.
        """
        from app.models.appointment_change import AppointmentChangeDecision, AppointmentChangeRequest
        from app.schemas.appointment_change import ChangeRequestCreate, ChangeRequestAction
        from app.schemas.appointment_change_proposal import ProposalCreate, ProposalDecision
        from app.services.appointment_change import AppointmentChangeService
        from app.services.appointment_change_proposal import AppointmentChangeProposalService
        from app.utils.datetime import as_utc_datetime

        new_doctor_id, receptionist_id = uuid4(), uuid4()
        now = datetime(2035, 11, 2, 0, tzinfo=timezone.utc)  # 07:00 giờ Việt Nam.
        original_start = datetime(2035, 11, 2, 9)
        proposed_start = datetime(2035, 11, 2, 10)
        async with self.factory() as db:
            db.add_all([
                User(id=new_doctor_id, email=f'{new_doctor_id}@test.invalid',
                     hashed_password='test', role=UserRole.doctor),
                User(id=receptionist_id, email=f'{receptionist_id}@test.invalid',
                     hashed_password='test', role=UserRole.receptionist),
            ])
            await db.flush()
            db.add(Doctor(doctor_id=new_doctor_id, full_name='New doctor', approval_status=ApprovalStatus.approved))
            db.add(Receptionist(receptionist_id=receptionist_id, full_name='Test receptionist'))
            schedules = [DoctorSchedule(doctor_id=ident, work_date=original_start.date())
                         for ident in (self.doctor_id, new_doctor_id)]
            db.add_all(schedules)
            await db.flush()
            old_slot = DoctorTimeSlot(schedule_id=schedules[0].id, doctor_id=self.doctor_id,
                start_time=original_start, end_time=original_start+timedelta(minutes=30),
                status='BOOKED', reserved_by_patient_id=self.patient_id)
            new_slot = DoctorTimeSlot(schedule_id=schedules[1].id, doctor_id=new_doctor_id,
                start_time=proposed_start, end_time=proposed_start+timedelta(minutes=30), status='AVAILABLE')
            db.add_all([old_slot, new_slot])
            await db.flush()
            appointment = await db.get(Appointment, self.appt_id)
            appointment.scheduled_at, appointment.slot_id = as_utc_datetime(original_start), old_slot.id
            original_revision = appointment.schedule_revision
            await db.commit()
            doctor = await db.get(User, self.doctor_id)
            receptionist = await db.get(User, receptionist_id)
            patient = await db.get(User, self.patient_id)
            with patch('app.services.appointment_change.change_request_now', return_value=now), patch(
                'app.services.appointment_change_proposal.proposal_now', return_value=now), patch(
                'app.services.notification_service.NotificationService.publish', AsyncMock()):
                changes = AppointmentChangeService(db)
                request = await changes.create(self.appt_id, ChangeRequestCreate(kind='reschedule',
                    expected_schedule_revision=original_revision, reason_internal='Đề nghị đổi bác sĩ và giờ khám.'),
                    uuid4(), doctor)
                received = await changes.act(request.id, 'received',
                    ChangeRequestAction(expected_request_version=request.version), receptionist)
                proposals = AppointmentChangeProposalService(db)
                proposal = await proposals.create_proposal(request.id, ProposalCreate(
                    expected_request_version=received.version, doctor_id=new_doctor_id,
                    scheduled_at=as_utc_datetime(proposed_start), patient_message='Đề xuất bác sĩ và giờ khám mới.'),
                    uuid4(), receptionist)
                result = await proposals.decide(proposal.id, ProposalDecision(
                    expected_proposal_version=proposal.version, choice='approved'), uuid4(), patient)
            await db.refresh(appointment)
            await db.refresh(old_slot)
            await db.refresh(new_slot)
            self.assertEqual(result.status, 'applied')
            self.assertEqual((appointment.doctor_id, appointment.slot_id, appointment.schedule_revision,
                              appointment.status, appointment.scheduled_at),
                (new_doctor_id, new_slot.id, original_revision+1, AppointmentStatus.confirmed,
                 as_utc_datetime(proposed_start)))
            self.assertEqual((old_slot.status, old_slot.reserved_by_patient_id), ('AVAILABLE', None))
            self.assertEqual((new_slot.status, new_slot.reserved_by_patient_id), ('BOOKED', self.patient_id))
            decision = await db.scalar(select(AppointmentChangeDecision).where(
                AppointmentChangeDecision.proposal_id == proposal.id))
            self.assertEqual((decision.actor_id, decision.patient_id, decision.channel, decision.on_behalf),
                             (self.patient_id, self.patient_id, 'web', False))
            self.assertEqual((await db.get(AppointmentChangeRequest, request.id)).status, 'resolved')
            self.reassigned_from_revision = original_revision
        return new_doctor_id

    async def add_original_room_after_reassignment(self, room='test-room'):
        """Mô phỏng phòng lịch sử chưa được thu hồi khi lịch đã bàn giao.

        Đây là dữ liệu cũ cần xử lý phòng vệ; không phải thao tác đổi lịch đang
        diễn ra trong cuộc gọi. Snapshot giữ bác sĩ và revision gốc.
        """
        log_id = await self.add_log(room, schedule_revision=self.reassigned_from_revision)
        async with self.factory() as db:
            log = await db.get(VideoCallLog, log_id)
            appointment = await db.get(Appointment, self.appt_id)
            self.assertEqual(log.doctor_user_id, self.doctor_id)
            self.assertLess(log.schedule_revision, appointment.schedule_revision)
            self.assertNotEqual(log.doctor_user_id, appointment.doctor_id)
        return log_id

    async def test_legacy_direct_reschedule_stays_blocked_for_confirmed_appointment(self):
        from app.repositories.appointment_repository import AppointmentRepository
        from app.schemas.appointment import AppointmentStatusUpdate
        from app.services.appointment_service import AppointmentService
        async with self.factory() as db:
            service = AppointmentService(AppointmentRepository(db), None, db)
            receptionist = SimpleNamespace(id=uuid4(), role=UserRole.receptionist)
            with self.assertRaises(HTTPException) as error:
                await service.update_status(self.appt_id, AppointmentStatusUpdate(status='rescheduled',
                    scheduled_at=datetime.now(timezone.utc)+timedelta(days=1)), receptionist)
            self.assertEqual(error.exception.status_code, 409)
            self.assertIn('quyết định bệnh nhân', error.exception.detail)
            appointment = await db.get(Appointment, self.appt_id)
            self.assertEqual((appointment.doctor_id, appointment.schedule_revision, appointment.status),
                             (self.doctor_id, 0, AppointmentStatus.confirmed))

    async def test_new_change_request_stays_blocked_when_call_already_recorded(self):
        log_id = await self.add_log()
        with self.assertRaises(HTTPException) as error:
            await self.reschedule_to_new_doctor()
        self.assertEqual(error.exception.status_code, 409)
        self.assertIn('phiên gọi', error.exception.detail)
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appt_id)
            self.assertEqual((appointment.doctor_id, appointment.schedule_revision), (self.doctor_id, 0))
            self.assertIsNone((await db.get(VideoCallLog, log_id)).ended_at)

    async def link_original_doctor(self):
        external = 'dentai_user_doctor_' + uuid4().hex
        async with self.factory() as db:
            doctor = await db.get(User, self.doctor_id)
            doctor.identity_source = 'dentai'
            doctor.external_user_id = external
            await db.commit()
        return external

    async def test_lock_original_doctor_after_rescheduling_revokes_original_room(self):
        from app.repositories.appointment_repository import AppointmentRepository
        external = await self.link_original_doctor()
        await self.reschedule_to_new_doctor()
        log_id = await self.add_original_room_after_reassignment()
        async with self.factory() as db:
            original = await db.get(User, self.doctor_id)
            with patch('app.services.video_service.ensure_room', AsyncMock()) as create:
                with self.assertRaises(HTTPException) as error:
                    await VideoService(AppointmentRepository(db), VideoCallRepository(db)).join(self.appt_id, original)
                self.assertEqual(error.exception.status_code, 403)
                create.assert_not_awaited()
        await self.apply(AccountStateResponse(external_user_id=external, version=1, active=False, role='doctor'))
        async with self.factory() as db:
            old_token = create_access_token(str(self.doctor_id), 'doctor', 0)
            with self.assertRaises(HTTPException) as error:
                await get_current_user(old_token, db)
            self.assertEqual(error.exception.status_code, 401)
        with patch('app.services.account_state.close_room', AsyncMock()) as close:
            self.assertEqual(await enforce_snapshot(external), 'complete')
            close.assert_awaited_once_with('test-room')
        async with self.factory() as db:
            log = await db.get(VideoCallLog, log_id)
            self.assertEqual(log.doctor_user_id, self.doctor_id)
            self.assertEqual(log.end_reason, 'account_revoked')
            self.assertIsNotNone(log.ended_at)

    async def test_reassignment_blocks_room_reuse_and_monitor_retries_failed_close(self):
        from app.services.account_state import account_monitor_tick
        new_doctor_id = await self.reschedule_to_new_doctor()
        old_id = await self.add_original_room_after_reassignment('original-room')
        async with self.factory() as db:
            appt = await db.get(Appointment, self.appt_id)
            # Kiểm việc thu hồi phòng cũ khi lịch mới đã tới cửa sổ tham gia.
            self.enterContext(patch('app.services.appointment_attendance.call_join_now',
                                    return_value=appt.scheduled_at-timedelta(minutes=10)))
        with patch('app.services.video_service.room_exists', AsyncMock()) as lookup, patch(
            'app.services.video_service.ensure_room', AsyncMock()) as create:
            with self.assertRaises(HTTPException) as error:
                await self.join_call()
            self.assertEqual(error.exception.status_code, 409)
            self.assertIn('Phiên cuộc gọi cũ đang được thu hồi', error.exception.detail)
            lookup.assert_not_awaited()
            create.assert_not_awaited()
        with patch.object(DentAIClient, 'get_account_state', AsyncMock(return_value=self.snapshot(0))), patch(
            'app.services.account_state.close_room', AsyncMock(side_effect=OSError('offline'))):
            await account_monitor_tick()
        async with self.factory() as db:
            old = await db.get(VideoCallLog, old_id)
            self.assertIsNotNone(old.revoked_at)
            self.assertIsNone(old.ended_at)
        with patch.object(DentAIClient, 'get_account_state', AsyncMock(return_value=self.snapshot(0))), patch(
            'app.services.account_state.close_room', AsyncMock()):
            await account_monitor_tick()
        with patch('app.services.video_service.ensure_room', AsyncMock()):
            fresh = await self.join_call()
        self.assertNotEqual(fresh['room_name'], 'original-room')
        async with self.factory() as db:
            self.assertIsNotNone((await db.get(VideoCallLog, old_id)).ended_at)
            current = await VideoCallRepository(db).get_ongoing(self.appt_id)
            self.assertEqual(current.doctor_user_id, new_doctor_id)
            self.assertEqual(current.patient_user_id, self.patient_id)

    async def test_source_outage_still_revokes_original_doctor_room_after_reassignment(self):
        from app.services.account_state import _monitor_user
        external = await self.link_original_doctor()
        await self.reschedule_to_new_doctor()
        log_id = await self.add_original_room_after_reassignment()
        with patch.object(DentAIClient, 'get_account_state', AsyncMock(side_effect=HTTPException(503, 'offline'))), patch(
            'app.services.account_state.close_room', AsyncMock()) as close:
            await _monitor_user(external)
        close.assert_awaited_once_with('test-room')
        async with self.factory() as db:
            log = await db.get(VideoCallLog, log_id)
            self.assertEqual(log.end_reason, 'account_verification_unavailable')
            self.assertIsNotNone(log.ended_at)

    async def test_unknown_legacy_participants_block_reuse_and_are_revoked(self):
        from app.services.account_state import account_monitor_tick
        log_id = await self.add_log('legacy-room')
        async with self.factory() as db:
            log = await db.get(VideoCallLog, log_id)
            log.doctor_user_id = log.patient_user_id = None
            await db.commit()
        with self.assertRaises(HTTPException) as error:
            await self.join_call()
        self.assertEqual(error.exception.status_code, 409)
        with patch('app.services.account_state.close_room', AsyncMock()) as close:
            await account_monitor_tick()
        close.assert_awaited_once_with('legacy-room')
        async with self.factory() as db:
            log = await db.get(VideoCallLog, log_id)
            self.assertIsNotNone(log.ended_at)
            self.assertEqual(log.end_reason, 'participant_snapshot_missing')

    async def test_participant_migration_retires_only_unfinished_legacy_calls(self):
        from importlib.util import module_from_spec, spec_from_file_location
        from pathlib import Path
        from alembic.migration import MigrationContext
        from alembic.operations import Operations
        from sqlalchemy import inspect
        ongoing_id = await self.add_log('legacy-ongoing')
        completed_id = await self.add_log('legacy-completed')
        pending_id = await self.add_log('legacy-pending')
        async with self.factory() as db:
            completed = await db.get(VideoCallLog, completed_id)
            completed.ended_at = datetime.now(timezone.utc)
            completed.end_reason = 'completed'
            pending = await db.get(VideoCallLog, pending_id)
            pending.revoked_at = datetime.now(timezone.utc)
            pending.end_reason = 'account_revoked'
            await db.commit()
        migration_path = Path(__file__).resolve().parents[1] / 'alembic/versions/h6d7e8f9a0b1_call_participants.py'
        spec = spec_from_file_location('call_participants_migration', migration_path)
        migration = module_from_spec(spec)
        spec.loader.exec_module(migration)
        def upgrade(sync):
            # Recreate the prior revision's call schema without inferred IDs.
            sync.execute(text('ALTER TABLE video_call_logs DROP COLUMN doctor_user_id, DROP COLUMN patient_user_id'))
            with Operations.context(MigrationContext.configure(sync)):
                migration.upgrade()
            inspector = inspect(sync)
            self.assertTrue({'ix_video_call_logs_doctor_user_id', 'ix_video_call_logs_patient_user_id'} <=
                            {item['name'] for item in inspector.get_indexes('video_call_logs')})
            self.assertTrue({'fk_video_call_logs_doctor_user_id', 'fk_video_call_logs_patient_user_id'} <=
                            {item['name'] for item in inspector.get_foreign_keys('video_call_logs')})
        async with self.engine.begin() as conn:
            await conn.run_sync(upgrade)
        async with self.factory() as db:
            ongoing = await db.get(VideoCallLog, ongoing_id)
            self.assertIsNone(ongoing.doctor_user_id)
            self.assertIsNone(ongoing.patient_user_id)
            self.assertIsNotNone(ongoing.revoked_at)
            self.assertIsNone(ongoing.ended_at)  # Only acknowledge after LiveKit closes.
            self.assertEqual(ongoing.end_reason, 'participant_snapshot_missing')
            completed = await db.get(VideoCallLog, completed_id)
            self.assertIsNone(completed.revoked_at)
            self.assertEqual(completed.end_reason, 'completed')
            self.assertEqual((await db.get(VideoCallLog, pending_id)).end_reason, 'account_revoked')

    @unittest.skipUnless(os.getenv('LIVEKIT_LOCK_TEST_URL'), 'Set LIVEKIT_LOCK_TEST_URL with room.auto_create=false')
    async def test_real_old_doctor_lock_after_reschedule_disconnects_and_blocks_cached_token(self):
        from livekit import rtc
        from app.utils.livekit_client import ensure_room, close_room, room_exists
        external = await self.link_original_doctor()
        await self.reschedule_to_new_doctor()
        name = f'appointment-{self.appt_id}-session-{uuid4().hex}'
        room, cached_room = rtc.Room(), rtc.Room()
        disconnected = asyncio.Event()
        room.on('disconnected', lambda *args: disconnected.set())
        with patch.object(settings, 'LIVEKIT_URL', os.environ['LIVEKIT_LOCK_TEST_URL']):
            try:
                await ensure_room(name)
                log_id = await self.add_original_room_after_reassignment(name)
                token = generate_token(name, f'doctor:{self.doctor_id}', 'Original doctor')
                await asyncio.wait_for(room.connect(settings.LIVEKIT_URL, token), 15)
                source = rtc.AudioSource(48000, 1)
                track = rtc.LocalAudioTrack.create_audio_track('doctor-audio', source)
                await room.local_participant.publish_track(track)
                await self.apply(AccountStateResponse(external_user_id=external, version=1, active=False, role='doctor'))
                self.assertEqual(await enforce_snapshot(external), 'complete')
                await asyncio.wait_for(disconnected.wait(), 10)
                self.assertFalse(await room_exists(name))
                async with self.factory() as db:
                    log = await db.get(VideoCallLog, log_id)
                    self.assertEqual(log.end_reason, 'account_revoked')
                    self.assertIsNotNone(log.ended_at)
                with self.assertRaises(rtc.ConnectError):
                    await asyncio.wait_for(cached_room.connect(settings.LIVEKIT_URL, token), 10)
            finally:
                await room.disconnect()
                await cached_room.disconnect()
                try:
                    await close_room(name)
                except Exception:
                    pass

    async def test_out_of_order_duplicate_and_conflicting_events(self):
        await self.apply(self.snapshot(2))
        await self.apply(self.snapshot(1, False))
        await self.apply(self.snapshot(2))
        with self.assertRaises(HTTPException) as error: await self.apply(self.snapshot(2, False))
        self.assertEqual(error.exception.status_code, 409)
        async with self.factory() as db:
            user = await db.get(User, self.patient_id)
            self.assertEqual(user.security_version, 2)
            self.assertTrue(user.is_active)

    async def test_concurrent_versions_cannot_roll_back_account(self):
        await asyncio.gather(self.apply(self.snapshot(1, False)), self.apply(self.snapshot(2)))
        async with self.factory() as db:
            state = await db.get(DentAIAccountState, self.external_id)
            self.assertEqual(state.version, 2)
            self.assertTrue(state.active)

    async def test_unlock_retries_old_room_but_preserves_new_session(self):
        old_id = await self.add_log()
        ws = AsyncMock()
        manager.active_connections[str(self.patient_id)] = [ws]
        manager.tokens[ws] = create_access_token(str(self.patient_id), 'patient', 0)
        await self.apply(self.snapshot(1, False))
        with patch('app.services.account_state.close_room', AsyncMock(side_effect=OSError('offline'))):
            self.assertEqual(await enforce_snapshot(self.external_id), 'pending')
        ws.close.assert_awaited_once()
        self.assertNotIn(ws, manager.tokens)
        async with self.factory() as db:
            old = await db.get(VideoCallLog, old_id)
            self.assertIsNotNone(old.revoked_at)
            self.assertIsNone(old.ended_at)
        await self.apply(self.snapshot(2))
        new_id = await self.add_log('new-room', version=2)
        with patch('app.services.account_state.close_room', AsyncMock()) as close:
            self.assertEqual(await enforce_snapshot(self.external_id), 'complete')
            close.assert_awaited_once_with('test-room')
        async with self.factory() as db:
            self.assertIsNotNone((await db.get(VideoCallLog, old_id)).ended_at)
            self.assertIsNone((await db.get(VideoCallLog, new_id)).ended_at)

    async def test_no_user_tombstone_is_applied_when_user_is_later_linked(self):
        external = 'dentai_user_absent_' + uuid4().hex
        snapshot = AccountStateResponse(external_user_id=external, version=1, active=False, role='patient')
        async with self.factory() as db:
            await apply_snapshot(snapshot, db)
            db.add(User(id=uuid4(), email=external+'@test.invalid', hashed_password='test', role=UserRole.patient,
                        identity_source='dentai', external_user_id=external))
            await db.commit()
            await apply_snapshot(snapshot, db)
            linked = await db.scalar(select(User).where(User.external_user_id == external))
            self.assertFalse(linked.is_active)
            self.assertEqual(linked.security_version, 1)

    async def test_join_rechecks_actor_version_after_row_lock(self):
        async with self.factory() as db:
            actor = await db.get(User, self.patient_id)
            appt = await db.get(Appointment, self.appt_id)
            await self.apply(self.snapshot(2))
            repo = SimpleNamespace(get_by_id=AsyncMock(return_value=appt))
            with patch('app.services.video_service.ensure_room', AsyncMock()) as room:
                with self.assertRaises(HTTPException) as error:
                    await VideoService(repo, VideoCallRepository(db)).join(self.appt_id, actor)
                self.assertEqual(error.exception.status_code, 401)
                room.assert_not_awaited()

    async def test_authority_outage_closes_active_media_without_unlocking_account(self):
        from app.services.account_state import _monitor_user
        log_id = await self.add_log()
        ws = AsyncMock()
        manager.active_connections[str(self.patient_id)] = [ws]
        with patch.object(DentAIClient, 'get_account_state', AsyncMock(side_effect=HTTPException(503, 'offline'))), patch(
            'app.services.account_state.close_room', AsyncMock()):
            await _monitor_user(self.external_id)
        ws.close.assert_awaited_once()
        async with self.factory() as db:
            user = await db.get(User, self.patient_id)
            log = await db.get(VideoCallLog, log_id)
            self.assertTrue(user.is_active)
            self.assertEqual(user.security_version, 0)
            self.assertEqual(log.end_reason, 'account_verification_unavailable')
            self.assertIsNotNone(log.ended_at)

    async def join_call(self, version=0):
        with patch.object(DentAIClient, 'get_account_state', AsyncMock(return_value=self.snapshot(version))):
            return await self.join_with_current_authority()

    async def join_with_current_authority(self):
        async with self.factory() as db:
            actor = await db.get(User, self.patient_id)
            appointment = await db.get(Appointment, self.appt_id)
            repo = SimpleNamespace(get_by_id=AsyncMock(return_value=appointment))
            return await VideoService(repo, VideoCallRepository(db)).join(self.appt_id, actor)

    async def test_expired_room_join_rotates_the_room_and_finishes_the_old_log(self):
        log_id = await self.add_log('expired-room')
        with patch('app.services.video_service.room_exists', AsyncMock(return_value=False)), patch(
            'app.services.video_service.ensure_room', AsyncMock()) as create:
            result = await self.join_call()
        self.assertNotEqual(result['room_name'], 'expired-room')
        create.assert_awaited_once_with(result['room_name'])
        async with self.factory() as db:
            old = await db.get(VideoCallLog, log_id)
            self.assertIsNotNone(old.ended_at)
            self.assertIsNotNone(old.revoked_at)
            self.assertEqual(old.end_reason, 'completed')
            current = await VideoCallRepository(db).get_ongoing(self.appt_id)
            self.assertEqual(current.room_id, result['room_name'])

    async def test_livekit_lookup_error_preserves_the_call_for_retry(self):
        log_id = await self.add_log('existing-room')
        with patch('app.services.video_service.room_exists', AsyncMock(side_effect=OSError('offline'))), patch(
            'app.services.video_service.ensure_room', AsyncMock()) as create:
            with self.assertRaises(HTTPException) as error:
                await self.join_call()
        self.assertEqual(error.exception.status_code, 503)
        create.assert_not_awaited()
        async with self.factory() as db:
            old = await db.get(VideoCallLog, log_id)
            self.assertIsNone(old.ended_at)
            self.assertIsNone(old.revoked_at)

    async def test_concurrent_rejoin_creates_only_one_replacement_room(self):
        await self.add_log('expired-room')
        async def create_room(name):
            await asyncio.sleep(0.03)  # Hold the first transaction while the second joins.
        # Một mock chung phải sống tới khi cả hai task xong. Patch trong từng
        # coroutine có thể restore lệch thứ tự, làm task kia gọi authority thật.
        with patch.object(DentAIClient, 'get_account_state', AsyncMock(return_value=self.snapshot(0))), patch(
            'app.services.video_service.room_exists', AsyncMock(side_effect=lambda name: name != 'expired-room')), patch(
            'app.services.video_service.ensure_room', AsyncMock(side_effect=create_room)) as create:
            first, second = await asyncio.gather(self.join_with_current_authority(), self.join_with_current_authority())
        self.assertEqual(first['room_name'], second['room_name'])
        self.assertNotEqual(first['room_name'], 'expired-room')
        create.assert_awaited_once_with(first['room_name'])
        async with self.factory() as db:
            logs = (await db.scalars(select(VideoCallLog).where(VideoCallLog.appointment_id == self.appt_id))).all()
            self.assertEqual(len(logs), 2)
            self.assertEqual(sum(log.ended_at is None for log in logs), 1)

    async def test_join_waits_until_an_old_account_version_room_is_revoked(self):
        old_id = await self.add_log('old-account-room')
        await self.apply(self.snapshot(2))
        with patch('app.services.video_service.room_exists', AsyncMock()) as lookup, patch(
            'app.services.video_service.ensure_room', AsyncMock()) as create:
            with self.assertRaises(HTTPException) as error:
                await self.join_call(version=2)
            self.assertEqual(error.exception.status_code, 409)
            lookup.assert_not_awaited()
            create.assert_not_awaited()
            with patch('app.services.account_state.close_room', AsyncMock()):
                self.assertEqual(await enforce_snapshot(self.external_id), 'complete')
            result = await self.join_call(version=2)
            create.assert_awaited_once_with(result['room_name'])
        self.assertNotEqual(result['room_name'], 'old-account-room')
        async with self.factory() as db:
            self.assertEqual((await db.get(VideoCallLog, old_id)).end_reason, 'account_revoked')

    @unittest.skipUnless(os.getenv('LIVEKIT_LOCK_TEST_URL'), 'Set LIVEKIT_LOCK_TEST_URL with room.auto_create=false')
    async def test_real_expired_room_rejoin_connects_without_reviving_cached_tokens(self):
        from livekit import api, rtc
        from app.utils.livekit_client import _http_url, room_exists, close_room
        old_name = f'appointment-{self.appt_id}-session-{uuid4().hex}'
        old_token = generate_token(old_name, f'patient:{self.patient_id}', 'Patient')
        fresh_room, cached_room = rtc.Room(), rtc.Room()
        fresh_name = None
        with patch.object(settings, 'LIVEKIT_URL', os.environ['LIVEKIT_LOCK_TEST_URL']), patch.object(
            settings, 'LIVEKIT_PUBLIC_URL', os.environ['LIVEKIT_LOCK_TEST_URL']):
            try:
                async with api.LiveKitAPI(url=_http_url(), api_key=settings.LIVEKIT_API_KEY,
                                         api_secret=settings.LIVEKIT_API_SECRET) as lk:
                    await lk.room.create_room(api.CreateRoomRequest(name=old_name, empty_timeout=1, departure_timeout=1))
                await self.add_log(old_name)
                for _ in range(30):
                    if not await room_exists(old_name):
                        break
                    await asyncio.sleep(0.5)
                else:
                    self.fail('Test room did not expire')
                result = await self.join_call()
                fresh_name = result['room_name']
                self.assertNotEqual(fresh_name, old_name)
                await asyncio.wait_for(fresh_room.connect(result['livekit_url'], result['token']), 15)
                self.assertEqual(fresh_room.connection_state, rtc.ConnectionState.CONN_CONNECTED)
                second = await self.join_call()
                self.assertEqual(second['room_name'], fresh_name)
                with self.assertRaises(rtc.ConnectError):
                    await asyncio.wait_for(cached_room.connect(settings.LIVEKIT_URL, old_token), 10)
            finally:
                for room in (fresh_room, cached_room):
                    await room.disconnect()
                for name in (old_name, fresh_name):
                    if name:
                        try:
                            await close_room(name)
                        except Exception:
                            pass

    @unittest.skipUnless(os.getenv('LIVEKIT_LOCK_TEST_URL'), 'Set LIVEKIT_LOCK_TEST_URL with room.auto_create=false')
    async def test_real_livekit_lock_disconnects_and_cached_token_cannot_rejoin(self):
        from livekit import rtc
        from app.utils.livekit_client import ensure_room, close_room
        old_name = f'appointment-{self.appt_id}-session-{uuid4().hex}'
        new_name = f'appointment-{self.appt_id}-session-{uuid4().hex}'
        rooms = [rtc.Room(), rtc.Room(), rtc.Room()]
        disconnected = asyncio.Event()
        rooms[0].on('disconnected', lambda *args: disconnected.set())
        with patch.object(settings, 'LIVEKIT_URL', os.environ['LIVEKIT_LOCK_TEST_URL']):
            try:
                await ensure_room(old_name)
                await self.add_log(old_name)
                old_token = generate_token(old_name, f'patient:{self.patient_id}', 'Patient')
                await asyncio.wait_for(rooms[0].connect(settings.LIVEKIT_URL, old_token), 15)
                await asyncio.wait_for(rooms[1].connect(settings.LIVEKIT_URL, generate_token(old_name, f'doctor:{self.doctor_id}', 'Doctor')), 15)
                source = rtc.AudioSource(48000, 1)
                track = rtc.LocalAudioTrack.create_audio_track('test-audio', source)
                await rooms[0].local_participant.publish_track(track)
                await self.apply(self.snapshot(1, False))
                self.assertEqual(await enforce_snapshot(self.external_id), 'complete')
                await asyncio.wait_for(disconnected.wait(), 10)
                with self.assertRaises(rtc.ConnectError):
                    await asyncio.wait_for(rooms[2].connect(settings.LIVEKIT_URL, old_token), 10)
                await self.apply(self.snapshot(2))
                await ensure_room(new_name)
                await rooms[2].connect(settings.LIVEKIT_URL, generate_token(new_name, f'patient:{self.patient_id}', 'Patient'))
                self.assertEqual(rooms[2].connection_state, rtc.ConnectionState.CONN_CONNECTED)
            finally:
                for room in rooms: await room.disconnect()
                for name in (old_name, new_name):
                    try: await close_room(name)
                    except Exception: pass
