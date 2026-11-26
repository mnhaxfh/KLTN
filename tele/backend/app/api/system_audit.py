"""Lịch sử Tele chỉ được đọc qua quản trị dentAI bằng chữ ký riêng."""
import hashlib
import hmac
import time
from datetime import date, datetime, time as day_time
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import get_db
from app.models.system_audit_log import SystemAuditLog
from app.services.dentai_client import DentAIClient
from app.services.system_audit import ACTION_LABELS, BUSINESS_ACTIONS, CATEGORY_LABELS, outcome_for, safe_result_detail

router = APIRouter(prefix="/integrations/dentai", tags=["System audit"])
PAGE_SIZE = 30


class AuditLogInput(BaseModel):
    external_user_id: str = Field(min_length=1, max_length=120, pattern=r"^dentai_user_[a-zA-Z0-9_-]+$")
    security_version: int = Field(ge=0, strict=True)
    page: int = Field(default=1, ge=1, le=100000)
    category: Literal["", "business", "error"] = ""
    action: str = Field(default="", max_length=100)
    actor: str = Field(default="", max_length=150)
    actor_external_ids: list[str] = Field(default_factory=list, max_length=1000)
    date_from: date | None = None
    date_to: date | None = None

    @model_validator(mode="after")
    def ordered_dates(self):
        if self.action and self.action not in BUSINESS_ACTIONS:
            raise ValueError("Chỉ hỗ trợ lịch sử nghiệp vụ Tele.")
        if self.date_from and self.date_to and self.date_from > self.date_to:
            raise ValueError("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.")
        return self


async def verify_audit_signature(request: Request):
    secret = settings.TELEMEDICINE_WEBHOOK_SECRET
    if not secret:
        raise HTTPException(503, "Chưa cấu hình lịch sử Tele.")
    stamp = request.headers.get("x-audit-time", "")
    if not stamp.isascii() or not stamp.isdecimal() or len(stamp) > 13 or abs(time.time() - int(stamp)) > 60:
        raise HTTPException(401, "Yêu cầu lịch sử đã hết hiệu lực.")
    expected = hmac.new(secret.encode(), b"audit.logs\n" + stamp.encode() + b"." + await request.body(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(request.headers.get("x-audit-signature", ""), expected):
        raise HTTPException(401, "Chữ ký lịch sử không hợp lệ.")


@router.post("/audit-logs", dependencies=[Depends(verify_audit_signature)])
async def list_audit_logs(payload: AuditLogInput, response: Response, db: AsyncSession = Depends(get_db)):
    # Admin không cần tạo tài khoản/hồ sơ admin Tele hay mở quyền quản trị cũ.
    authority = await DentAIClient().get_account_state(payload.external_user_id)
    if not authority.active or authority.role != "admin" or authority.version != payload.security_version:
        raise HTTPException(403, "Chỉ quản trị viên dentAI đang hoạt động được xem lịch sử Tele.")
    # Giới hạn cả dữ liệu lẫn tổng số bản ghi, kể cả log xác thực/quản trị
    # đã được ghi bởi bản xem thử trước. Không cần xoá dữ liệu cũ.
    conditions = [SystemAuditLog.action.in_(BUSINESS_ACTIONS),
                  SystemAuditLog.category.in_(("business", "error"))]
    if payload.category:
        conditions.append(SystemAuditLog.category == payload.category)
    if payload.action:
        conditions.append(SystemAuditLog.action == payload.action)
    if payload.actor:
        # Không cho dấu %/_ trong ô tìm kiếm mở rộng thành wildcard.
        actor = payload.actor.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        conditions.append(or_(SystemAuditLog.actor_label.ilike("%" + actor + "%", escape="\\"),
                              SystemAuditLog.external_user_id.in_(payload.actor_external_ids)))
    tz = ZoneInfo("Asia/Ho_Chi_Minh")
    if payload.date_from:
        conditions.append(SystemAuditLog.created_at >= datetime.combine(payload.date_from, day_time.min, tz))
    if payload.date_to:
        conditions.append(SystemAuditLog.created_at <= datetime.combine(payload.date_to, day_time.max, tz))
    count = await db.scalar(select(func.count()).select_from(SystemAuditLog).where(*conditions))
    rows = (await db.scalars(select(SystemAuditLog).where(*conditions)
                            .order_by(SystemAuditLog.created_at.desc(), SystemAuditLog.id.desc())
                            .offset((payload.page - 1) * PAGE_SIZE).limit(PAGE_SIZE))).all()
    response.headers["Cache-Control"] = "no-store"
    return {"count": count, "page": payload.page, "page_size": PAGE_SIZE, "next": None, "previous": None,
            "results": [{"id": "tele:" + str(row.id), "source": "tele", "category": row.category,
                         "category_display": CATEGORY_LABELS.get(row.category, row.category),
                         "action": row.action, "action_display": ACTION_LABELS.get(row.action, row.action),
                         "module": "telemedicine", "module_display": "Telemedicine", "actor": None,
                         "actor_label": row.actor_label, "external_user_id": row.external_user_id,
                         "target_user": None, "target_user_label": row.target_id, "target_case": None, "target_scan": None,
                         "detail": {"method": row.method, "route": row.route, "http_status": row.status_code,
                                    **safe_result_detail(row.result_detail),
                                    "outcome": outcome_for(row.status_code, safe_result_detail(row.result_detail))[0],
                                    "outcome_severity": outcome_for(row.status_code, safe_result_detail(row.result_detail))[1]},
                         "ip_address": None, "created_at": row.created_at.isoformat()}
                        for row in rows]}
