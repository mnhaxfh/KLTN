"""Nhật ký hoạt động Tele; không phụ thuộc hồ sơ admin Tele."""
import uuid

from sqlalchemy import Column, DateTime, Index, Integer, String, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.sql import func

from app.db.database import Base


class SystemAuditLog(Base):
    __tablename__ = "system_audit_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # Snapshot định danh; không khoá/chặn nghiệp vụ hay mất dấu khi xoá tài khoản.
    actor_id = Column(UUID(as_uuid=True), nullable=True)
    actor_label = Column(String(255), nullable=False)
    external_user_id = Column(String(120), nullable=True)
    category = Column(String(16), nullable=False)
    action = Column(String(100), nullable=False)
    target_id = Column(String(120), nullable=True)
    method = Column(String(10), nullable=False)
    route = Column(String(200), nullable=False)
    status_code = Column(Integer, nullable=True)
    result_detail = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        Index("ix_system_audit_created", "created_at", "id"),
        Index("ix_system_audit_action_created", "action", "created_at"),
    )
