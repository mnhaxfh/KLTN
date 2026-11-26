"""ĐC-06: hộp thư, tiến trình hết hạn, tranh chấp và phục hồi PostgreSQL thật."""
import asyncio
import importlib.util
import json
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError

from app.api.notification_bridge import native_item
from app.models.appointment import Appointment
from app.models.appointment_change import AppointmentChangeEvent as Event, AppointmentChangeProposal as Proposal
from app.models.notification import Notification
from app.models.user import User
from app.schemas.appointment_change import ChangeRequestAction, ChangeRequestReject
from app.services.appointment_change import AppointmentChangeService
from app.services.appointment_change_expiry import expire_batch, expire_one
from tests.test_appointment_change_proposals import ChangeProposalPostgresTests


class ChangeSyncPostgresTests(ChangeProposalPostgresTests):
    async def notification_rows(self):
        async with self.factory() as db:
            return (await db.scalars(select(Notification))).all()

    async def test_request_steps_notify_once_and_replay_never_duplicates(self):
        row = await self.new_request()
        for _ in range(2):
            async with self.factory() as db:
                await AppointmentChangeService(db).act(row.id, "received", ChangeRequestAction(expected_request_version=0),
                    await db.get(User, self.receptions[0]))
        for _ in range(2):
            async with self.factory() as db:
                await AppointmentChangeService(db).act(row.id, "rejected", ChangeRequestReject(
                    expected_request_version=1, note_internal="GHI CHÚ RIÊNG", patient_message="Giữ lịch cũ."),
                    await db.get(User, self.receptions[0]))
        rows = await self.notification_rows()
        self.assertEqual(len(rows), 12)
        self.assertEqual({n.user_id for n in rows}, {self.patients[0], self.doctors[0], *self.receptions[:2]})
        self.assertEqual({n.data['action'] for n in rows}, {'change_requested', 'change_received', 'change_request_rejected'})
        self.assertEqual(len({(n.user_id, n.data['event_id']) for n in rows}), 12)
        self.assertNotIn("RIÊNG", json.dumps([dict(content=n.content, data=n.data) for n in rows]))
        await self.assert_original()

    async def test_request_notification_failure_rolls_back_request_and_event(self):
        with patch('app.services.appointment_change_notifications.stage_notifications', AsyncMock(side_effect=RuntimeError('test-only'))):
            with self.assertRaises(RuntimeError):
                await self.new_request()
        self.assertEqual(await self.notification_rows(), [])
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(Event)), 0)

    async def test_superseded_request_still_notifies_original_doctor_without_granting_access(self):
        row = await self.new_request()
        await self.mutate(Appointment, self.ident, doctor_id=self.doctors[1], schedule_revision=3)
        from app.schemas.appointment_change import ChangeRequestCreate
        async with self.factory() as db:
            await AppointmentChangeService(db).create(self.ident, ChangeRequestCreate(kind='doctor_change',
                expected_schedule_revision=3, reason_internal='Yêu cầu mới riêng'), uuid4(),
                await db.get(User, self.doctors[1]))
        notifications = [n for n in await self.notification_rows() if n.user_id == self.doctors[0] and n.data['action'] == 'change_superseded']
        self.assertEqual(len(notifications), 1)
        self.assertEqual(notifications[0].data['change_request_id'], str(row.id))

    async def test_offline_publish_still_has_durable_inbox_and_exact_target_for_three_roles(self):
        self.publish.side_effect = RuntimeError('test-only')
        row = await self.new_request()
        notifications = await self.notification_rows()
        self.assertEqual(len(notifications), 4)
        for role in ('patient', 'doctor', 'receptionist'):
            item = native_item(notifications[0], role)
            self.assertEqual(item['target'], '/appointments?appointment_id=' + str(self.ident))
        self.assertEqual(native_item(notifications[0], 'admin')['target'], '/receptionist/schedules')
        self.assertEqual({n.data['change_request_id'] for n in notifications}, {str(row.id)})

    async def expired_proposal(self):
        prop = await self.make()
        await self.mutate(Proposal, prop.id, expires_at=datetime.now(timezone.utc) - timedelta(seconds=1))
        return prop

    async def test_expiry_restart_and_parallel_workers_emit_one_event_per_recipient(self):
        prop = await self.expired_proposal()
        results = await asyncio.gather(expire_batch(self.factory), expire_batch(self.factory))
        self.assertEqual(sum(results), 1)
        self.assertEqual(await expire_batch(self.factory), 0)
        async with self.factory() as db:
            stored = await db.get(Proposal, prop.id)
            events = (await db.scalars(select(Event).where(Event.action == 'proposal_expired'))).all()
            self.assertEqual((stored.status, len(events), events[0].actor_id), ('expired', 1, None))
        rows = await self.notification_rows()
        expired = [n for n in rows if n.data['action'] == 'change_expired']
        self.assertEqual(len(expired), 4)
        self.assertEqual(len({n.user_id for n in expired}), 4)
        await self.assert_original()

    async def test_future_proposal_not_expired_or_mutated(self):
        prop = await self.make()
        self.assertFalse(await expire_one(prop.id, self.ident, self.factory))
        self.assertEqual(await expire_batch(self.factory), 0)
        async with self.factory() as db:
            self.assertEqual((await db.get(Proposal, prop.id)).status, 'awaiting_patient')

    async def test_expiry_and_patient_confirmation_race_has_one_terminal_event(self):
        prop = await self.expired_proposal()
        results = await asyncio.gather(expire_one(prop.id, self.ident, self.factory), self.decide(prop), return_exceptions=True)
        from fastapi import HTTPException
        self.assertTrue(any(isinstance(r, HTTPException) and r.status_code == 409 for r in results))
        async with self.factory() as db:
            self.assertEqual((await db.get(Proposal, prop.id)).status, 'expired')
            self.assertEqual(await db.scalar(select(func.count()).select_from(Event).where(Event.action == 'proposal_expired')), 1)
        self.assertEqual(len([n for n in await self.notification_rows() if n.data['action'] == 'change_expired']), 4)
        self.assertEqual((await self.counts())[:2], (0, 0))
        await self.assert_original()

    async def test_expiry_rolls_back_if_notification_cannot_be_saved_and_recovers_next_run(self):
        prop = await self.expired_proposal()
        before = await self.counts()
        with patch('app.services.appointment_change_notifications.stage_notifications', AsyncMock(side_effect=RuntimeError('test-only'))):
            with self.assertRaises(RuntimeError):
                await expire_one(prop.id, self.ident, self.factory)
        self.assertEqual(await self.counts(), before)
        self.assertEqual(await expire_batch(self.factory), 1)
        await self.assert_original()

    async def test_applied_or_replaced_proposal_never_gets_expired(self):
        prop = await self.make()
        await self.decide(prop)
        await self.mutate(Proposal, prop.id, expires_at=datetime.now(timezone.utc) - timedelta(seconds=1))
        self.assertFalse(await expire_one(prop.id, self.ident, self.factory))
        self.assertEqual(await expire_batch(self.factory), 0)
        async with self.factory() as db:
            self.assertEqual((await db.get(Proposal, prop.id)).status, 'applied')
            self.assertEqual((await db.get(Appointment, self.ident)).schedule_revision, 3)

    async def test_expiry_skips_locked_appointment_then_catches_up(self):
        prop = await self.expired_proposal()
        async with self.factory() as db:
            await db.scalar(select(Appointment).where(Appointment.id == self.ident).with_for_update())
            self.assertFalse(await asyncio.wait_for(expire_one(prop.id, self.ident, self.factory), 2))
        self.assertEqual(await expire_batch(self.factory), 1)

    async def test_recomputed_cutoff_expires_legacy_long_deadline(self):
        prop = await self.make()
        start = datetime.now(timezone.utc) + timedelta(minutes=20)
        from app.models.appointment_change import AppointmentChangeRequest
        await self.mutate(Appointment, self.ident, scheduled_at=start)
        await self.mutate(AppointmentChangeRequest, prop.request_id, original_scheduled_at=start)
        await self.mutate(Proposal, prop.id, scheduled_at=start)  # expires_at cũ tận năm 2035
        self.assertEqual(await expire_batch(self.factory), 1)
        async with self.factory() as db:
            self.assertEqual((await db.get(Proposal, prop.id)).status, 'expired')

    async def test_migration_upgrade_keeps_history_and_downgrade_guards_system_audit(self):
        path = Path(__file__).resolve().parents[1] / 'alembic/versions/t8d9e0f1a2b3_change_expiry_system_actor.py'
        spec = importlib.util.spec_from_file_location('dc06_migration', path)
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)
        async with self.engine.begin() as conn:
            await conn.execute(text('ALTER TABLE appointment_change_events DROP CONSTRAINT ck_change_event_system_actor'))
            await conn.execute(text('ALTER TABLE appointment_change_events ALTER COLUMN actor_id SET NOT NULL'))
            def migrate(sync):
                with Operations.context(MigrationContext.configure(sync)):
                    migration.upgrade()
            await conn.run_sync(migrate)
        prop = await self.expired_proposal()
        self.assertEqual(await expire_batch(self.factory), 1)
        async with self.engine.begin() as conn:
            def downgrade(sync):
                with Operations.context(MigrationContext.configure(sync)):
                    migration.downgrade()
            with self.assertRaises(RuntimeError):
                await conn.run_sync(downgrade)
        async with self.factory() as db:
            db.add(Event(request_id=prop.request_id, version=99, actor_id=None, action='created'))
            with self.assertRaises(IntegrityError):
                await db.commit()


def load_tests(loader, tests, pattern):
    return unittest.TestSuite(ChangeSyncPostgresTests(name) for name in ChangeSyncPostgresTests.__dict__ if name.startswith('test_'))
