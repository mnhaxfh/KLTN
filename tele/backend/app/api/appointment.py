from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import date
from uuid import UUID

from app.db.session import get_db
from app.core.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.slot_repository import SlotRepository
from app.services.appointment_service import AppointmentService
from app.services.appointment_metadata import appointment_outputs
from app.schemas.appointment import (
    AppointmentCreate, AppointmentOut, AppointmentStatusUpdate,
    AppointmentDoctorChange, AppointmentDoctorOptions, CompletedAppointmentHistoryOut,
)
from app.services.system_audit import remember_result

router = APIRouter(prefix="/appointments", tags=["Appointment"])


def get_appointment_service(db: AsyncSession = Depends(get_db)) -> AppointmentService:
    return AppointmentService(
        appointment_repo=AppointmentRepository(db),
        slot_repo=SlotRepository(db),
        db=db,
    )


@router.post("", response_model=AppointmentOut, status_code=201)
async def create_appointment(
    payload: AppointmentCreate,
    idempotency_key: UUID = Header(alias="Idempotency-Key"),
    current_user=Depends(require_role(UserRole.patient)),
    service: AppointmentService = Depends(get_appointment_service),
    request: Request = None,
):
    appointment = await service.create_from_time(
        current_user.id,
        payload.scheduled_at,
        payload.reason,
        payload.chat_session_id,
        payload.twin_id,
        payload.medical_record_id,
        payload.context_ref.model_dump() if payload.context_ref else None,
        doctor_id=payload.doctor_id,
        idempotency_key=idempotency_key,
        expected_security_version=getattr(current_user, "security_version", 0),
    )
    remember_result(request, target_id=appointment.id)
    return (await appointment_outputs([appointment], service.db, current_user))[0]


@router.get("", response_model=list[AppointmentOut])
async def list_appointments(
    status: str | None = None,
    from_date: date | None = None,
    to_date: date | None = None,
    current_user=Depends(get_current_user),   # patient / doctor / receptionist
    service: AppointmentService = Depends(get_appointment_service),
):
    if from_date and to_date and from_date > to_date:
        raise HTTPException(400, "Từ ngày phải trước hoặc bằng đến ngày.")
    appointments = await service.appointment_repo.list_for_user(current_user, status, from_date, to_date)
    return await appointment_outputs(appointments, service.db, current_user)


@router.get("/{appointment_id}/completed-history", response_model=list[CompletedAppointmentHistoryOut])
async def completed_appointment_history(
    appointment_id: UUID,
    request: Request,
    response: Response,
    call_id: UUID | None = None,
    current_user=Depends(require_role(UserRole.doctor)),
    service: AppointmentService = Depends(get_appointment_service),
):
    rows = await service.appointment_repo.list_completed_history(current_user.id, appointment_id, call_id)
    response.headers["Cache-Control"] = "no-store"
    remember_result(request, target_id=appointment_id, record_count=len(rows))
    return rows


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
    # Bệnh nhân chỉ xem lịch của mình; bác sĩ chỉ xem lịch phụ trách đã xác nhận.
    from app.models.user import UserRole as R
    if current_user.role == R.patient and appt.patient_id != current_user.id:
        from fastapi import HTTPException
        raise HTTPException(403, "Không có quyền xem lịch hẹn này")
    if current_user.role == R.doctor and appt.doctor_id != current_user.id:
        from fastapi import HTTPException
        raise HTTPException(403, "Không có quyền xem lịch hẹn này")
    if current_user.role == R.doctor and appt.status.value in {"pending", "rescheduled"}:
        from fastapi import HTTPException
        raise HTTPException(403, "Lịch hẹn chưa được lễ tân xác nhận")
    return (await appointment_outputs([appt], service.db, current_user))[0]


@router.put("/{appointment_id}/status", response_model=AppointmentOut)
async def update_status(
    appointment_id: str,
    payload: AppointmentStatusUpdate,
    # patient được phép gọi endpoint này (chỉ cancel lịch của mình) — kiểm tra chi tiết trong service
    current_user=Depends(get_current_user),
    service: AppointmentService = Depends(get_appointment_service),
):
    appointment = await service.update_status(appointment_id, payload, current_user)
    return (await appointment_outputs([appointment], service.db, current_user))[0]


@router.get("/{appointment_id}/doctor-options", response_model=AppointmentDoctorOptions)
async def get_doctor_options(
    appointment_id: UUID,
    current_user=Depends(require_role(UserRole.receptionist)),
    service: AppointmentService = Depends(get_appointment_service),
):
    return await service.get_doctor_options(appointment_id, current_user)


@router.put("/{appointment_id}/doctor", response_model=AppointmentOut)
async def change_doctor(
    appointment_id: UUID,
    payload: AppointmentDoctorChange,
    current_user=Depends(require_role(UserRole.receptionist)),
    service: AppointmentService = Depends(get_appointment_service),
    request: Request = None,
):
    appointment = await service.change_doctor(appointment_id, payload, current_user)
    remember_result(request, target_id=appointment.id)
    return (await appointment_outputs([appointment], service.db, current_user))[0]


@router.get("/{appointment_id}/clinical-context")
async def get_clinical_context(
    appointment_id: str,
    current_user=Depends(get_current_user),
    service: AppointmentService = Depends(get_appointment_service),
):
    """
    Lấy ngữ cảnh lâm sàng / kết quả chẩn đoán AI từ dentAI cho cuộc hẹn.
    Chỉ bác sĩ phụ trách, bệnh nhân của cuộc hẹn hoặc lễ tân/admin mới được xem.
    """
    from fastapi import HTTPException
    appt = await service.appointment_repo.get(appointment_id)
    if not appt:
        raise HTTPException(404, "Không tìm thấy lịch hẹn")

    from app.api.media import require_appointment_image_access
    await require_appointment_image_access(appt, current_user, service.db)

    from app.services.dentai_client import DentAIClient
    client = DentAIClient()
    context = await client.get_clinical_context(appointment_id)
    await require_appointment_image_access(appt, current_user, service.db)

    if context.ai_result:
        for asset in context.ai_result.assets:
            asset.download_url = f"/media/appointments/{appointment_id}/assets/{asset.asset_id}"

    return context
