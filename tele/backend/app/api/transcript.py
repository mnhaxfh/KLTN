from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.transcript_repository import TranscriptRepository
from app.services.transcript_service import TranscriptService
from app.schemas.transcript import (TranscriptSegmentIn, TranscriptSegmentOut, TreatmentRecordOut,
                                    TranscriptGapIn, TranscriptViewOut)

router = APIRouter(prefix="/calls", tags=["Call Transcript"])


def get_transcript_service(db: AsyncSession = Depends(get_db)) -> TranscriptService:
    return TranscriptService(TranscriptRepository(db), AppointmentRepository(db))


async def verify_internal_secret(x_internal_secret: str = Header(...)):
    """Agent worker không có JWT người dùng — xác thực bằng shared secret nội bộ,
    đặt INTERNAL_API_SECRET trong .env, khớp với agent-worker/agent_worker.py."""
    if x_internal_secret != settings.INTERNAL_API_SECRET:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid internal secret")


@router.post("/transcript-segments", status_code=201, dependencies=[Depends(verify_internal_secret)])
async def receive_transcript_segment(payload: TranscriptSegmentIn,
                                      service: TranscriptService = Depends(get_transcript_service)):
    await service.ingest_segment(payload)
    return {"status": "ok"}


@router.post("/transcript-gaps", dependencies=[Depends(verify_internal_secret)])
async def receive_transcript_gap(payload: TranscriptGapIn,
                                 service: TranscriptService = Depends(get_transcript_service)):
    await service.ingest_gap(payload)
    return {"status": "ok"}


@router.get("/{appointment_id}/transcript-view", response_model=TranscriptViewOut)
async def get_transcript_view(appointment_id: UUID, response: Response,
                              room_name: str | None = Query(default=None, min_length=1, max_length=255),
                              current_user=Depends(get_current_user),
                              service: TranscriptService = Depends(get_transcript_service)):
    response.headers["Cache-Control"] = "private, no-store"
    return await service.get_view(appointment_id, current_user, room_name)


@router.get("/{appointment_id}/transcript", response_model=list[TranscriptSegmentOut])
async def get_transcript(appointment_id: str, current_user=Depends(get_current_user),
                          service: TranscriptService = Depends(get_transcript_service)):
    return await service.get_transcript(appointment_id, current_user)


@router.post("/{appointment_id}/summarize", response_model=TreatmentRecordOut)
async def summarize_call(appointment_id: str, current_user=Depends(get_current_user),
                          service: TranscriptService = Depends(get_transcript_service)):
    # Đổi settings.LLAMA_DEFAULT_MODEL thành twin.base_model nếu bạn muốn dùng đúng
    # model đã cấu hình riêng cho từng bác sĩ (Digital Twin), thay vì model mặc định chung.
    return await service.summarize(appointment_id, current_user, settings.LLAMA_DEFAULT_MODEL)
