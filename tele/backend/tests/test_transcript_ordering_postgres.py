"""Real PostgreSQL/HTTP transcript contracts; actor injection is not auth E2E.

Only ACCOUNT_LOCK_TEST_DATABASE_URL is used, with a fresh disposable schema.
No operational transcript/audio fixtures are required or committed.
"""

import asyncio
from datetime import datetime, timezone
import os
from uuid import uuid4
import unittest

from fastapi import FastAPI
import httpx
from sqlalchemy import func, select

from app.api import transcript
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.medical_record import MedicalRecord
from app.models.transcript_segment import TranscriptSegment
from app.models.video_call_log import VideoCallLog
from app.repositories.transcript_repository import TranscriptRepository
from tests import test_medical_record_access as fixtures


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class TranscriptOrderingPostgresTests(unittest.IsolatedAsyncioTestCase):
    asyncTearDown = fixtures.MedicalRecordAccessTests.asyncTearDown

    async def asyncSetUp(self):
        await fixtures.MedicalRecordAccessTests.asyncSetUp(self)
        self.room = f"appointment-{self.appointment_id}-session-{uuid4().hex}"
        self.rejoined_room = f"appointment-{self.appointment_id}-session-{uuid4().hex}"
        async with self.factory() as db:
            db.add_all([VideoCallLog(
                appointment_id=self.appointment_id, room_id=room,
                started_at=datetime.now(timezone.utc),
                doctor_user_id=self.doctor.id, patient_user_id=self.patient.id,
            ) for room in (self.room, self.rejoined_room)])
            old = await TranscriptRepository(db).create(
                self.appointment_id, "patient", "synthetic historical segment", 1_790_000_000.0, 1_790_000_001.0
            )
            self.historical_id = old.id
            self.historical_before = (old.start_ts, old.end_ts, old.created_at)
            self.medical_count = await db.scalar(select(func.count()).select_from(MedicalRecord))
        app = FastAPI()
        app.include_router(transcript.router, prefix="/api/v1")

        async def db_session():
            async with self.factory() as db:
                yield db

        app.dependency_overrides[get_db] = db_session
        self.app = app
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    async def ingest(self, index, *, start=None, room=None, headers=None):
        return await self.client.post("/api/v1/calls/transcript-segments", json={
            "room_name": room or self.room,
            "speaker": "doctor" if index % 2 else "patient",
            "text": f"synthetic utterance {index}",
            "start_ts": 1_790_000_000.0 + index if start is None else start,
            "end_ts": 1_790_000_500.0,
        }, headers={"X-Internal-Secret": settings.INTERNAL_API_SECRET} if headers is None else headers)

    async def test_concurrent_ingest_and_rejoin_sort_by_speech_time_without_loss_or_duplicates(self):
        responses = await asyncio.gather(*[
            self.ingest(i, room=self.rejoined_room if i > 180 else self.room)
            for i in (183, 3, 181, 5)
        ])
        self.assertEqual([r.status_code for r in responses], [201] * 4)
        # New SQL sessions prove the order is persisted, not held in a worker cache.
        async with self.factory() as db:
            rows = await TranscriptRepository(db).list_by_appointment(self.appointment_id)
            self.assertEqual([r.start_ts for r in rows],
                             [1_790_000_000.0 + i for i in (0, 3, 5, 181, 183)])
            self.assertEqual(len({r.id for r in rows}), 5)
            self.assertEqual({r.text for r in rows[1:]},
                             {f"synthetic utterance {i}" for i in (3, 5, 181, 183)})
            old = await db.get(TranscriptSegment, self.historical_id)
            self.assertEqual((old.start_ts, old.end_ts, old.created_at), self.historical_before)
            self.assertEqual(await db.scalar(select(func.count()).select_from(MedicalRecord)), self.medical_count)
        self.app.dependency_overrides[get_current_user] = lambda: self.doctor
        result = await self.client.get(f"/api/v1/calls/{self.appointment_id}/transcript")
        self.assertEqual(result.status_code, 200)
        self.assertEqual([r["start_ts"] for r in result.json()],
                         [1_790_000_000.0 + i for i in (0, 3, 5, 181, 183)])

    async def test_internal_secret_and_recorded_room_are_still_required(self):
        self.assertEqual((await self.ingest(3, headers={"X-Internal-Secret": "synthetic-invalid"})).status_code, 401)
        self.assertEqual((await self.ingest(3, room="unrecorded-room")).status_code, 400)
        unrecorded = f"appointment-{self.appointment_id}-session-{uuid4().hex}"
        self.assertEqual((await self.ingest(3, room=unrecorded)).status_code, 403)
        async with self.factory() as db:
            room = await db.scalar(select(VideoCallLog).where(VideoCallLog.room_id == self.room))
            room.revoked_at = datetime.now(timezone.utc)
            room.end_reason = "account_locked"
            await db.commit()
        self.assertEqual((await self.ingest(3)).status_code, 403)
        async with self.factory() as db:
            self.assertEqual(len(await TranscriptRepository(db).list_by_appointment(self.appointment_id)), 1)

    async def test_transcript_read_remains_bound_to_the_current_appointment(self):
        path = f"/api/v1/calls/{self.appointment_id}/transcript"
        self.assertEqual((await self.client.get(path)).status_code, 401)
        self.app.dependency_overrides[get_current_user] = lambda: self.other
        self.assertEqual((await self.client.get(path)).status_code, 403)
        self.app.dependency_overrides[get_current_user] = lambda: self.patient
        response = await self.client.get(path)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 1)

    async def test_fractional_epoch_seconds_round_trip_without_precision_loss(self):
        expected = 1_790_000_183.065
        self.assertEqual((await self.ingest(183, start=expected)).status_code, 201)
        async with self.factory() as db:
            rows = await TranscriptRepository(db).list_by_appointment(self.appointment_id)
            self.assertEqual(rows[-1].start_ts, expected)
        self.app.dependency_overrides[get_current_user] = lambda: self.doctor
        response = await self.client.get(f"/api/v1/calls/{self.appointment_id}/transcript")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()[-1]["start_ts"], expected)


if __name__ == "__main__":
    unittest.main()
