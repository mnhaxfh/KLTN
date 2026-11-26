"""Transient clinical drafts are separate from saved medical records."""

from sqlalchemy import BigInteger, Boolean, CheckConstraint, Column, DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.database import Base


class LiveScribeDraft(Base):
    __tablename__ = "live_scribe_drafts"

    room_name = Column(String(255), primary_key=True)
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id", ondelete="CASCADE"), nullable=False, index=True)
    session_started_at = Column(DateTime(timezone=True), nullable=False)
    version = Column(BigInteger, nullable=False, default=0, server_default="0")
    content = Column(JSONB, nullable=False)
    locked_fields = Column(JSONB, nullable=False, default=list, server_default="[]")
    processed_cursor = Column(JSONB, nullable=False, default=list, server_default="[]")
    status = Column(String(32), nullable=False, default="listening", server_default="listening")
    model = Column(String(255), nullable=False)
    prompt_version = Column(String(100), nullable=False)
    final = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        CheckConstraint("version >= 0", name="ck_live_scribe_version"),
        CheckConstraint("status IN ('listening','thinking','waiting_quota','waiting_provider','error')",
                        name="ck_live_scribe_status"),
    )
