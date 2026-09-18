from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel
from datetime import datetime

from app.db.session import get_db
from app.core.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.slot_repository import SlotRepository
from app.services.appointment_service import AppointmentService
from app.schemas.appointment import AppointmentOut, AppointmentStatusUpdate

router = APIRouter(prefix="/appointments", tags=["Appointment"])


def get_appointment_service(db: AsyncSession = Depends(get_db)) -> AppointmentService:
    return AppointmentService(
        appointment_repo=AppointmentRepository(db),
        slot_repo=SlotRepository(db),
        db=db,
    )


# Bệnh nhân CHỈ gửi ngày giờ — KHÔNG có doctor_id, KHÔNG có slot_id
class AppointmentCreateIn(BaseModel):
    scheduled_at: datetime
    reason: str | None = None
    chat_session_id: str | None = None
    twin_id: str | None = None
    medical_record_id: str | None = None


@router.post("", response_model=AppointmentOut, status_code=201)
async def create_appointment(
    payload: AppointmentCreateIn,
    current_user=Depends(require_role(UserRole.patient)),
    service: AppointmentService = Depends(get_appointment_service),
):
    return await service.create_from_time(
        current_user.id,
        payload.scheduled_at,
        payload.reason,
        payload.chat_session_id,
        payload.twin_id,
        payload.medical_record_id,
    )


@router.get("", response_model=list[AppointmentOut])
async def list_appointments(
    status: str | None = None,
    current_user=Depends(get_current_user),   # patient / doctor / receptionist
    service: AppointmentService = Depends(get_appointment_service),
):
    return await service.appointment_repo.list_for_user(current_user, status)


@router.get("/{appointment_id}", response_model=AppointmentOut)
async def get_appointment(
    appointment_id: str,
    current_user=Depends(get_current_user),
    service: AppointmentService = Depends(get_appointment_service),
):
    appt = await service.appointment_repo.get(appointment_id)
    if not appt:
        from fastapi import HTTPException
        raise HTTPException(404, "Không tìm thấy lịch hẹn")
    # Kiểm tra quyền xem: patient chỉ xem của mình, doctor chỉ xem của mình, receptionist thấy tất
    from app.models.user import UserRole as R
    if current_user.role == R.patient and appt.patient_id != current_user.id:
        from fastapi import HTTPException
        raise HTTPException(403, "Không có quyền xem lịch hẹn này")
    if current_user.role == R.doctor and appt.doctor_id != current_user.id:
        from fastapi import HTTPException
        raise HTTPException(403, "Không có quyền xem lịch hẹn này")
    return appt


@router.put("/{appointment_id}/status", response_model=AppointmentOut)
async def update_status(
    appointment_id: str,
    payload: AppointmentStatusUpdate,
    current_user=Depends(require_role(UserRole.doctor, UserRole.receptionist)),
    service: AppointmentService = Depends(get_appointment_service),
):
    return await service.update_status(appointment_id, payload, current_user)
