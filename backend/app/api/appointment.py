from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.chat_repository import ChatRepository
from app.repositories.notification_repository import NotificationRepository
from app.repositories.device_token_repository import DeviceTokenRepository
from app.services.appointment_service import AppointmentService
from app.services.notification_service import NotificationService
from app.schemas.appointment import AppointmentCreate, AppointmentStatusUpdate, AppointmentOut

router = APIRouter(prefix="/appointments", tags=["Appointment"])

def get_appointment_service(db: AsyncSession = Depends(get_db)) -> AppointmentService:
    notif_service = NotificationService(NotificationRepository(db), DeviceTokenRepository(db))
    return AppointmentService(AppointmentRepository(db), ChatRepository(db), notif_service)

@router.post("", response_model=AppointmentOut, status_code=201)
async def create_appointment(payload: AppointmentCreate,
                              current_user = Depends(get_current_user),
                              service: AppointmentService = Depends(get_appointment_service)):
    return await service.create(current_user.id, payload.model_dump())

@router.get("", response_model=list[AppointmentOut])
async def list_appointments(current_user = Depends(get_current_user),
                             service: AppointmentService = Depends(get_appointment_service)):
    return await service.repo.list_for_user(current_user.id, current_user.role.value)

@router.get("/{appointment_id}", response_model=AppointmentOut)
async def get_appointment(appointment_id, current_user = Depends(get_current_user),
                           service: AppointmentService = Depends(get_appointment_service)):
    return await service.get_owned(appointment_id, current_user)

@router.put("/{appointment_id}/status", response_model=AppointmentOut)
async def update_status(appointment_id, payload: AppointmentStatusUpdate,
                         current_user = Depends(get_current_user),
                         service: AppointmentService = Depends(get_appointment_service)):
    return await service.update_status(appointment_id, current_user, payload.status, payload.cancel_reason)

@router.delete("/{appointment_id}", status_code=204)
async def delete_appointment(appointment_id, current_user = Depends(get_current_user),
                              service: AppointmentService = Depends(get_appointment_service)):
    await service.delete(appointment_id, current_user)