"""Gap metadata phải bền vững, chống trùng và giữ quyền theo lịch hẹn."""
import os
import asyncio
import unittest
from uuid import uuid4
from sqlalchemy import select
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.models.transcript_gap import TranscriptGap
from app.models.video_call_log import VideoCallLog
from app.models.appointment import Appointment
from app.models.user import UserRole
from datetime import datetime, timezone
import tests.test_transcript_ordering_postgres as fixtures


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class TranscriptGapTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixtures.TranscriptOrderingPostgresTests.asyncSetUp
    asyncTearDown = fixtures.TranscriptOrderingPostgresTests.asyncTearDown

    def payload(self, **updates):
        return {"event_id": str(uuid4()), "worker_id": str(uuid4()), "room_name": self.room,
                "publication_id": "synthetic-publication", "speaker": "patient", "version": 1,
                "start_ts": 1790000000.0, "end_ts": 1790000001.0,
                "dropped_duration_ms": 1000, "dropped_frames": 50, "gap_count": 1,
                "recovered": False, **updates}

    async def send(self, value, secret=None):
        return await self.client.post('/api/v1/calls/transcript-gaps', json=value,
            headers={'X-Internal-Secret': settings.INTERNAL_API_SECRET if secret is None else secret})

    async def test_duplicate_and_late_metadata_do_not_duplicate_or_reopen_a_gap(self):
        value = self.payload()
        self.assertEqual((await self.send(value)).status_code, 200)
        self.assertEqual((await self.send(value)).status_code, 200)
        final = {**value, 'version': 3, 'recovered': True}
        self.assertEqual((await self.send(final)).status_code, 200)
        self.assertEqual((await self.send({**value, 'version': 2})).status_code, 200)
        async with self.factory() as db:
            rows = (await db.scalars(select(TranscriptGap))).all()
            self.assertEqual(len(rows), 1)
            self.assertEqual((rows[0].version, rows[0].recovered), (3, True))

    async def test_new_episode_can_reopen_summary_but_counters_cannot_decrease(self):
        value = self.payload(recovered=True)
        await self.send(value)
        self.assertEqual((await self.send({**value, 'version': 2, 'recovered': False})).status_code, 409)
        next_episode = {**value, 'version': 3, 'recovered': False, 'gap_count': 2,
                        'dropped_frames': 100, 'dropped_duration_ms': 2000, 'end_ts': value['end_ts'] + 3}
        self.assertEqual((await self.send(next_episode)).status_code, 200)
        self.assertEqual((await self.send({**next_episode, 'version': 4, 'dropped_frames': 99})).status_code, 409)

    async def test_same_version_different_body_or_source_is_rejected(self):
        value = self.payload()
        await self.send(value)
        for changes in ({'recovered': True}, {'worker_id': str(uuid4())}, {'room_name': self.rejoined_room}, {'speaker': 'doctor'}):
            self.assertEqual((await self.send({**value, **changes})).status_code, 409)

    async def test_secret_recorded_room_revocation_and_payload_validation(self):
        value = self.payload()
        self.assertEqual((await self.send(value, 'invalid-test-secret')).status_code, 401)
        self.assertEqual((await self.send({**value, 'room_name': 'unrecorded'})).status_code, 400)
        self.assertEqual((await self.send({**value, 'room_name': f'appointment-{self.appointment_id}-session-{uuid4().hex}'})).status_code, 403)
        for changes in ({'speaker': 'admin'}, {'dropped_frames': 0}, {'end_ts': value['start_ts']-1}, {'audio': 'forbidden'}):
            self.assertEqual((await self.send({**value, **changes})).status_code, 422)
        async with self.factory() as db:
            room = await db.scalar(select(VideoCallLog).where(VideoCallLog.room_id == self.room))
            room.revoked_at = datetime.now(timezone.utc)
            room.end_reason = 'account_locked'
            await db.commit()
        self.assertEqual((await self.send(value)).status_code, 403)

    async def test_reloaded_view_keeps_gaps_without_changing_legacy_transcript(self):
        value = self.payload(recovered=True)
        await self.send(value)
        self.app.dependency_overrides[get_current_user] = lambda: self.doctor
        path = f'/api/v1/calls/{self.appointment_id}'
        old = await self.client.get(path + '/transcript')
        view = await self.client.get(path + '/transcript-view')
        self.assertEqual(view.status_code, 200)
        self.assertEqual(view.headers['cache-control'], 'private, no-store')
        self.assertEqual(view.json()['segments'], old.json())
        self.assertEqual(view.json()['gaps'][0]['event_id'], value['event_id'])
        self.assertTrue((await self.client.get(path + '/transcript-view')).json()['gaps'][0]['recovered'])
        self.assertNotIn('worker_id', view.json()['gaps'][0])

    async def test_view_rejects_unrelated_role_and_foreign_room_and_separates_rejoin(self):
        await self.send(self.payload())
        path = f'/api/v1/calls/{self.appointment_id}/transcript-view'
        self.assertEqual((await self.client.get(path)).status_code, 401)
        self.app.dependency_overrides[get_current_user] = lambda: self.other
        self.assertEqual((await self.client.get(path)).status_code, 403)
        self.app.dependency_overrides[get_current_user] = lambda: self.patient
        self.assertEqual((await self.client.get(path)).status_code, 200)
        self.assertEqual((await self.client.get(path, params={'room_name': self.rejoined_room})).json()['gaps'], [])
        self.assertEqual((await self.client.get(path, params={'room_name': f'appointment-{self.appointment_id}-session-{uuid4().hex}'})).status_code, 404)
        self.assertEqual((await self.client.get(path, params={'room_name': f'appointment-{uuid4()}'})).status_code, 403)
        self.patient.role = UserRole.admin
        self.assertEqual((await self.client.get(path)).status_code, 403)

    async def test_old_doctor_loses_view_after_appointment_is_reassigned(self):
        await self.send(self.payload())
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appointment_id)
            appointment.doctor_id = self.other.id
            await db.commit()
        self.app.dependency_overrides[get_current_user] = lambda: self.doctor
        self.assertEqual((await self.client.get(f'/api/v1/calls/{self.appointment_id}/transcript-view')).status_code, 403)

    async def test_concurrent_updates_keep_the_highest_version_once(self):
        value = self.payload()
        responses = await asyncio.gather(*[self.send({**value, 'version': version,
            'dropped_frames': 50 + version, 'dropped_duration_ms': 1000 + version}) for version in (1, 5, 2, 4, 3)])
        self.assertEqual([r.status_code for r in responses], [200] * 5)
        async with self.factory() as db:
            rows = (await db.scalars(select(TranscriptGap))).all()
            self.assertEqual(len(rows), 1)
            self.assertEqual((rows[0].version, rows[0].dropped_frames), (5, 55))
