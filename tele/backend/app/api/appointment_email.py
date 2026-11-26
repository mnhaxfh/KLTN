"""Snapshot tối thiểu có chữ ký để dentAI kiểm tra lịch trước khi gửi thư."""

from typing import Annotated
from uuid import UUID

from app.api.account_state import verify_account_signature
from app.db.session import get_db
from app.models.appointment import Appointment
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/integrations/dentai", tags=["Appointment email"])


class AppointmentEmailInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    appointment_id: UUID


@router.post(
    "/appointment-email-state", dependencies=[Depends(verify_account_signature)]
)
async def appointment_email_state(
    payload: AppointmentEmailInput, db: Annotated[AsyncSession, Depends(get_db)]
):
    appointment = await db.get(Appointment, payload.appointment_id)
    if appointment is None:
        raise HTTPException(404, "Không tìm thấy lịch hẹn.")
    users = {
        user.id: user
        for user in (
            await db.scalars(
                select(User).where(
                    User.id.in_([appointment.patient_id, appointment.doctor_id])
                )
            )
        ).all()
    }
    patient, doctor = (
        users.get(appointment.patient_id),
        users.get(appointment.doctor_id),
    )
    if (
        not patient
        or not doctor
        or any(
            user.identity_source != "dentai" or not user.external_user_id
            for user in (patient, doctor)
        )
    ):
        raise HTTPException(409, "Lịch hẹn chưa liên kết đủ danh tính dentAI.")
    call_started = bool(
        await db.scalar(
            select(VideoCallLog.id)
            .where(
                VideoCallLog.appointment_id == appointment.id,
                VideoCallLog.schedule_revision == appointment.schedule_revision,
                VideoCallLog.patient_joined_at.is_not(None),
                VideoCallLog.started_at.is_not(None),
                VideoCallLog.ended_at.is_(None),
                VideoCallLog.revoked_at.is_(None),
            )
            .limit(1)
        )
    )
    return {
        "appointment_id": str(appointment.id),
        "status": appointment.status.value,
        "scheduled_at": appointment.scheduled_at,
        "duration_minutes": appointment.duration_minutes,
        "patient_external_id": patient.external_user_id,
        "doctor_external_id": doctor.external_user_id,
        "participants_active": (
            all(user.is_active for user in (patient, doctor))
            and patient.role == UserRole.patient
            and doctor.role == UserRole.doctor
        ),
        "call_started": call_started,
        "sequence": appointment.sync_sequence,
    }
