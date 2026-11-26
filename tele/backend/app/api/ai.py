from app.core.dependencies import get_current_user
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.models.user import UserRole
from app.repositories.chat_repository import ChatRepository
from app.repositories.twin_repository import TwinRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.ai_service import AIService
from app.schemas.ai import (
    ChatSessionCreate, ChatSessionOut,
    ChatMessageIn, ChatHistoryOut,
    MessageAttachmentOut, MedicalRecordOut,
)

from app.core.feature_access import require_legacy_ai_enabled

router = APIRouter(prefix="/ai/chat", tags=["AI Chat"], dependencies=[Depends(require_legacy_ai_enabled)])


def get_ai_service(db: AsyncSession = Depends(get_db)) -> AIService:
    return AIService(ChatRepository(db), TwinRepository(db), MedicalRecordRepository(db))


@router.post("/session", response_model=ChatSessionOut, status_code=201)
async def create_session(
    payload: ChatSessionCreate,
    current_user=Depends(require_role(UserRole.patient)),
    service: AIService = Depends(get_ai_service),
):
    return await service.create_session(current_user.id, payload.twin_id)


@router.post("/message")
async def send_message(
    payload: ChatMessageIn,
    current_user=Depends(require_role(UserRole.patient)),
    service: AIService = Depends(get_ai_service),
):
    return StreamingResponse(
        service.send_message_stream(payload.session_id, current_user.id, payload.content),
        media_type="text/event-stream",
    )


@router.get("/history", response_model=ChatHistoryOut)
async def get_history(
    session_id: str,
    current_user=Depends(require_role(UserRole.patient)),
    service: AIService = Depends(get_ai_service),
):
    messages = await service.get_history(session_id, current_user.id)
    return ChatHistoryOut(session_id=session_id, messages=messages)


@router.post("/messages/{message_id}/attachments", response_model=MessageAttachmentOut, status_code=201)
async def attach_file(
    message_id: str,
    file: UploadFile = File(...),
    current_user=Depends(require_role(UserRole.patient)),
    service: AIService = Depends(get_ai_service),
):
    if file.content_type not in ("image/jpeg", "image/png"):
        raise HTTPException(400, "Only JPEG/PNG images are supported")
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(400, "File too large (max 10MB)")
    return await service.attach_file(message_id, current_user.id, content, file.content_type)


# NOTE: prefix は /ai/chat なので実際のパスは /ai/chat/upload-image
# spec では /ai/upload-image だが router prefix の都合で /ai/chat/upload-image になる
# main.py で別 router に分けるか、このまま使うか選択可
@router.post("/upload-image", response_model=MedicalRecordOut, status_code=201)
async def upload_image(
    file: UploadFile = File(...),
    twin_id: str = Form(...),
    chat_session_id: str | None = Form(None),
    current_user=Depends(require_role(UserRole.patient)),
    service: AIService = Depends(get_ai_service),
):
    if file.content_type not in ("image/jpeg", "image/png"):
        raise HTTPException(400, "Only JPEG/PNG images are supported")
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(400, "File too large (max 10MB)")
    return await service.upload_and_analyze(
        current_user.id, twin_id, content, file.content_type, chat_session_id
    )

@router.post("/session/{session_id}/extract", response_model=MedicalRecordOut, status_code=201)
async def extract_triage(
    session_id: str,
    current_user = Depends(require_role(UserRole.patient)),
    service: AIService = Depends(get_ai_service),
):
    record, metadata = await service.extract_triage(session_id, current_user.id)
    return record


