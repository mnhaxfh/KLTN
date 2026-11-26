"""API phương án dùng chung cho bệnh nhân và lễ tân; danh tính lấy từ phiên."""
from uuid import UUID
from datetime import date
from fastapi import APIRouter, Depends, Header, Request
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.dependencies import require_role
from app.db.session import get_db
from app.models.user import UserRole
from app.schemas.appointment_change_proposal import (ProposalCreate, ProposalAction, ProposalDecision,
    ProposalPhoneDecision, ProposalOut, ProviderCancel, ProviderCancelOut, ProposalOptionsOut)
from app.services.appointment_change_proposal import AppointmentChangeProposalService
from app.services.system_audit import remember_result

router = APIRouter(tags=["Phương án điều chỉnh lịch hẹn"])
reader = require_role(UserRole.doctor, UserRole.patient, UserRole.receptionist)
receptionist = require_role(UserRole.receptionist)


def get_proposal_service(db: AsyncSession = Depends(get_db)):
    return AppointmentChangeProposalService(db)


@router.get("/appointments/{appointment_id}/change-options", response_model=ProposalOptionsOut)
async def options(appointment_id: UUID, target_date: date,
    user=Depends(receptionist), service=Depends(get_proposal_service)):
    return await service.options(appointment_id, target_date, user)


@router.post("/appointment-change-requests/{request_id}/proposals", response_model=ProposalOut, status_code=201)
async def propose(request_id: UUID, payload: ProposalCreate, request: Request,
    idempotency_key: UUID = Header(alias="Idempotency-Key"),
    user=Depends(receptionist), service=Depends(get_proposal_service)):
    result = await service.create_proposal(request_id, payload, idempotency_key, user)
    remember_result(request, target_id=result.id)
    return result


@router.get("/appointment-change-requests/{request_id}/proposals", response_model=list[ProposalOut])
async def list_proposals(request_id: UUID, user=Depends(reader), service=Depends(get_proposal_service)):
    return await service.list_proposals(request_id, user)


@router.get("/appointment-change-proposals/{proposal_id}", response_model=ProposalOut)
async def detail(proposal_id: UUID, user=Depends(reader), service=Depends(get_proposal_service)):
    return await service.detail_proposal(proposal_id, user)


@router.post("/appointment-change-proposals/{proposal_id}/withdraw", response_model=ProposalOut)
async def withdraw(proposal_id: UUID, payload: ProposalAction, request: Request,
    idempotency_key: UUID = Header(alias="Idempotency-Key"),
    user=Depends(receptionist), service=Depends(get_proposal_service)):
    result = await service.withdraw_proposal(proposal_id, payload, idempotency_key, user)
    remember_result(request, target_id=result.id)
    return result


@router.post("/appointment-change-proposals/{proposal_id}/decision", response_model=ProposalOut)
async def decide(proposal_id: UUID, payload: ProposalDecision, request: Request,
    idempotency_key: UUID = Header(alias="Idempotency-Key"),
    user=Depends(require_role(UserRole.patient)), service=Depends(get_proposal_service)):
    result = await service.decide(proposal_id, payload, idempotency_key, user)
    remember_result(request, target_id=result.id)
    return result


@router.post("/appointment-change-proposals/{proposal_id}/phone-decision", response_model=ProposalOut)
async def phone_decide(proposal_id: UUID, payload: ProposalPhoneDecision, request: Request,
    idempotency_key: UUID = Header(alias="Idempotency-Key"),
    user=Depends(receptionist), service=Depends(get_proposal_service)):
    result = await service.decide(proposal_id, payload, idempotency_key, user, phone=True)
    remember_result(request, target_id=result.id)
    return result


@router.post("/appointments/{appointment_id}/provider-cancel", response_model=ProviderCancelOut)
async def cancel(appointment_id: UUID, payload: ProviderCancel, request: Request,
    idempotency_key: UUID = Header(alias="Idempotency-Key"),
    user=Depends(receptionist), service=Depends(get_proposal_service)):
    result = await service.provider_cancel(appointment_id, payload, idempotency_key, user)
    remember_result(request, target_id=result.appointment_id)
    return result
