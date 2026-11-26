"""API snapshot gửi thư chỉ cho phép dịch vụ dentAI đã ký yêu cầu."""

import hashlib
import hmac
import json
import os
import time
import unittest
from datetime import UTC, datetime
from uuid import uuid4

import httpx
from app.api.appointment_email import router
from app.core.config import settings
from app.db.session import get_db
from app.models.video_call_log import VideoCallLog
from fastapi import FastAPI

from tests import test_webhook_outbox as fixtures


@unittest.skipUnless(
    os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng"
)
class AppointmentEmailStateTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixtures.WebhookOutboxTests.asyncSetUp
    asyncTearDown = fixtures.WebhookOutboxTests.asyncTearDown

    async def request(self, changes=None, *, signed=True, timestamp=None):
        app = FastAPI()
        app.include_router(router)

        async def database():
            async with self.factory() as db:
                yield db

        app.dependency_overrides[get_db] = database
        body = json.dumps(
            {"appointment_id": str(self.appt_id), **(changes or {})}
        ).encode()
        timestamp = str(timestamp if timestamp is not None else int(time.time()))
        headers = {"Content-Type": "application/json", "X-DentAI-Timestamp": timestamp}
        if signed:
            headers["X-DentAI-Signature"] = hmac.new(
                settings.TELEMEDICINE_WEBHOOK_SECRET.encode(),
                timestamp.encode() + b"." + body,
                hashlib.sha256,
            ).hexdigest()
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            return await client.post(
                "/integrations/dentai/appointment-email-state",
                content=body,
                headers=headers,
            )

    async def test_signed_snapshot_contains_only_minimum_non_clinical_state(self):
        response = await self.request()
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(data["appointment_id"], str(self.appt_id))
        self.assertEqual(data["status"], "confirmed")
        self.assertTrue(data["participants_active"])
        self.assertFalse(data["call_started"])
        self.assertEqual(
            set(data),
            {
                "appointment_id",
                "status",
                "scheduled_at",
                "duration_minutes",
                "patient_external_id",
                "doctor_external_id",
                "participants_active",
                "call_started",
                "sequence",
            },
        )

    async def test_missing_or_expired_signature_is_rejected(self):
        self.assertEqual((await self.request(signed=False)).status_code, 401)
        self.assertEqual(
            (await self.request(timestamp=int(time.time()) - 120)).status_code, 401
        )

    async def test_unknown_or_malformed_id_and_extra_fields_are_rejected(self):
        self.assertEqual(
            (await self.request({"appointment_id": str(uuid4())})).status_code, 404
        )
        self.assertEqual(
            (await self.request({"appointment_id": "not-a-uuid"})).status_code, 422
        )
        self.assertEqual((await self.request({"status": "confirmed"})).status_code, 422)

    async def test_participant_presence_only_counts_current_non_revoked_session(self):
        now = datetime.now(UTC)
        async with self.factory() as db:
            db.add(
                VideoCallLog(
                    appointment_id=self.appt_id,
                    room_id="email-test",
                    started_at=now,
                    patient_joined_at=now,
                    doctor_user_id=self.doctor_id,
                    patient_user_id=self.patient_id,
                    schedule_revision=0,
                )
            )
            await db.commit()
        self.assertTrue((await self.request()).json()["call_started"])
        async with self.factory() as db:
            from sqlalchemy import update

            await db.execute(
                update(VideoCallLog)
                .where(VideoCallLog.appointment_id == self.appt_id)
                .values(ended_at=now)
            )
            await db.commit()
        self.assertFalse((await self.request()).json()["call_started"])
