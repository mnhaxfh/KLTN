"""ĐC-01: API yêu cầu; các API gửi/áp dụng phương án thuộc ĐC-02."""
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_role
from app.db.session import get_db
from app.models.user import UserRole
from app.schemas.appointment_change import (ChangeKind, ChangeStatus, ChangeRequestCreate,
    ChangeRequestAction, ChangeRequestReject, ChangeRequestStaffOut, ChangeRequestPage, ChangeRequestDetailOut)
from app.services.appointment_change import AppointmentChangeService
from app.services.system_audit import remember_result


router = APIRouter(tags=["Yêu cầu điều chỉnh lịch hẹn"])
reader = require_role(UserRole.doctor, UserRole.receptionist, UserRole.patient)


def get_change_service(db: AsyncSession = Depends(get_db)):
    return AppointmentChangeService(db)


@router.post("/appointments/{appointment_id}/change-requests", response_model=ChangeRequestStaffOut, status_code=201)
async def create_request(appointment_id: UUID, payload: ChangeRequestCreate, request: Request,
    idempotency_key: UUID = Header(alias="Idempotency-Key"),
    user=Depends(require_role(UserRole.doctor, UserRole.receptionist)), service=Depends(get_change_service)):
    result = await service.create(appointment_id, payload, idempotency_key, user)
    remember_result(request, target_id=result.id)
    return result


@router.get("/appointment-change-requests", response_model=ChangeRequestPage)
async def list_requests(appointment_id: UUID | None = None, status: ChangeStatus | None = None,
    kind: ChangeKind | None = None, limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=10000), user=Depends(reader), service=Depends(get_change_service)):
    return await service.list(user, appointment_id=appointment_id, status=status, kind=kind, limit=limit, offset=offset)


@router.get("/appointment-change-requests/{request_id}", response_model=ChangeRequestDetailOut,
            response_model_exclude_none=True)
async def get_request(request_id: UUID, user=Depends(reader), service=Depends(get_change_service)):
    return await service.detail(request_id, user)


@router.post("/appointment-change-requests/{request_id}/receive", response_model=ChangeRequestStaffOut)
async def receive_request(request_id: UUID, payload: ChangeRequestAction, request: Request,
    user=Depends(require_role(UserRole.receptionist)), service=Depends(get_change_service)):
    result = await service.act(request_id, "received", payload, user)
    remember_result(request, target_id=result.id)
    return result


@router.post("/appointment-change-requests/{request_id}/withdraw", response_model=ChangeRequestStaffOut)
async def withdraw_request(request_id: UUID, payload: ChangeRequestAction, request: Request,
    user=Depends(require_role(UserRole.doctor)), service=Depends(get_change_service)):
    result = await service.act(request_id, "withdrawn", payload, user)
    remember_result(request, target_id=result.id)
    return result


@router.post("/appointment-change-requests/{request_id}/reject", response_model=ChangeRequestStaffOut)
async def reject_request(request_id: UUID, payload: ChangeRequestReject, request: Request,
    user=Depends(require_role(UserRole.receptionist)), service=Depends(get_change_service)):
    result = await service.act(request_id, "rejected", payload, user)
    remember_result(request, target_id=result.id)
    return result
