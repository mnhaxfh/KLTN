import hashlib
import hmac
import time
from uuid import UUID
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.config import settings
from app.db.session import get_db
from app.services.account_state import apply_snapshot, enforce_snapshot
from app.models.user import User, UserRole
from app.models.doctor import Doctor, ApprovalStatus
from app.repositories.doctor_schedule_repository import DoctorScheduleRepository

router = APIRouter(prefix="/integrations/dentai", tags=["Account state"])


class AccountStateInput(BaseModel):
    event_id: UUID
    external_user_id: str = Field(min_length=1, max_length=80, pattern=r"^dentai_user_[a-zA-Z0-9_-]+$")
    version: int = Field(ge=0, strict=True)
    active: bool = Field(strict=True)
    role: str = Field(min_length=1, max_length=30)


async def verify_account_signature(request: Request):
    if not settings.TELEMEDICINE_WEBHOOK_SECRET:
        raise HTTPException(503, "Chưa cấu hình xác thực đồng bộ tài khoản.")
    timestamp = request.headers.get("x-dentai-timestamp", "")
    try:
        if abs(time.time() - int(timestamp)) > 60:
            raise ValueError()
    except ValueError as exc:
        raise HTTPException(401, "Yêu cầu đồng bộ không hợp lệ.") from exc
    raw = await request.body()
    expected = hmac.new(settings.TELEMEDICINE_WEBHOOK_SECRET.encode(), timestamp.encode() + b"." + raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(request.headers.get("x-dentai-signature", ""), expected):
        raise HTTPException(401, "Yêu cầu đồng bộ không hợp lệ.")


@router.post("/account-state", dependencies=[Depends(verify_account_signature)])
async def sync_account_state(payload: AccountStateInput, db: AsyncSession = Depends(get_db)):
    await apply_snapshot(payload, db)
    result = await enforce_snapshot(payload.external_user_id)
    return {"accepted": True, "enforcement_status": result}


class DoctorWorkdaysInput(BaseModel):
    external_user_id: str = Field(min_length=1, max_length=80, pattern=r"^dentai_user_[a-zA-Z0-9_-]+$")
    from_date: date
    to_date: date


@router.post("/doctor-workdays", dependencies=[Depends(verify_account_signature)])
async def doctor_workdays(payload: DoctorWorkdaysInput, db: AsyncSession = Depends(get_db)):
    """Đọc lịch đúng identity dentAI; không cấp JWT hay quyền quản lý lịch."""
    if not 0 <= (payload.to_date - payload.from_date).days <= 92:
        raise HTTPException(400, "Khoảng ngày phải từ 1 đến 93 ngày.")
    user = await db.scalar(select(User).where(User.identity_source == "dentai", User.external_user_id == payload.external_user_id))
    if user is None:
        return []
    doctor = await db.get(Doctor, user.id)
    if not user.is_active or user.role != UserRole.doctor or not doctor or doctor.approval_status != ApprovalStatus.approved:
        raise HTTPException(403, "Bác sĩ chưa được phép sử dụng lịch làm việc.")
    return await DoctorScheduleRepository(db).list_for_doctor(user.id, payload.from_date, payload.to_date)
