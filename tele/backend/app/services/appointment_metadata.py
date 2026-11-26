"""dentAI owns linked names and image references; Tele owns appointment state."""
import asyncio
import logging
import hashlib
import json

from fastapi import HTTPException
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select

from app.models.user import User
from app.models.patient import Patient
from app.models.doctor import Doctor
from app.models.appointment import Appointment
from app.schemas.appointment import AppointmentOut, BookingContextRef
from app.services.dentai_client import DentAIClient

logger = logging.getLogger(__name__)


class AppointmentDisplayMetadata(BaseModel):
    patient_external_id: str = Field(min_length=1, max_length=120)
    doctor_external_id: str | None = None
    patient_display_name: str = Field(max_length=255)
    patient_legacy_report_name: str | None = Field(default=None, max_length=255)
    doctor_display_name: str = Field(default="", max_length=255)
    has_ai_context: bool = Field(strict=True)
    context_ref: BookingContextRef | None = None

    def matches(self, patient, doctor):
        return bool(
            patient and doctor
            and patient.identity_source == doctor.identity_source == "dentai"
            and self.patient_external_id == patient.external_user_id
            and self.doctor_external_id == doctor.external_user_id
        )


def validated_metadata(value, patient, doctor):
    try:
        metadata = AppointmentDisplayMetadata.model_validate(value)
    except ValidationError:
        return None
    return metadata if metadata.matches(patient, doctor) else None


async def reconcile_metadata(appointment, data, other, db, apply=False):
    """Repair names/explicit references only; preview never writes ORM fields."""
    if "display_metadata" not in other:
        return 0, None
    # Heal Tele's newer business projection before accepting its old context.
    if type(other.get("sequence")) is not int or other["sequence"] != (appointment.sync_sequence or 0):
        return 0, None
    metadata = validated_metadata(other["display_metadata"],
        await db.get(User, appointment.patient_id), await db.get(User, appointment.doctor_id))
    if metadata is None:
        return 0, "display_identity_mismatch"
    reference = metadata.context_ref.model_dump() if metadata.context_ref else None
    reference_hash = hashlib.sha256(json.dumps(reference, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    if reference and (not metadata.has_ai_context or other.get("context_hash") != reference_hash):
        return 0, "invalid_context_metadata"
    if data.get("context_ref") and data["context_ref"] != reference:
        return 0, "conflicting_context_reference"
    if metadata.has_ai_context and not reference:
        return 0, "historical_context_requires_reference"
    changes = 0
    patient = await db.get(Patient, appointment.patient_id, with_for_update=apply, populate_existing=apply)
    if patient:
        names = patient.dentai_name_changes(metadata.patient_display_name, metadata.patient_legacy_report_name)
        if names:
            changes += 1
            if apply:
                for field, value in names.items():
                    setattr(patient, field, value)
    doctor = await db.get(Doctor, appointment.doctor_id)
    doctor_name = metadata.doctor_display_name.strip()
    if doctor and doctor_name and doctor.full_name != doctor_name:
        changes += 1
        if apply:
            doctor.full_name = doctor_name
    if reference and not appointment.sync_context:
        changes += 1
        data["context_ref"] = reference
        if apply:
            appointment.sync_context = reference
    return changes, None


async def appointment_outputs(appointments, db, current_user=None):
    """Enrich authorized rows without modifying the database during a GET.

    A stale projection may display a name/image flag but must never overwrite
    Tele's status, schedule, reason, diagnosis, or patient/doctor assignments.
    """
    outputs = [AppointmentOut.model_validate(row) for row in appointments]
    if not appointments:
        return outputs
    from app.models.video_call_log import VideoCallLog
    from app.models.medical_record import MedicalRecord
    from app.services.appointment_attendance import (
        time_policy, clinical_result_condition, call_join_now, doctor_opened_sessions,
    )
    from app.services.appointment_doctor_change import doctor_change_blockers, doctor_change_policy
    appointment_ids = [row.id for row in appointments]
    attended_ids = set((await db.scalars(select(VideoCallLog.appointment_id).join(Appointment).where(
        VideoCallLog.appointment_id.in_(appointment_ids), VideoCallLog.patient_joined_at.is_not(None),
        VideoCallLog.schedule_revision == Appointment.schedule_revision,
    ))).all())
    examined_ids = set((await db.scalars(select(MedicalRecord.appointment_id).where(
        MedicalRecord.appointment_id.in_(appointment_ids), MedicalRecord.deleted_at.is_(None),
        clinical_result_condition(),
    ))).all())
    protected_ids = attended_ids | examined_ids
    uncertain_ids = set((await db.scalars(select(VideoCallLog.appointment_id).join(Appointment).where(
        VideoCallLog.appointment_id.in_(appointment_ids),
        VideoCallLog.schedule_revision == Appointment.schedule_revision,
        VideoCallLog.patient_token_issued.is_not(False),
        VideoCallLog.patient_joined_at.is_(None),
    ))).all())
    ongoing = {log.appointment_id: log for log in (await db.scalars(select(VideoCallLog).join(Appointment).where(
        VideoCallLog.appointment_id.in_(appointment_ids),
        VideoCallLog.schedule_revision == Appointment.schedule_revision,
        VideoCallLog.ended_at.is_(None), VideoCallLog.revoked_at.is_(None),
    ))).all()}
    now = call_join_now()
    opened_sessions = await doctor_opened_sessions(ongoing.values(), db)
    doctor_blockers = await doctor_change_blockers(db, appointment_ids)
    # Chiếu yêu cầu đúng snapshot cho bác sĩ/bệnh nhân sở hữu; không đưa
    # lý do, mức khẩn cấp hay ghi chú nội bộ vào danh sách lịch dùng chung.
    active_changes = {}
    role = getattr(getattr(current_user, "role", None), "value", None)
    if role in ("doctor", "patient"):
        from app.models.appointment_change import AppointmentChangeRequest as ChangeRequest
        owner = (Appointment.doctor_id if role == "doctor" else Appointment.patient_id) == current_user.id
        rows = (await db.scalars(select(ChangeRequest).join(Appointment,
            Appointment.id == ChangeRequest.appointment_id).where(
            Appointment.id.in_(appointment_ids), owner,
            Appointment.status == "confirmed", ChangeRequest.status.in_(("open", "in_progress")),
            ChangeRequest.expected_schedule_revision == Appointment.schedule_revision,
            ChangeRequest.original_doctor_id == Appointment.doctor_id,
            ChangeRequest.original_scheduled_at == Appointment.scheduled_at,
            ChangeRequest.original_duration_minutes == Appointment.duration_minutes,
        ))).all()
        active_changes = {r.appointment_id: r for r in rows}
    latest_proposals = {}
    if role == "patient":
        from sqlalchemy import func
        from app.models.appointment_change import AppointmentChangeProposal as Proposal
        from app.schemas.appointment import LatestChangeProposalOut
        from app.core.appointment_change_policy import proposal_confirmation_deadline
        from app.services.appointment_change import AppointmentChangeService
        from app.utils.datetime import as_utc_datetime, as_vietnam_datetime
        ranked = select(Proposal.id.label("id"), func.row_number().over(
            partition_by=ChangeRequest.appointment_id,
            order_by=(Proposal.created_at.desc(), Proposal.id.desc())).label("position")).join(
                ChangeRequest, ChangeRequest.id == Proposal.request_id).join(
                Appointment, Appointment.id == ChangeRequest.appointment_id).where(
                    Appointment.id.in_(appointment_ids), Appointment.patient_id == current_user.id).subquery()
        items = (await db.execute(select(Proposal, ChangeRequest, Appointment).join(
            ranked, ranked.c.id == Proposal.id).join(ChangeRequest, ChangeRequest.id == Proposal.request_id).join(
            Appointment, Appointment.id == ChangeRequest.appointment_id).where(ranked.c.position == 1))).all()
        for prop, request, appointment in items:
            deadline = min(as_utc_datetime(prop.expires_at),
                proposal_confirmation_deadline(request.original_scheduled_at, prop.scheduled_at))
            state = prop.status
            if state == "awaiting_patient":
                state = ("superseded" if request.status not in ("open", "in_progress") or
                    not AppointmentChangeService._current(request, appointment)
                    else "expired" if now > deadline else state)
            latest_proposals[appointment.id] = LatestChangeProposalOut(id=prop.id, request_id=prop.request_id,
                status=state, expires_at=as_vietnam_datetime(deadline))
    for row, output in zip(appointments, outputs):
        log = ongoing.get(row.id)
        if log and (log.patient_user_id != row.patient_id or log.doctor_user_id != row.doctor_id):
            log = None
        policy = time_policy(row, ongoing=log, now=now,
                             viewer_role="doctor" if role == "doctor" and row.doctor_id == current_user.id else "patient",
                             doctor_opened=bool(log and log.id in opened_sessions))
        role = getattr(getattr(current_user, "role", None), "value", None)
        if role == "doctor" and row.doctor_id == current_user.id:
            from app.schemas.appointment import ActiveChangeRequestOut
            from app.utils.datetime import as_utc_datetime
            reason = ("Chỉ gửi yêu cầu cho lịch đã xác nhận." if row.status != "confirmed" else
                "Lịch đã đến giờ khám. Vui lòng liên hệ lễ tân." if as_utc_datetime(row.scheduled_at) <= now else
                doctor_blockers.get(row.id))
            active = active_changes.get(row.id)
            if active:
                output.active_change_request = ActiveChangeRequestOut(id=active.id, kind=active.kind,
                    status=active.status, version=active.version)
                reason = "Lịch này đang có yêu cầu điều chỉnh. Vui lòng theo dõi hoặc rút yêu cầu hiện có."
            output.can_request_change, output.change_request_block_reason = reason is None, reason
        if role == "patient" and row.patient_id == current_user.id:
            from app.schemas.appointment import ActiveChangeRequestOut
            active = active_changes.get(row.id)
            if active:
                output.active_change_request = ActiveChangeRequestOut(id=active.id, kind=active.kind,
                    status=active.status, version=active.version)
            output.latest_change_proposal = latest_proposals.get(row.id)
        policy["attendance_verification_pending"] = policy["is_overdue"] and row.id in uncertain_ids and row.id not in protected_ids
        policy["can_mark_no_show"] = policy["can_mark_no_show"] and row.id not in protected_ids and row.id not in uncertain_ids and (
            role == "receptionist" or (role == "doctor" and current_user.id == row.doctor_id))
        for key, value in policy.items():
            setattr(output, key, value)
        for key, value in doctor_change_policy(
            row, now=now, blocker=doctor_blockers.get(row.id), is_receptionist=role == "receptionist",
        ).items():
            setattr(output, key, value)
    ids = {row.patient_id for row in appointments} | {row.doctor_id for row in appointments}
    users = {user.id: user for user in (await db.execute(select(User).where(User.id.in_(ids)))).scalars()}
    linked = [row for row in appointments if all(
        users.get(uid) and users[uid].identity_source == "dentai" and users[uid].external_user_id
        for uid in (row.patient_id, row.doctor_id)
    )]
    if not linked:
        return outputs
    semaphore = asyncio.Semaphore(4)
    client = DentAIClient()

    async def fetch(batch):
        async with semaphore:
            try:
                return await client.get_appointment_metadata([str(row.id) for row in batch])
            except HTTPException:
                logger.warning("Appointment display metadata unavailable from dentAI")
                return {}

    batches = [linked[i:i + 100] for i in range(0, len(linked), 100)]
    remote = {}
    for batch in await asyncio.gather(*(fetch(batch) for batch in batches)):
        remote.update(batch)
    linked_ids = {row.id for row in linked}
    result = []
    for row, output in zip(appointments, outputs):
        if row.id not in linked_ids:
            result.append(output)
            continue
        entry = remote.get(str(row.id))
        value = entry.get("display_metadata") if isinstance(entry, dict) else None
        metadata = validated_metadata(value, users.get(row.patient_id), users.get(row.doctor_id))
        sequence = entry.get("sequence") if isinstance(entry, dict) else None
        if metadata is None or type(sequence) is not int or sequence < (row.sync_sequence or 0):
            result.append(output.model_copy(update={"metadata_sync_pending": True}))
            continue
        result.append(output.model_copy(update={
            "patient_name": metadata.patient_display_name.strip() or output.patient_name,
            "doctor_name": metadata.doctor_display_name.strip() or output.doctor_name,
            "has_ai_context": metadata.has_ai_context,
        }))
    return result
