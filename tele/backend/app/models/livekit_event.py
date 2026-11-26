"""Biên nhận webhook đã xác thực; lưu cùng giao dịch với bằng chứng tham gia."""
from sqlalchemy import Column, String, DateTime, ForeignKey, func
from sqlalchemy.dialects.postgresql import UUID

from app.db.database import Base


class LiveKitEvent(Base):
    __tablename__ = "livekit_events"

    event_id = Column(String(128), primary_key=True)
    payload_hash = Column(String(64), nullable=False)
    event_type = Column(String(64), nullable=False)
    call_log_id = Column(UUID(as_uuid=True), ForeignKey("video_call_logs.id"), nullable=False, index=True)
    participant_identity = Column(String(255), nullable=True)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    received_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
