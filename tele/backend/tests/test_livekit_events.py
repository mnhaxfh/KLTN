"""Webhook có chữ ký, retry, sự kiện muộn và chặn ghi vắng khi chưa đủ dữ liệu."""
import asyncio
import base64
import hashlib
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from importlib.util import spec_from_file_location, module_from_spec
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException
from livekit.api import AccessToken
from sqlalchemy import select, func, text

from app.api.livekit_events import router
from app.core.config import settings
from app.db.session import get_db
from app.models.appointment import Appointment
from app.models.livekit_event import LiveKitEvent
from app.models.user import User
from app.models.video_call_log import VideoCallLog, VideoCallStatus
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.video_call_repository import VideoCallRepository
from app.services.appointment_metadata import appointment_outputs
from app.services.appointment_attendance import doctor_opened_sessions, time_policy
from app.services.video_service import VideoService
from tests import test_appointment_attendance as attendance_tests
from tests import test_webhook_outbox as outbox_tests


@unittest.skipUnless(os.getenv('ACCOUNT_LOCK_TEST_DATABASE_URL'), 'Requires isolated PostgreSQL')
class LiveKitEventTests(unittest.IsolatedAsyncioTestCase):
    asyncTearDown = outbox_tests.WebhookOutboxTests.asyncTearDown
    events = outbox_tests.WebhookOutboxTests.events
    actor = attendance_tests.AttendanceDatabaseTests.actor
    log = attendance_tests.AttendanceDatabaseTests.log
    overdue = attendance_tests.AttendanceDatabaseTests.overdue
    mark = attendance_tests.AttendanceDatabaseTests.mark
    assert_unchanged = attendance_tests.AttendanceDatabaseTests.assert_unchanged

    async def reschedule_and_confirm(self):
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appt_id)
            appointment.schedule_revision += 1
            appointment.scheduled_at += timedelta(days=1)
            await db.commit()

    async def asyncSetUp(self):
        await outbox_tests.WebhookOutboxTests.asyncSetUp(self)
        self.app = FastAPI()
        self.app.include_router(router, prefix='/api/v1')
        async def session():
            async with self.factory() as db:
                yield db
        self.app.dependency_overrides[get_db] = session

    def signature(self, body, *, secret=None, ttl=timedelta(minutes=5)):
        digest = base64.b64encode(hashlib.sha256(body).digest()).decode()
        return AccessToken(settings.LIVEKIT_API_KEY, secret or settings.LIVEKIT_API_SECRET).with_sha256(digest).with_ttl(ttl).to_jwt()

    async def payload(self, lid, *, kind='participant_joined', identity=None, eid=None, at=None):
        async with self.factory() as db:
            log = await db.get(VideoCallLog, lid)
            return dict(event=kind, id=eid or 'EV_'+uuid4().hex, createdAt=at or int(datetime.now(timezone.utc).timestamp()),
                room=dict(name=log.room_id, sid='RM_'+uuid4().hex),
                participant=dict(identity=identity or f'patient:{self.patient_id}', sid='PA_'+uuid4().hex))

    async def post(self, payload=None, *, body=None, authorization=None, headers=None):
        body = body if body is not None else json.dumps(payload).encode()
        headers = {'Content-Type':'application/webhook+json', 'Authorization':authorization if authorization is not None else self.signature(body), **(headers or {})}
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app, raise_app_exceptions=False), base_url='http://test') as client:
            return await client.post('/api/v1/video/livekit-webhook', content=body, headers=headers)

    async def receipt_count(self):
        async with self.factory() as db:
            return await db.scalar(select(func.count()).select_from(LiveKitEvent))

    async def test_signed_event_is_durable_and_duplicate_is_idempotent(self):
        lid = await self.log()
        payload = await self.payload(lid)
        self.assertEqual((await self.post(payload)).json(), {'status':'accepted'})
        self.assertEqual((await self.post(payload)).json(), {'status':'duplicate'})
        self.assertEqual(await self.receipt_count(), 1)
        async with self.factory() as db:
            log = await db.get(VideoCallLog, lid)
            self.assertIsNotNone(log.patient_joined_at)
            self.assertTrue(log.patient_token_issued)
        await self.overdue()
        with self.assertRaises(HTTPException) as error: await self.mark()
        self.assertEqual(error.exception.status_code, 409)
        await self.assert_unchanged()

    async def test_signed_doctor_entry_opens_only_current_active_session(self):
        lid = await self.log()
        payload = await self.payload(lid, identity=f'doctor:{self.doctor_id}')
        self.assertEqual((await self.post(payload)).json(), {'status': 'accepted'})
        self.assertEqual((await self.post(payload)).json(), {'status': 'duplicate'})
        async with self.factory() as db:
            log = await db.get(VideoCallLog, lid)
            opened = await doctor_opened_sessions([log], db)
            self.assertEqual(opened, {lid})
            self.assertIsNone(log.patient_joined_at)
            self.assertFalse(log.patient_token_issued)
            appointment = await AppointmentRepository(db).get(self.appt_id)
            early = appointment.scheduled_at - timedelta(hours=1)
            self.assertTrue(time_policy(appointment, ongoing=log, now=early, doctor_opened=lid in opened)['can_join'])
            appointment.schedule_revision += 1
            self.assertFalse(time_policy(appointment, ongoing=log, now=early, doctor_opened=lid in opened)['can_join'])

    async def test_room_finished_closes_only_the_call_and_is_idempotent(self):
        lid = await self.log(attended=True)
        payload = await self.payload(lid, kind='room_finished')
        self.assertEqual((await self.post(payload)).json(), {'status': 'accepted'})
        self.assertEqual((await self.post(payload)).json(), {'status': 'duplicate'})
        async with self.factory() as db:
            log = await db.get(VideoCallLog, lid)
            ended_at = log.ended_at
            self.assertEqual(ended_at, datetime.fromtimestamp(payload['createdAt'], timezone.utc))
            self.assertEqual(log.revoked_at, ended_at)
            self.assertEqual(log.end_reason, 'completed')
            self.assertEqual(log.status, VideoCallStatus.completed)
            self.assertEqual(log.duration_seconds, int((ended_at - log.started_at).total_seconds()))
            self.assertIsNotNone(log.patient_joined_at)
            self.assertIsNone(await VideoCallRepository(db).get_ongoing(self.appt_id))
        # Sự kiện kết thúc khác ID và sự kiện tham gia đến muộn không mở lại phiên.
        for kind in ('room_finished', 'participant_joined', 'room_started'):
            late = await self.payload(lid, kind=kind, at=payload['createdAt'] + 5)
            self.assertEqual((await self.post(late)).status_code, 200)
        async with self.factory() as db:
            log = await db.get(VideoCallLog, lid)
            self.assertEqual(log.ended_at, ended_at)
            self.assertEqual(log.revoked_at, ended_at)
            self.assertIsNone(await VideoCallRepository(db).get_ongoing(self.appt_id))
        await self.assert_unchanged()

    async def test_room_finished_preserves_a_security_revocation(self):
        lid = await self.log()
        revoked_at = datetime.now(timezone.utc) - timedelta(seconds=10)
        async with self.factory() as db:
            log = await db.get(VideoCallLog, lid)
            log.revoked_at, log.end_reason = revoked_at, 'account_revoked'
            await db.commit()
        self.assertEqual((await self.post(await self.payload(lid, kind='room_finished'))).status_code, 200)
        async with self.factory() as db:
            log = await db.get(VideoCallLog, lid)
            self.assertIsNotNone(log.ended_at)
            self.assertEqual(log.revoked_at, revoked_at)
            self.assertEqual(log.end_reason, 'account_revoked')
            self.assertEqual(log.status, VideoCallStatus.rejected)

    async def test_delayed_room_finished_does_not_close_the_new_revision(self):
        old = await self.log()
        payload = await self.payload(old, kind='room_finished')
        await self.reschedule_and_confirm()
        current = await self.log()
        self.assertEqual((await self.post(payload)).status_code, 200)
        async with self.factory() as db:
            self.assertIsNotNone((await db.get(VideoCallLog, old)).ended_at)
            log = await db.get(VideoCallLog, current)
            self.assertIsNone(log.ended_at)
            self.assertIsNone(log.revoked_at)
            self.assertEqual((await VideoCallRepository(db).get_ongoing(self.appt_id)).id, current)
        await self.assert_unchanged()

    async def test_transient_disconnect_events_keep_the_call_open(self):
        lid = await self.log(attended=True)
        for kind in ('participant_left', 'participant_connection_aborted', 'track_unpublished', 'room_started'):
            self.assertEqual((await self.post(await self.payload(lid, kind=kind))).status_code, 200)
        async with self.factory() as db:
            log = await db.get(VideoCallLog, lid)
            self.assertIsNone(log.ended_at)
            self.assertIsNone(log.revoked_at)
            self.assertEqual((await VideoCallRepository(db).get_ongoing(self.appt_id)).id, lid)

    async def test_room_finished_commit_failure_rolls_back_end_and_receipt(self):
        lid = await self.log()
        payload = await self.payload(lid, kind='room_finished')
        original = self.app.dependency_overrides[get_db]

        async def broken_session():
            async with self.factory() as db:
                with patch.object(db, 'commit', AsyncMock(side_effect=RuntimeError('database unavailable'))):
                    yield db

        self.app.dependency_overrides[get_db] = broken_session
        try:
            self.assertEqual((await self.post(payload)).status_code, 500)
        finally:
            self.app.dependency_overrides[get_db] = original
        self.assertEqual(await self.receipt_count(), 0)
        async with self.factory() as db:
            log = await db.get(VideoCallLog, lid)
            self.assertIsNone(log.ended_at)
            self.assertIsNone(log.revoked_at)
        self.assertEqual((await self.post(payload)).json(), {'status': 'accepted'})
        async with self.factory() as db:
            self.assertIsNotNone((await db.get(VideoCallLog, lid)).ended_at)

    async def test_wrong_identity_does_not_record_doctor_entry(self):
        lid = await self.log()
        for identity in (f'doctor:{uuid4()}', f'patient:{self.patient_id}', 'agent:test'):
            self.assertEqual((await self.post(await self.payload(lid, identity=identity))).status_code, 200)
        async with self.factory() as db:
            self.assertEqual(await doctor_opened_sessions([await db.get(VideoCallLog, lid)], db), set())

    async def test_early_opening_works_with_existing_call_log_columns(self):
        lid = await self.log()
        # Mô hình và DDL kiểm thử không có cột mới; không cần migration mở phòng.
        self.assertNotIn('doctor_joined_at', VideoCallLog.__table__.columns)
        async with self.engine.begin() as conn:
            columns = (await conn.execute(text("SELECT column_name FROM information_schema.columns "
                "WHERE table_schema=:schema AND table_name='video_call_logs'"), {'schema': self.schema})).scalars().all()
            self.assertNotIn('doctor_joined_at', columns)
        async with self.factory() as db:
            self.assertEqual(await doctor_opened_sessions([await db.get(VideoCallLog, lid)], db), set())
        self.assertEqual((await self.post(await self.payload(lid, identity=f'doctor:{self.doctor_id}'))).status_code, 200)
        async with self.factory() as db:
            self.assertEqual(await doctor_opened_sessions([await db.get(VideoCallLog, lid)], db), {lid})

    async def test_rejects_missing_wrong_expired_signature_and_modified_body(self):
        lid = await self.log(); payload = await self.payload(lid)
        raw = json.dumps(payload).encode()
        tokens = ['', 'not-a-jwt', self.signature(raw, secret='wrong-signing-key'),
                  self.signature(raw, ttl=timedelta(minutes=-10)), self.signature(raw+b' ')]
        for token in tokens:
            self.assertEqual((await self.post(body=raw, authorization=token)).status_code, 401)
        self.assertEqual(await self.receipt_count(), 0)
        async with self.factory() as db:
            self.assertIsNone((await db.get(VideoCallLog, lid)).patient_joined_at)

    async def test_rejects_bad_body_and_oversize_before_database_write(self):
        self.assertEqual((await self.post(body=b'{')).status_code, 400)
        self.assertEqual((await self.post(body=b'\xff')).status_code, 400)
        self.assertEqual((await self.post(body=b' '*262145)).status_code, 413)
        self.assertEqual((await self.post({}, headers={'Content-Type':'text/plain'})).status_code, 415)
        lid = await self.log(); payload = await self.payload(lid); payload['id'] = ''
        self.assertEqual((await self.post(payload)).status_code, 400)
        self.assertEqual(await self.receipt_count(), 0)

    async def test_conflicting_event_id_never_overwrites_evidence(self):
        lid = await self.log(); payload = await self.payload(lid)
        self.assertEqual((await self.post(payload)).status_code, 200)
        payload['event'] = 'room_finished'
        self.assertEqual((await self.post(payload)).status_code, 409)
        self.assertEqual(await self.receipt_count(), 1)

    async def test_other_participants_and_room_finished_do_not_prove_absence(self):
        lid = await self.log()
        async with self.factory() as db:
            (await db.get(VideoCallLog, lid)).patient_token_issued = True
            await db.commit()
        for identity in (f'doctor:{self.doctor_id}', f'patient:{uuid4()}', 'agent:test'):
            self.assertEqual((await self.post(await self.payload(lid, identity=identity))).status_code, 200)
        for kind in ('room_finished','participant_left','participant_connection_aborted'):
            self.assertEqual((await self.post(await self.payload(lid, kind=kind))).status_code, 200)
        await self.overdue()
        with patch('app.services.appointment_attendance.room_participants', AsyncMock(return_value=set())):
            with self.assertRaises(HTTPException) as error: await self.mark()
        self.assertEqual(error.exception.status_code, 409)
        async with self.factory() as db:
            self.assertIsNone((await db.get(VideoCallLog,lid)).patient_joined_at)
            row = await AppointmentRepository(db).get(self.appt_id)
            with patch('app.services.appointment_metadata.DentAIClient.get_appointment_metadata', AsyncMock(return_value={})):
                output = (await appointment_outputs([row], db, self.actor()))[0]
            self.assertTrue(output.attendance_verification_pending)
            self.assertFalse(output.can_mark_no_show)
        await self.assert_unchanged()

    async def test_delayed_old_revision_event_is_kept_only_on_original_call(self):
        lid = await self.log(ended=True)
        payload = await self.payload(lid)
        await self.reschedule_and_confirm(); await self.overdue()
        self.assertEqual((await self.post(payload)).status_code, 200)
        with patch('app.services.notification_service.NotificationService.publish', AsyncMock()): await self.mark()
        async with self.factory() as db:
            self.assertEqual((await db.get(Appointment, self.appt_id)).status.value, 'no_show')
            old = await db.get(VideoCallLog, lid)
            self.assertEqual(old.schedule_revision, 0)
            self.assertIsNotNone(old.patient_joined_at)

    async def test_out_of_order_track_and_join_events_keep_earliest_attendance(self):
        lid = await self.log()
        now = int(datetime.now(timezone.utc).timestamp())
        for kind, at in (('track_published',now), ('participant_left',now+1), ('participant_joined',now-1)):
            self.assertEqual((await self.post(await self.payload(lid, kind=kind, at=at))).status_code, 200)
        async with self.factory() as db:
            self.assertEqual(int((await db.get(VideoCallLog,lid)).patient_joined_at.timestamp()), now-1)

    async def test_concurrent_duplicate_events_commit_once(self):
        payload = await self.payload(await self.log())
        responses = await asyncio.wait_for(asyncio.gather(self.post(payload), self.post(payload)), 10)
        self.assertEqual({r.json()['status'] for r in responses}, {'accepted','duplicate'})
        self.assertEqual(await self.receipt_count(), 1)

    async def test_database_failure_rolls_back_receipt_and_allows_retry(self):
        lid = await self.log(); payload = await self.payload(lid)
        async def broken_session():
            async with self.factory() as db:
                with patch.object(db, 'commit', AsyncMock(side_effect=RuntimeError('database unavailable'))):
                    yield db
        self.app.dependency_overrides[get_db] = broken_session
        self.assertEqual((await self.post(payload)).status_code, 500)
        self.assertEqual(await self.receipt_count(), 0)
        async with self.factory() as db:
            self.assertIsNone((await db.get(VideoCallLog,lid)).patient_joined_at)
        async def working_session():
            async with self.factory() as db: yield db
        self.app.dependency_overrides[get_db] = working_session
        self.assertEqual((await self.post(payload)).json(), {'status':'accepted'})

    async def test_missing_events_and_legacy_session_are_not_treated_as_absence(self):
        await self.overdue(); lid = await self.log(ended=True)
        for marker in (True, None):
            async with self.factory() as db:
                (await db.get(VideoCallLog,lid)).patient_token_issued = marker
                await db.commit()
            with self.assertRaises(HTTPException) as error: await self.mark()
            self.assertEqual(error.exception.status_code, 409)
            await self.assert_unchanged()

    async def test_signing_failure_rolls_back_new_session_and_token_marker(self):
        for attempt in range(2):
            if attempt:
                await self.log()
            async with self.factory() as db:
                actor = await db.get(User,self.patient_id)
                with patch('app.services.video_service.check_linked_user', AsyncMock()), \
                     patch('app.services.video_service.ensure_room', AsyncMock()), \
                     patch('app.services.video_service.room_exists', AsyncMock(return_value=True)), \
                     patch('app.services.video_service.generate_token', side_effect=RuntimeError('token error')):
                    with self.assertRaises(RuntimeError):
                        await VideoService(AppointmentRepository(db), VideoCallRepository(db)).join(self.appt_id,actor)
            async with self.factory() as db:
                log = await VideoCallRepository(db).get_ongoing(self.appt_id)
                if attempt:
                    self.assertFalse(log.patient_token_issued)
                else:
                    self.assertIsNone(log)

    async def test_unknown_rooms_and_unsupported_events_are_ignored(self):
        payload = await self.payload(await self.log())
        payload['room']['name'] = 'unrelated-room'
        self.assertEqual((await self.post(payload)).json(), {'status':'ignored'})
        payload['event'] = 'egress_ended'
        self.assertEqual((await self.post(payload)).json(), {'status':'ignored'})
        self.assertEqual(await self.receipt_count(), 0)

    async def test_migration_preserves_unknown_legacy_calls_and_guards_downgrade(self):
        from alembic.migration import MigrationContext
        from alembic.operations import Operations
        lid = await self.log(attended=True,ended=True)
        spec = spec_from_file_location('event_migration', 'alembic/versions/o3e4f5a6b7c8_livekit_attendance_events.py')
        migration = module_from_spec(spec); spec.loader.exec_module(migration)
        def invoke(conn, method):
            with Operations.context(MigrationContext.configure(conn)): method()
        async with self.engine.begin() as conn:
            await conn.execute(text('DROP TABLE livekit_events'))
            await conn.execute(text('ALTER TABLE video_call_logs DROP COLUMN patient_token_issued'))
            await conn.run_sync(lambda sync: invoke(sync,migration.upgrade))
            old = (await conn.execute(text('SELECT patient_token_issued,patient_joined_at FROM video_call_logs WHERE id=:id'), {'id':lid})).one()
            self.assertIsNone(old.patient_token_issued)
            self.assertIsNotNone(old.patient_joined_at)
            await conn.run_sync(lambda sync: invoke(sync,migration.downgrade))
            await conn.run_sync(lambda sync: invoke(sync,migration.upgrade))
            await conn.execute(text('UPDATE video_call_logs SET patient_token_issued=true'))
            with self.assertRaises(RuntimeError): await conn.run_sync(lambda sync: invoke(sync,migration.downgrade))

    async def serve_webhook(self, reject):
        import uvicorn
        @self.app.middleware('http')
        async def availability(request, call_next):
            if reject['value']:
                return httpx_to_response()
            return await call_next(request)
        server = uvicorn.Server(uvicorn.Config(self.app, host='0.0.0.0',port=18089,log_level='error',lifespan='off'))
        task = asyncio.create_task(server.serve())
        async def ready():
            while not server.started:
                if task.done(): await task
                await asyncio.sleep(.02)
        await asyncio.wait_for(ready(),5)
        return server,task

    @unittest.skipUnless(os.getenv('LIVEKIT_EVENT_TEST_URL'), 'Requires LiveKit with signed webhook delivery to port 18089')
    async def test_real_livekit_events_keep_short_call_without_browser_polling(self):
        await self.real_call(reject_events=False)

    @unittest.skipUnless(os.getenv('LIVEKIT_EVENT_TEST_URL'), 'Requires LiveKit with signed webhook delivery to port 18089')
    async def test_real_livekit_missing_webhook_blocks_absence_until_retry_arrives(self):
        await self.real_call(reject_events=True)

    async def real_call(self, *, reject_events):
        from livekit import rtc
        from app.utils.livekit_client import room_exists,close_room
        reject = {'value':reject_events}
        server,task = await self.serve_webhook(reject)
        patient,doctor = rtc.Room(),rtc.Room()
        subscribed = asyncio.Event()
        doctor.on('track_subscribed',lambda *args: subscribed.set())
        name = None
        url = os.environ['LIVEKIT_EVENT_TEST_URL']
        with patch.object(settings,'LIVEKIT_URL',url):
            try:
                async def join(uid):
                    async with self.factory() as db:
                        actor = await db.get(User,uid)
                        with patch('app.services.video_service.check_linked_user',AsyncMock()):
                            return await VideoService(AppointmentRepository(db),VideoCallRepository(db)).join(self.appt_id,actor)
                pa,da = await join(self.patient_id),await join(self.doctor_id)
                name = pa['room_name']
                await asyncio.wait_for(patient.connect(url,pa['token']),15)
                await asyncio.wait_for(doctor.connect(url,da['token']),15)
                source = rtc.AudioSource(48000,1)
                await patient.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track('test',source))
                # CONNECTED ở SDK chưa đủ: gửi RTP và chờ đầu kia nhận track media thật.
                for _ in range(100):
                    await source.capture_frame(rtc.AudioFrame.create(48000,1,480))
                await asyncio.wait_for(source.wait_for_playout(),5)
                await asyncio.wait_for(subscribed.wait(),10)
                # Không có polling từ trình duyệt: chỉ webhook server được lưu bằng chứng.
                await patient.disconnect(); await doctor.disconnect()
                await self.overdue()
                with self.assertRaises(HTTPException) as error: await self.mark()
                self.assertEqual(error.exception.status_code,409)
                if reject_events:
                    self.assertIn('Chưa đủ dữ liệu',error.exception.detail)
                    self.assertEqual(await self.receipt_count(),0)
                    reject['value'] = False
                async def persisted():
                    while True:
                        async with self.factory() as db:
                            log = await VideoCallRepository(db).get_latest(self.appt_id)
                            if log and log.patient_joined_at:
                                return
                        await asyncio.sleep(.1)
                await asyncio.wait_for(persisted(),35)
                with self.assertRaises(HTTPException) as error: await self.mark()
                self.assertEqual(error.exception.status_code,409)
                self.assertIn('đã tham gia',error.exception.detail)
                await self.assert_unchanged()
            finally:
                await patient.disconnect(); await doctor.disconnect()
                try:
                    if name and await room_exists(name): await close_room(name)
                finally:
                    server.should_exit = True
                    await asyncio.wait_for(task,10)


def httpx_to_response():
    from starlette.responses import Response
    return Response(status_code=503)
