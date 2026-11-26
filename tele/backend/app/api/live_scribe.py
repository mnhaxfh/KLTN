"""Additive doctor-only polling and mutation endpoints for live drafts."""

from typing import Annotated
import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.user import UserRole
from app.repositories.live_scribe_repository import LiveScribeRepository
from app.schemas.live_scribe import Capability, DraftResponse, FieldPatch, RoomRequest, UnchangedResponse
from app.services.live_scribe_service import LiveScribeService, get_live_scribe_manager

router = APIRouter(prefix="/calls", tags=["Live Scribe"])
logger = logging.getLogger(__name__)


async def safe_result(operation):
    try:
        return await operation
    except HTTPException:
        raise
    except Exception:
        # SQL/Pydantic exceptions may contain draft text. Do not let the generic
        # request logger print their values or provider configuration.
        logger.warning("live_scribe category=request_failed")
        raise HTTPException(503, "live_scribe_unavailable") from None


def get_live_scribe_service(db: AsyncSession = Depends(get_db)):
    if not settings.LIVE_SCRIBE_ENABLED:
        raise HTTPException(404, "Tính năng bản nháp chưa bật.")
    return LiveScribeService(LiveScribeRepository(db), get_live_scribe_manager())


@router.get("/live-scribe/config", response_model=Capability)
async def capability(current_user=Depends(get_current_user)):
    if current_user.role != UserRole.doctor:
        raise HTTPException(403, "Chỉ bác sĩ được sử dụng bản nháp.")
    return {"enabled": settings.LIVE_SCRIBE_ENABLED}


@router.get("/{appointment_id}/live-scribe", response_model=DraftResponse | UnchangedResponse)
async def get_draft(appointment_id: UUID, room_name: Annotated[str, Query(min_length=1, max_length=255)],
                    service=Depends(get_live_scribe_service), current_user=Depends(get_current_user),
                    since_version: Annotated[int | None, Query(ge=0)] = None):
    return await safe_result(service.get(appointment_id, room_name, current_user, since_version))


@router.patch("/{appointment_id}/live-scribe", response_model=DraftResponse)
async def edit_draft(appointment_id: UUID, payload: FieldPatch, service=Depends(get_live_scribe_service),
                     current_user=Depends(get_current_user)):
    return await safe_result(service.patch(appointment_id, payload, current_user))


@router.post("/{appointment_id}/live-scribe/finalize", response_model=DraftResponse, status_code=202)
async def finalize_draft(appointment_id: UUID, payload: RoomRequest, service=Depends(get_live_scribe_service),
                         current_user=Depends(get_current_user)):
    return await safe_result(service.finalize(appointment_id, payload.room_name, current_user))
