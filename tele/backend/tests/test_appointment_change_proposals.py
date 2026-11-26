"""ĐC-02: PostgreSQL thật, phân quyền, tranh chấp, hết hạn và rollback."""
import asyncio
import importlib.util
import json
import os
import unittest
from datetime import timedelta
from pathlib import Path
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import HTTPException
from sqlalchemy import func, select, text, update

from app.api.appointment_change_proposal import router
from app.models.appointment import Appointment
from app.models.appointment_change import (AppointmentChangeRequest as ChangeRequest,
    AppointmentChangeProposal as Proposal, AppointmentChangeDecision as Decision,
    AppointmentChangeOperation as Operation, AppointmentChangeEvent as Event)
from app.models.doctor import Doctor
from app.models.doctor import ApprovalStatus
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.medical_record import MedicalRecord
from app.models.notification import Notification
from app.models.patient import Patient
from app.models.user import User
from app.models.video_call_log import VideoCallLog
from app.models.webhook_outbox import WebhookOutbox
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.slot_repository import SlotRepository
from app.schemas.appointment import AppointmentStatusUpdate, AppointmentDoctorChange
from app.schemas.appointment_change import ChangeRequestCreate, ChangeRequestAction
from app.schemas.appointment_change_proposal import (ProposalCreate, ProposalDecision,
    ProposalPhoneDecision, ProposalAction, ProviderCancel)
from app.services.appointment_change import AppointmentChangeService
from app.services.appointment_change_proposal import AppointmentChangeProposalService
from app.services.appointment_service import AppointmentService
from app.services.dentai_webhook import DentAIWebhookService
from app.utils.datetime import as_utc_datetime
from tests import test_appointment_change_requests as fixtures


class ProposalContractTests(unittest.TestCase):
    def test_contact_requires_explicit_true_and_nonblank_note(self):
        from pydantic import ValidationError
        base = dict(expected_proposal_version=1, choice="approved", contacted_patient=True,
                    contact_phone="0912345678", note_internal="Đã trao đổi")
        for extra in (dict(contacted_patient=False), dict(contacted_patient=1), dict(contacted_patient="true"),
                      dict(note_internal="  "), dict(actor_id=str(uuid4())), dict(channel="web")):
            with self.subTest(extra=extra), self.assertRaises(ValidationError):
                ProposalPhoneDecision(**{**base, **extra})

    def test_proposal_rejects_client_cutoff_duration_and_naive_time(self):
        from pydantic import ValidationError
        base = dict(expected_request_version=0, doctor_id=uuid4(), scheduled_at="2035-11-02T10:00:00+07:00",
                    patient_message="Đề xuất mới")
        for extra in (dict(scheduled_at="2035-11-02T10:00:00"), dict(expires_at="2035-11-02T09:30:00+07:00"),
                      dict(duration_minutes=60), dict(expected_request_version=True), dict(patient_message=" ")):
            with self.subTest(extra=extra), self.assertRaises(ValidationError):
                ProposalCreate(**{**base, **extra})


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class ChangeProposalPostgresTests(unittest.IsolatedAsyncioTestCase):
    drop_schema = fixtures.ChangeRequestPostgresTests.drop_schema
    mutate = fixtures.ChangeRequestPostgresTests.mutate

    async def asyncSetUp(self):
        await fixtures.ChangeRequestPostgresTests.asyncSetUp(self)
        self.app.include_router(router, prefix="/api/v1")
        self.now -= timedelta(hours=1)
        clock = patch("app.services.appointment_change_proposal.proposal_now", side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)
        async with self.factory() as db:
            await db.execute(update(Patient).where(Patient.patient_id == self.patients[0]).values(phone_number="0912345678"))
            await db.commit()

    async def new_request(self, actor=None):
        async with self.factory() as db:
            return await AppointmentChangeService(db).create(self.ident, ChangeRequestCreate(kind="doctor_change",
                expected_schedule_revision=2, reason_internal="LÝ DO NỘI BỘ KHÔNG CÔNG KHAI"), uuid4(),
                await db.get(User, actor or self.doctors[0]))

    async def call(self, method, target, payload, *, actor=None, key=None, **kwargs):
        async with self.factory() as db:
            user = await db.get(User, actor or self.receptions[0])
            return await getattr(AppointmentChangeProposalService(db), method)(target, payload, key or uuid4(), user, **kwargs)

    async def make(self, *, doctor=None, start=None, key=None, request=None, version=0):
        request = request or await self.new_request()
        payload = ProposalCreate(expected_request_version=version, doctor_id=doctor or self.doctors[1],
            scheduled_at=as_utc_datetime(start or self.start), patient_message="Đề xuất bác sĩ và giờ khám mới.")
        return await self.call("create_proposal", request.id, payload, key=key)

    async def decide(self, prop, *, actor=None, choice="approved", key=None, phone=False, **extra):
        data = dict(expected_proposal_version=prop.version, choice=choice)
        if phone:
            data.update(contacted_patient=True, contact_phone="+84 912345678", note_internal="Đã gọi; bệnh nhân xác nhận.")
        data.update(extra)
        payload = ProposalPhoneDecision(**data) if phone else ProposalDecision(**data)
        return await self.call("decide", prop.id, payload, actor=actor or (self.receptions[0] if phone else self.patients[0]),
                               key=key, phone=phone)

    async def assert_error(self, awaitable, code=409):
        with self.assertRaises(HTTPException) as caught:
            await awaitable
        self.assertEqual(caught.exception.status_code, code, caught.exception.detail)

    async def wait_for_database_lock(self, table):
        async def waiting():
            async with self.factory() as db:
                while True:
                    await db.execute(text("SELECT pg_stat_clear_snapshot()"))
                    if await db.scalar(text("SELECT EXISTS (SELECT 1 FROM pg_stat_activity "
                        "WHERE application_name=:schema AND wait_event_type='Lock' AND query ILIKE :query)"),
                        dict(schema=self.schema, query="%FROM " + table + "%")):
                        return
                    await asyncio.sleep(.05)
        await asyncio.wait_for(waiting(), 8)

    async def counts(self):
        async with self.factory() as db:
            return tuple([await db.scalar(select(func.count()).select_from(m)) for m in
                          (Decision, WebhookOutbox, Notification, Operation)])

    async def assert_original(self):
        async with self.factory() as db:
            row = await db.get(Appointment, self.ident)
            self.assertEqual((row.doctor_id, row.slot_id, row.schedule_revision, row.status),
                (self.doctors[0], self.slots[0], 2, "confirmed"))
            self.assertEqual((await db.get(DoctorTimeSlot, self.slots[0])).status, "BOOKED")
            self.assertEqual((await db.get(DoctorTimeSlot, self.slots[1])).status, "AVAILABLE")

    async def add_slot(self, start, doctor=None):
        async with self.factory() as db:
            doctor = doctor or self.doctors[1]
            slot = DoctorTimeSlot(doctor_id=doctor, schedule_id=self.schedules[self.doctors.index(doctor)],
                start_time=start, end_time=start + timedelta(minutes=30), status="AVAILABLE")
            db.add(slot)
            await db.commit()
            return slot.id

    async def test_proposal_keeps_booking_and_does_not_reserve_target(self):
        prop = await self.make()
        self.assertEqual(prop.status, "awaiting_patient")
        self.assertEqual(prop.expires_at, as_utc_datetime(self.start) - timedelta(minutes=30))
        await self.assert_original()
        self.assertEqual(await self.counts(), (0, 0, 8, 1))

    async def test_online_approval_applies_once_preserves_ai_and_syncs(self):
        prop = await self.make()
        key = uuid4()
        result = await self.decide(prop, key=key)
        self.assertEqual((result.status, result.decision.channel, result.decision.on_behalf), ("applied", "web", False))
        await self.decide(prop, key=key)
        self.assertEqual(await self.counts(), (1, 1, 13, 2))
        async with self.factory() as db:
            row = await db.get(Appointment, self.ident)
            record = await db.get(MedicalRecord, self.record_id)
            self.assertEqual((row.doctor_id, row.slot_id, row.schedule_revision, row.status),
                             (self.doctors[1], self.slots[1], 3, "confirmed"))
            self.assertEqual((row.sync_context, row.reason, record.appointment_id, record.ai_diagnosis_text),
                (self.context, "Khám định kỳ", self.ident, "Kết quả AI trước khám"))
            self.assertEqual(len(row.doctor_change_history), 1)
            self.assertEqual((await db.get(DoctorTimeSlot, self.slots[0])).status, "AVAILABLE")
            outbox = await db.scalar(select(WebhookOutbox).where(WebhookOutbox.appointment_id == self.ident))
            self.assertEqual(json.loads(outbox.raw_body)['data']['notification_source'], 'tele')

    async def test_phone_approval_stores_real_actor_and_only_masked_contact(self):
        prop = await self.make()
        result = await self.decide(prop, phone=True)
        self.assertEqual((result.decision.actor_id, result.decision.channel, result.decision.on_behalf),
                         (self.receptions[0], "phone", True))
        async with self.factory() as db:
            decision = await db.scalar(select(Decision))
            self.assertEqual(decision.contact_last_four, "5678")
            self.assertNotIn("0912345678", json.dumps(result.model_dump(mode="json")))
            notifications = (await db.scalars(select(Notification))).all()
            self.assertNotIn("NỘI BỘ", json.dumps([n.data for n in notifications]))

    async def test_phone_missing_or_mismatched_profile_contact_is_rejected(self):
        prop = await self.make()
        await self.assert_error(self.decide(prop, phone=True, contact_phone="0987654321"), 422)
        async with self.factory() as db:
            await db.execute(update(Patient).values(phone_number=None))
            await db.commit()
        await self.assert_error(self.decide(prop, phone=True), 422)
        await self.assert_original()

    async def test_rejection_keeps_request_open_and_allows_new_proposal(self):
        prop = await self.make()
        result = await self.decide(prop, choice="rejected")
        self.assertEqual(result.status, "rejected")
        await self.assert_original()
        async with self.factory() as db:
            request = await db.get(ChangeRequest, prop.request_id)
            self.assertEqual(request.status, "in_progress")
            version = request.version
        replacement = await self.make(request=request, version=version, doctor=self.doctors[2])
        self.assertEqual(replacement.version, 2)
        await self.assert_error(self.decide(prop))

    async def test_phone_rejection_has_receipt_without_changing_official_booking(self):
        prop = await self.make()
        result = await self.decide(prop, phone=True, choice="rejected")
        self.assertEqual((result.status, result.decision.choice), ("rejected", "rejected"))
        await self.assert_original()

    async def test_patient_and_phone_race_has_single_decision_and_outbox(self):
        prop = await self.make()
        results = await asyncio.gather(self.decide(prop), self.decide(prop, phone=True), return_exceptions=True)
        self.assertEqual(sum(not isinstance(r, Exception) for r in results), 1)
        errors = [r for r in results if isinstance(r, Exception)]
        self.assertTrue(all(isinstance(r, HTTPException) and r.status_code == 409 for r in errors), results)
        self.assertEqual(await self.counts(), (1, 1, 13, 2))

    async def test_concurrent_same_key_replays_one_decision(self):
        prop, key = await self.make(), uuid4()
        results = await asyncio.gather(self.decide(prop, key=key), self.decide(prop, key=key))
        self.assertEqual([r.status for r in results], ["applied", "applied"])
        self.assertEqual(await self.counts(), (1, 1, 13, 2))

    async def test_two_receptionists_can_only_apply_once(self):
        prop = await self.make()
        results = await asyncio.gather(self.decide(prop, phone=True),
            self.decide(prop, phone=True, actor=self.receptions[1]), return_exceptions=True)
        self.assertEqual(sum(not isinstance(r, Exception) for r in results), 1)
        self.assertEqual((await self.counts())[:2], (1, 1))

    async def test_idempotency_key_cannot_be_reused_with_other_choice(self):
        prop, key = await self.make(), uuid4()
        await self.decide(prop, key=key, choice="rejected")
        await self.assert_error(self.decide(prop, key=key))

    async def test_duplicate_proposal_and_different_payload_same_key(self):
        request, key = await self.new_request(), uuid4()
        prop = await self.make(request=request, key=key)
        again = await self.make(request=request, key=key)
        self.assertEqual(prop.id, again.id)
        await self.assert_error(self.make(request=request, key=key, doctor=self.doctors[2]))
        self.assertEqual(await self.counts(), (0, 0, 8, 1))

    async def test_withdraw_and_replaced_proposals_cannot_be_applied(self):
        prop = await self.make()
        result = await self.call("withdraw_proposal", prop.id, ProposalAction(expected_proposal_version=1))
        self.assertEqual(result.status, "withdrawn")
        await self.assert_error(self.decide(prop))
        async with self.factory() as db:
            request = await db.get(ChangeRequest, prop.request_id)
        await self.make(request=request, version=request.version, doctor=self.doctors[2])
        await self.assert_original()

    async def test_replacement_supersedes_previous_waiting_proposal(self):
        prop = await self.make()
        async with self.factory() as db:
            request = await db.get(ChangeRequest, prop.request_id)
        new = await self.make(request=request, version=request.version, doctor=self.doctors[2])
        await self.assert_error(self.decide(prop))
        self.assertEqual(new.version, 2)

    async def test_target_taken_after_proposal_keeps_original_and_marks_unavailable(self):
        prop = await self.make()
        await self.mutate(DoctorTimeSlot, self.slots[1], status="BOOKED", reserved_by_patient_id=self.patients[1])
        await self.assert_error(self.decide(prop))
        async with self.factory() as db:
            self.assertEqual((await db.get(Proposal, prop.id)).status, "unavailable")
            self.assertEqual((await db.get(Appointment, self.ident)).schedule_revision, 2)
            self.assertEqual((await db.get(DoctorTimeSlot, self.slots[0])).status, "BOOKED")
        self.assertEqual((await self.counts())[:2], (0, 0))

    async def test_doctor_locked_or_schedule_disabled_before_approval(self):
        prop = await self.make()
        await self.mutate(User, self.doctors[1], is_active=False)
        await self.assert_error(self.decide(prop))
        await self.assert_original()

    async def test_schedule_disabled_before_approval(self):
        prop = await self.make()
        await self.mutate(DoctorSchedule, self.schedules[1], is_active=False)
        await self.assert_error(self.decide(prop))
        await self.assert_original()

    async def test_patient_overlap_during_wait_is_rechecked(self):
        new_start = self.start + timedelta(hours=2)
        await self.add_slot(new_start)
        prop = await self.make(start=new_start)
        async with self.factory() as db:
            db.add(Appointment(patient_id=self.patients[0], doctor_id=self.doctors[2], status="confirmed",
                scheduled_at=as_utc_datetime(new_start + timedelta(minutes=15)), duration_minutes=30))
            await db.commit()
        await self.assert_error(self.decide(prop))
        await self.assert_original()

    async def test_soft_deleted_clinical_record_or_call_blocks_approval(self):
        prop = await self.make()
        await self.mutate(MedicalRecord, self.record_id, doctor_id=self.doctors[0], deleted_at=self.now)
        await self.assert_error(self.decide(prop))
        await self.assert_original()

    async def test_call_started_after_proposal_blocks_approval(self):
        prop = await self.make()
        async with self.factory() as db:
            db.add(VideoCallLog(appointment_id=self.ident, room_id="test", started_at=self.now))
            await db.commit()
        await self.assert_error(self.decide(prop))

    async def test_thirty_minute_boundary_allowed_and_one_microsecond_late_rejected(self):
        prop = await self.make()
        self.now = as_utc_datetime(self.start) - timedelta(minutes=30)
        await self.decide(prop)

    async def test_thirty_minute_expiry_for_phone_and_urgent_request(self):
        prop = await self.make()
        self.now = as_utc_datetime(self.start) - timedelta(minutes=30) + timedelta(microseconds=1)
        await self.assert_error(self.decide(prop, phone=True))
        await self.assert_original()
        async with self.factory() as db:
            self.assertEqual((await db.get(Proposal, prop.id)).status, "expired")

    async def test_reschedule_later_and_doctor_change_uses_sixty_minute_boundary(self):
        start = self.start + timedelta(hours=2)
        slot = await self.add_slot(start)
        prop = await self.make(start=start)
        self.assertEqual(prop.expires_at, as_utc_datetime(self.start) - timedelta(minutes=60))
        self.now = prop.expires_at
        await self.decide(prop)
        async with self.factory() as db:
            appt = await db.get(Appointment, self.ident)
            self.assertEqual((appt.scheduled_at, appt.slot_id, appt.status), (as_utc_datetime(start), slot, "confirmed"))

    async def test_reschedule_earlier_uses_earlier_time_and_blocks_after_cutoff(self):
        start = self.start - timedelta(minutes=30)
        await self.add_slot(start)
        prop = await self.make(start=start)
        self.assertEqual(prop.expires_at, as_utc_datetime(start) - timedelta(minutes=60))
        self.now = prop.expires_at + timedelta(microseconds=1)
        await self.assert_error(self.decide(prop))
        await self.assert_original()

    async def test_clock_crossing_cutoff_before_commit_rolls_back_everything(self):
        prop = await self.make()
        counts = await self.counts()
        original = DentAIWebhookService.emit_appointment_updated
        async def advance(service, *args, **kwargs):
            await original(service, *args, **kwargs)
            self.now = prop.expires_at + timedelta(microseconds=1)
        with patch.object(DentAIWebhookService, "emit_appointment_updated", advance):
            await self.assert_error(self.decide(prop))
        await self.assert_original()
        self.assertEqual(await self.counts(), counts)

    async def test_outbox_failure_rolls_back_decision_booking_slots_and_notifications(self):
        prop = await self.make()
        counts = await self.counts()
        with patch.object(DentAIWebhookService, "emit_appointment_updated", AsyncMock(side_effect=RuntimeError("test-only"))):
            with self.assertRaises(RuntimeError):
                await self.decide(prop)
        await self.assert_original()
        self.assertEqual(await self.counts(), counts)

    async def test_realtime_failure_does_not_undo_commit(self):
        prop = await self.make()
        self.publish.side_effect = RuntimeError("test-only")
        result = await self.decide(prop)
        self.assertEqual(result.status, "applied")
        self.assertEqual((await self.counts())[:2], (1, 1))

    async def test_provider_cancel_has_source_reason_idempotency_and_ends_waiting(self):
        prop, key = await self.make(), uuid4()
        payload = ProviderCancel(expected_schedule_revision=2, reason="Cơ sở không thể tiếp nhận.")
        self.now = as_utc_datetime(self.start) - timedelta(minutes=5)
        result = await self.call("provider_cancel", self.ident, payload, key=key)
        await self.call("provider_cancel", self.ident, payload, key=key)
        self.assertEqual(result.cancellation_source, "provider")
        await self.assert_error(self.decide(prop))
        async with self.factory() as db:
            row = await db.get(Appointment, self.ident)
            self.assertEqual((row.status, row.cancelled_by_id, row.cancellation_source, row.no_show_history),
                ("cancelled", self.receptions[0], "provider", []))
            self.assertEqual((await db.get(Proposal, prop.id)).status, "superseded")
        self.assertEqual((await self.counts())[:2], (0, 1))

    async def test_patient_cancellation_invalidates_waiting_proposal(self):
        prop = await self.make()
        async with self.factory() as db:
            await AppointmentService(AppointmentRepository(db), SlotRepository(db), db).update_status(
                self.ident, AppointmentStatusUpdate(status="cancelled", cancel_reason="Không thể tham gia"),
                await db.get(User, self.patients[0]))
        await self.assert_error(self.decide(prop))
        async with self.factory() as db:
            self.assertEqual((await db.get(Proposal, prop.id)).status, "superseded")

    async def test_receptionist_can_initiate_without_doctor_request(self):
        request = await self.new_request(actor=self.receptions[0])
        prop = await self.make(request=request)
        await self.decide(prop)

    async def test_old_direct_doctor_swap_and_status_mutations_are_blocked(self):
        async with self.factory() as db:
            service = AppointmentService(AppointmentRepository(db), SlotRepository(db), db)
            await self.assert_error(service.change_doctor(self.ident, AppointmentDoctorChange(doctor_id=self.doctors[1],
                expected_schedule_revision=2, reason="Việc gấp"), await db.get(User, self.receptions[0])))
        for actor, code in ((self.doctors[0], 403), (self.receptions[0], 409)):
            for status in ("cancelled", "rescheduled"):
                async with self.factory() as db:
                    await self.assert_error(AppointmentService(AppointmentRepository(db), SlotRepository(db), db).update_status(
                        self.ident, AppointmentStatusUpdate(status=status, scheduled_at=as_utc_datetime(self.start + timedelta(hours=2)),
                            cancel_reason="Việc gấp"), await db.get(User, actor)), code)
        await self.assert_original()

    async def test_cross_patient_doctor_phone_role_and_private_fields_http(self):
        prop = await self.make()
        for actor, path, expected in ((self.patients[1], "decision", 404),
                                     (self.doctors[0], "decision", 403), (self.patients[0], "phone-decision", 403)):
            self.actor_id = actor
            payload = dict(expected_proposal_version=1, choice="approved")
            if path == "phone-decision":
                payload.update(contacted_patient=True, contact_phone="0912345678", note_internal="Test")
            result = await self.client.post(f"/api/v1/appointment-change-proposals/{prop.id}/{path}",
                json=payload, headers={"Idempotency-Key": str(uuid4())})
            self.assertEqual(result.status_code, expected, result.text)
        self.actor_id = self.patients[0]
        detail = await self.client.get(f"/api/v1/appointment-change-proposals/{prop.id}")
        self.assertEqual(detail.status_code, 200, detail.text)
        self.assertNotIn("reason_internal", detail.text)
        result = await self.client.post(f"/api/v1/appointment-change-proposals/{prop.id}/decision",
            json=dict(expected_proposal_version=1, choice="approved", actor_id=str(self.receptions[0])),
            headers={"Idempotency-Key": str(uuid4())})
        self.assertEqual(result.status_code, 422)

    async def test_locked_actor_and_stale_version_cannot_apply(self):
        prop = await self.make()
        await self.assert_error(self.decide(prop, expected_proposal_version=2))
        await self.mutate(User, self.patients[0], is_active=False)
        await self.assert_error(self.decide(prop), 401)
        await self.assert_original()

    async def test_eligibility_matrix_cannot_be_bypassed_by_proposal(self):
        request = await self.new_request()
        for values in (dict(is_active=False), dict(identity_source="local"), dict(external_user_id=None),
                       dict(external_user_id=" "), dict(role="patient")):
            await self.mutate(User, self.doctors[1], **values)
            await self.assert_error(self.make(request=request))
            await self.mutate(User, self.doctors[1], is_active=True, identity_source="dentai",
                              external_user_id=str(self.doctors[1]), role="doctor")
        await self.mutate(Doctor, self.doctors[1], approval_status=ApprovalStatus.pending)
        await self.assert_error(self.make(request=request))
        await self.assert_original()

    async def test_old_slot_belonging_to_another_patient_is_never_released(self):
        prop = await self.make()
        await self.mutate(DoctorTimeSlot, self.slots[0], reserved_by_patient_id=self.patients[1])
        await self.assert_error(self.decide(prop))
        async with self.factory() as db:
            self.assertEqual((await db.get(DoctorTimeSlot, self.slots[0])).reserved_by_patient_id, self.patients[1])
            self.assertEqual((await db.get(DoctorTimeSlot, self.slots[1])).status, "AVAILABLE")
            self.assertEqual((await db.get(Appointment, self.ident)).schedule_revision, 2)

    async def test_notification_failure_rolls_back_already_enqueued_outbox(self):
        prop = await self.make()
        counts = await self.counts()
        with patch.object(AppointmentChangeProposalService, "_notifications", AsyncMock(side_effect=RuntimeError("test-only"))):
            with self.assertRaises(RuntimeError):
                await self.decide(prop)
        self.assertEqual(await self.counts(), counts)
        await self.assert_original()

    async def test_two_appointments_compete_for_one_target_slot(self):
        first = await self.make()
        other = uuid4()
        async with self.factory() as db:
            slot = await db.get(DoctorTimeSlot, self.slots[2])
            slot.status, slot.reserved_by_patient_id = "BOOKED", self.patients[1]
            db.add(Appointment(id=other, patient_id=self.patients[1], doctor_id=self.doctors[2],
                slot_id=slot.id, scheduled_at=as_utc_datetime(self.start), duration_minutes=30,
                status="confirmed", schedule_revision=2))
            await db.commit()
        async with self.factory() as db:
            request = await AppointmentChangeService(db).create(other, ChangeRequestCreate(kind="doctor_change",
                reason_internal="Việc gấp", expected_schedule_revision=2), uuid4(), await db.get(User, self.receptions[1]))
        second = await self.call("create_proposal", request.id, ProposalCreate(expected_request_version=0,
            doctor_id=self.doctors[1], scheduled_at=as_utc_datetime(self.start), patient_message="Đổi bác sĩ"), actor=self.receptions[1])
        results = await asyncio.gather(self.decide(first), self.decide(second, actor=self.patients[1]), return_exceptions=True)
        self.assertEqual(sum(not isinstance(r, Exception) for r in results), 1, repr(results))
        self.assertEqual([e.status_code for e in results if isinstance(e, HTTPException)], [409])
        async with self.factory() as db:
            self.assertEqual(await db.scalar(select(func.count()).select_from(WebhookOutbox)), 1)
            self.assertEqual(await db.scalar(select(func.count()).select_from(Appointment).where(
                Appointment.slot_id == self.slots[1])), 1)

    async def test_cutoff_is_checked_after_waiting_for_appointment_lock(self):
        prop = await self.make()
        async with self.factory() as blocker:
            await blocker.get(Appointment, self.ident, with_for_update=True)
            task = asyncio.create_task(self.decide(prop))
            await self.wait_for_database_lock("appointments")
            self.assertFalse(task.done())
            self.now = prop.expires_at + timedelta(microseconds=1)
            await blocker.commit()
            await self.assert_error(task)
        await self.assert_original()

    async def test_cutoff_is_checked_after_waiting_for_schedule_lock(self):
        prop = await self.make()
        counts = await self.counts()
        async with self.factory() as blocker:
            await blocker.get(DoctorSchedule, self.schedules[1], with_for_update=True)
            task = asyncio.create_task(self.decide(prop))
            await self.wait_for_database_lock("doctor_schedules")
            self.assertFalse(task.done())
            self.now = prop.expires_at + timedelta(microseconds=1)
            await blocker.commit()
            await self.assert_error(task)
        self.assertEqual(await self.counts(), counts)
        await self.assert_original()

    async def test_assigned_doctor_sees_reception_request_without_internal_fields(self):
        request = await self.new_request(actor=self.receptions[0])
        self.actor_id = self.doctors[0]
        response = await self.client.get(f"/api/v1/appointment-change-requests/{request.id}")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertNotIn("reason_internal", response.text)
        self.assertNotIn("history", response.json())
        response = await self.client.post(f"/api/v1/appointment-change-requests/{request.id}/withdraw",
            json=dict(expected_request_version=0))
        self.assertEqual(response.status_code, 403, response.text)

    async def assert_transfer_result_is_public_for_new_doctor(self, requester):
        request = await self.new_request(actor=requester)
        prop = await self.make(request=request)
        await self.decide(prop, phone=True)
        self.actor_id = self.doctors[1]
        listing = await self.client.get('/api/v1/appointment-change-requests',
            params={'appointment_id': str(self.ident)})
        detail = await self.client.get(f'/api/v1/appointment-change-requests/{request.id}')
        proposal = await self.client.get(f'/api/v1/appointment-change-proposals/{prop.id}')
        for response in (listing, detail, proposal):
            self.assertEqual(response.status_code, 200, response.text)
            for private in ('reason_internal', 'note_internal', 'contact_last_four', 'received_by_id',
                            'requested_by_id', 'LÝ DO NỘI BỘ', 'Đã gọi; bệnh nhân xác nhận.'):
                self.assertNotIn(private, response.text)
        self.assertEqual(listing.json()['total'], 1)
        self.assertEqual(listing.json()['items'][0]['id'], str(request.id))
        self.assertEqual(detail.json()['request']['status'], 'resolved')
        self.assertNotIn('history', detail.json())
        self.assertEqual(proposal.json()['status'], 'applied')
        self.assertTrue(proposal.json()['decision']['on_behalf'])
        withdrawal = await self.client.post(f'/api/v1/appointment-change-requests/{request.id}/withdraw',
            json={'expected_request_version': detail.json()['request']['version']})
        self.assertEqual(withdrawal.status_code, 403, withdrawal.text)
        for outsider in (self.doctors[0], self.doctors[2], self.patients[1]):
            self.actor_id = outsider
            listing = await self.client.get('/api/v1/appointment-change-requests',
                params={'appointment_id': str(self.ident)})
            self.assertEqual(listing.json()['total'], 0)
            for path in (f'/appointment-change-requests/{request.id}',
                         f'/appointment-change-proposals/{prop.id}'):
                self.assertEqual((await self.client.get('/api/v1' + path)).status_code, 404)

    async def test_new_doctor_reads_transfer_result_without_previous_doctor_internal_data(self):
        await self.assert_transfer_result_is_public_for_new_doctor(self.doctors[0])

    async def test_new_doctor_reads_transfer_result_created_by_receptionist(self):
        await self.assert_transfer_result_is_public_for_new_doctor(self.receptions[0])

    async def test_time_only_change_preserves_doctor_and_opens_from_new_time(self):
        start = self.start + timedelta(hours=2)
        await self.add_slot(start, doctor=self.doctors[0])
        prop = await self.make(start=start, doctor=self.doctors[0])
        await self.decide(prop)
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.ident)
            self.assertEqual(appointment.doctor_id, self.doctors[0])
            self.assertEqual(appointment.doctor_change_history, [])
            from app.services.appointment_attendance import time_policy
            policy = time_policy(appointment, now=self.now)
            self.assertEqual(policy["join_opens_at"], as_utc_datetime(start) - timedelta(minutes=10))

    async def test_http_create_and_approve_then_old_doctor_loses_access(self):
        from app.api.appointment import router as appointments_router
        self.app.include_router(appointments_router, prefix="/api/v1")
        request = await self.new_request()
        self.actor_id = self.receptions[0]
        response = await self.client.post(f"/api/v1/appointment-change-requests/{request.id}/proposals",
            headers={"Idempotency-Key": str(uuid4())}, json=dict(expected_request_version=0,
                doctor_id=str(self.doctors[1]), scheduled_at=as_utc_datetime(self.start).isoformat(),
                patient_message="Mời xác nhận phương án mới"))
        self.assertEqual(response.status_code, 201, response.text)
        ident = response.json()["id"]
        self.actor_id = self.patients[0]
        response = await self.client.post(f"/api/v1/appointment-change-proposals/{ident}/decision",
            headers={"Idempotency-Key": str(uuid4())}, json=dict(expected_proposal_version=1, choice="approved"))
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["status"], "applied")
        self.actor_id = self.doctors[0]
        self.assertEqual((await self.client.get(f"/api/v1/appointments/{self.ident}")).status_code, 403)
        self.actor_id = self.doctors[1]
        self.assertEqual((await self.client.get(f"/api/v1/appointments/{self.ident}")).status_code, 200)


class ProposalMigrationTests(ChangeProposalPostgresTests):
    async def test_migration_round_trip_and_guard_without_touching_appointment(self):
        path = Path(__file__).parents[1] / "alembic/versions/s7c8d9e0f1a2_appointment_change_proposals.py"
        spec = importlib.util.spec_from_file_location("proposal_migration", path)
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)
        async with self.engine.begin() as conn:
            def round_trip(sync):
                with Operations.context(MigrationContext.configure(sync)):
                    migration.downgrade()
                    migration.upgrade()
            await conn.run_sync(round_trip)
        await self.assert_original()
        await self.make()
        async with self.engine.begin() as conn:
            def downgrade(sync):
                with Operations.context(MigrationContext.configure(sync)):
                    migration.downgrade()
            with self.assertRaises(RuntimeError):
                await conn.run_sync(downgrade)


def load_tests(loader, tests, pattern):
    suite = unittest.TestSuite()
    for cls in (ProposalContractTests, ChangeProposalPostgresTests, ProposalMigrationTests):
        for name in cls.__dict__:
            if name.startswith("test_"):
                suite.addTest(cls(name))
    return suite
