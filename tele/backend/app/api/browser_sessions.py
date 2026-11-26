"""Gia hạn bằng grant một lần; JWT Tele cũ không phải quyền cấp lại token."""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import create_access_token
from app.core.access_policy import require_allowed_identity, require_eligible_doctor
from app.db.session import get_db
from app.models.user import User, UserRole
from app.services.dentai_client import DentAIClient
from app.schemas.auth import UserOut
from app.services.display_profile import load_user_out

router = APIRouter(prefix="/auth/session", tags=["Phiên chung"])


class SessionRenewRequest(BaseModel):
    grant: str = Field(min_length=32, max_length=256)
    session_id: UUID
    audience: Literal["patient", "staff"]


class SessionRenewResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    session_id: UUID
    user_id: UUID
    role: str
    expires_at: str
    server_time: str
    user: UserOut | None = None


@router.post("/renew", response_model=SessionRenewResponse)
async def renew_session(payload: SessionRenewRequest, db: AsyncSession = Depends(get_db)):
    if not settings.unified_sessions_enabled:
        raise HTTPException(503, "Phiên chung chưa được bật.")
    client = DentAIClient()
    state = await client.exchange_session_grant(grant=payload.grant, session_id=str(payload.session_id), audience=payload.audience)
    expected_audience = "patient" if state.role == "patient" else "staff"
    if state.role not in {"patient", "doctor", "receptionist", "admin"} or payload.audience != expected_audience:
        raise HTTPException(403, "Vé không thuộc ứng dụng đích.")
    # Danh tính lấy duy nhất từ dịch vụ dentAI; không nhận user_id/role do client tự gán.
    user = await db.scalar(select(User).where(User.identity_source == "dentai",
                                            User.external_user_id == state.external_user_id).with_for_update())
    if (user is None or not user.is_active or user.security_version != state.security_version
            or user.role.value != state.role):
        raise HTTPException(401, "Tài khoản liên kết không còn hiệu lực. Vui lòng đăng nhập lại từ dentAI.")
    require_allowed_identity(user)
    if user.role == UserRole.doctor:
        await require_eligible_doctor(db, user.id)
    state = await client.get_session_state(str(payload.session_id), user.external_user_id, user.security_version, user.role.value)
    token = create_access_token(str(user.id), user.role.value, user.security_version, session_id=str(state.session_id))
    return SessionRenewResponse(access_token=token, session_id=state.session_id, user_id=user.id, role=user.role.value,
                                expires_at=state.expires_at, server_time=state.server_time,
                                user=await load_user_out(user, db, display=state))
