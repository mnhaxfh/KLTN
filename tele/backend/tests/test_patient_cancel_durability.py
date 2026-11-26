"""Hồi quy review ĐC-06: tự hủy, mất ACK, thông báo và rollback PostgreSQL."""
import asyncio
import json
import unittest
from unittest.mock import AsyncMock, patch

from sqlalchemy import func, select

from app.api.appointment import router as appointment_router
from app.models.appointment import Appointment
from app.models.appointment_change import AppointmentChangeEvent as Event, AppointmentChangeProposal as Proposal
from app.models.notification import Notification
from app.models.webhook_outbox import WebhookOutbox
from tests.test_appointment_change_proposals import ChangeProposalPostgresTests


class PatientCancelDurabilityTests(ChangeProposalPostgresTests):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.app.include_router(appointment_router, prefix='/api/v1')
        self.actor_id = self.patients[0]
        self.cancel_payload = dict(status='cancelled', cancel_reason='Bệnh nhân không thể tham gia')

    async def cancel(self, **payload):
        return await self.client.put(f'/api/v1/appointments/{self.ident}/status',
            json={**self.cancel_payload, **payload})

    async def cancellation_state(self):
        async with self.factory() as db:
            row = await db.get(Appointment, self.ident)
            notifications = (await db.scalars(select(Notification).where(
                Notification.data['action'].astext == 'cancelled'))).all()
            outboxes = (await db.scalars(select(WebhookOutbox))).all()
            events = (await db.scalars(select(Event))).all()
            self.assertEqual(row.status, 'cancelled')
            self.assertEqual((row.cancellation_source, row.cancelled_by_id, row.cancel_reason),
                ('patient', self.patients[0], self.cancel_payload['cancel_reason']))
            recipients = {self.patients[0], self.doctors[0], *self.receptions[:2]}
            self.assertEqual({n.user_id for n in notifications}, recipients)
            self.assertEqual(len(notifications), len(recipients))
            self.assertEqual(len({n.data['event_id'] for n in notifications}), 1)
            self.assertEqual(len(outboxes), 1)
            self.assertEqual(json.loads(outboxes[0].raw_body)['data']['notification_source'], 'tele')
            return len(notifications), len(outboxes), len(events)

    async def test_websocket_failure_after_commit_still_returns_success_and_preserves_all_recipients(self):
        prop = await self.make()
        self.publish.side_effect = RuntimeError('WebSocket kiểm thử mất kết nối')
        response = await self.cancel()
        self.assertEqual(response.status_code, 200, response.text)
        first = await self.cancellation_state()
        replay = await self.cancel()
        self.assertEqual(replay.status_code, 200, replay.text)
        self.assertEqual(await self.cancellation_state(), first)
        async with self.factory() as db:
            self.assertEqual((await db.get(Proposal, prop.id)).status, 'superseded')
        self.assertEqual(first[2], 3)

    async def test_notification_storage_failure_rolls_back_cancellation_workflow_slot_and_outbox(self):
        await self.make()
        before = await self.counts()
        with patch('app.services.appointment_change_notifications.stage_notifications',
                   AsyncMock(side_effect=RuntimeError('Không lưu được thông báo kiểm thử'))):
            with self.assertRaises(RuntimeError):
                await self.cancel()
        self.assertEqual(await self.counts(), before)
        await self.assert_original()
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(Event)), 2)
            self.assertEqual((await db.scalar(select(Proposal))).status, 'awaiting_patient')

    async def test_concurrent_patient_cancellations_have_one_result_event_and_notification_set(self):
        await self.make()
        replies = await asyncio.gather(self.cancel(), self.cancel())
        self.assertEqual([r.status_code for r in replies], [200, 200], [r.text for r in replies])
        self.assertEqual((await self.cancellation_state())[2], 3)

    async def test_replay_with_different_reason_cannot_overwrite_existing_cancellation(self):
        await self.make()
        self.assertEqual((await self.cancel()).status_code, 200)
        before = await self.cancellation_state()
        response = await self.cancel(cancel_reason='Nội dung gửi lại khác')
        self.assertEqual(response.status_code, 409, response.text)
        self.assertEqual(await self.cancellation_state(), before)

    async def test_other_patient_cannot_replay_or_discover_cancellation(self):
        await self.make()
        self.assertEqual((await self.cancel()).status_code, 200)
        before = await self.cancellation_state()
        self.actor_id = self.patients[1]
        self.assertEqual((await self.cancel()).status_code, 403)
        self.assertEqual(await self.cancellation_state(), before)

    async def test_cancellation_without_change_request_is_also_durable(self):
        self.assertEqual((await self.cancel()).status_code, 200)
        self.assertEqual((await self.cancellation_state())[2], 0)


def load_tests(loader, tests, pattern):
    return unittest.TestSuite(PatientCancelDurabilityTests(name)
        for name in PatientCancelDurabilityTests.__dict__ if name.startswith('test_'))
