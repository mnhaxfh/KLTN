"""Đọc/ghi hộp thư Tele gốc; chỉ dentAI gọi bằng chữ ký riêng cho endpoint này."""
import hashlib
import hmac
import time
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from typing import Literal
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import get_db
from app.models.user import User
from app.repositories.notification_repository import NotificationRepository
from app.utils.appointment_navigation import notification_target

router = APIRouter(prefix="/integrations/dentai", tags=["Shared notifications"])


class NativeNotificationInput(BaseModel):
    action: Literal["list", "read", "read_all"]
    external_user_id: str = Field(min_length=1, max_length=120)
    security_version: int = Field(ge=0, strict=True)
    role: Literal["patient", "doctor", "receptionist", "admin"]
    limit: int = Field(default=20, ge=1, le=1050)
    is_read: bool | None = None
    notification_id: UUID | None = None


async def verify_native_signature(request: Request):
    secret = settings.TELEMEDICINE_WEBHOOK_SECRET
    if not secret:
        raise HTTPException(503, "Chưa cấu hình hộp thư chung.")
    timestamp = request.headers.get("x-notification-time", "")
    try:
        if not timestamp.isascii() or not timestamp.isdecimal() or len(timestamp) > 13 or abs(time.time() - int(timestamp)) > 60:
            raise ValueError()
    except ValueError as exc:
        raise HTTPException(401, "Yêu cầu thông báo đã hết hiệu lực.") from exc
    expected = hmac.new(secret.encode(), b"notifications.native\n" + timestamp.encode() + b"." + await request.body(),
                        hashlib.sha256).hexdigest()
    if not hmac.compare_digest(request.headers.get("x-notification-signature", ""), expected):
        raise HTTPException(401, "Chữ ký thông báo không hợp lệ.")


def native_item(row, role):
    type_ = getattr(row.type, "value", row.type)
    return {"id": "tele:" + str(row.id), "source": "tele", "type": type_, "data": row.data,
            "title": row.title, "message": row.content or "",
            "kind": "result" if type_ == "APPOINTMENT" else "message" if type_ == "CHAT" else "system",
            "level": "info", "link": "", "target": notification_target(type_, row.data, role),
            "is_read": row.is_read, "read_at": None, "created_at": row.created_at.isoformat()}


@router.post("/notifications", dependencies=[Depends(verify_native_signature)])
async def native_notifications(payload: NativeNotificationInput, db: AsyncSession = Depends(get_db)):
    user = await db.scalar(select(User).where(User.identity_source == "dentai", User.external_user_id == payload.external_user_id))
    if user is None:
        if payload.action == "read":
            raise HTTPException(404, "Không tìm thấy thông báo.")
        return {"results": [], "unread_count": 0, "updated_count": 0}
    if not user.is_active or user.security_version != payload.security_version or user.role.value != payload.role:
        raise HTTPException(403, "Phiên liên kết không còn hiệu lực.")
    repo = NotificationRepository(db)
    if payload.action == "list":
        rows = await repo.list_for_user(user.id, payload.is_read, payload.limit, 0)
        return {"results": [native_item(r, payload.role) for r in rows], "unread_count": await repo.unread_count(user.id)}
    if payload.action == "read":
        if payload.notification_id is None:
            raise HTTPException(422, "Cần mã thông báo.")
        row = await repo.get_by_id(payload.notification_id, user.id)
        if row is None:
            raise HTTPException(404, "Không tìm thấy thông báo.")
        count = await repo.mark_read(row.id, user.id)
        await db.refresh(row)
        return {"updated_count": count, "notification": native_item(row, payload.role)}
    return {"updated_count": await repo.mark_all_read(user.id)}
