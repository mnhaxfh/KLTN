"""Private durable integration data. Never expose envelopes through public APIs."""
import uuid
from sqlalchemy import Column, String, Text, BigInteger, Integer, Boolean, DateTime, ForeignKey, UniqueConstraint, Index
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base


class WebhookOutbox(Base):
    __tablename__ = "webhook_outbox"
    event_id = Column(String(120), primary_key=True)
    event_type = Column(String(50), nullable=False)
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id", ondelete="RESTRICT"), nullable=False)
    sequence = Column(BigInteger, nullable=False)
    raw_body = Column(Text, nullable=False)
    payload_hash = Column(String(64), nullable=False)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    status = Column(String(20), nullable=False, default="pending", server_default="pending")
    attempts = Column(Integer, nullable=False, default=0, server_default="0")
    repair_mode = Column(Boolean, nullable=False, default=False, server_default="false")
    next_attempt_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    lease_token = Column(UUID(as_uuid=True), nullable=True)
    lease_until = Column(DateTime(timezone=True), nullable=True)
    last_http_status = Column(Integer, nullable=True)
    error_code = Column(String(80), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    delivered_at = Column(DateTime(timezone=True), nullable=True)
    __table_args__ = (
        UniqueConstraint("appointment_id", "sequence", name="uq_webhook_appointment_sequence"),
        Index("ix_webhook_due", "status", "next_attempt_at"),
    )


class SyncCheckpoint(Base):
    __tablename__ = "sync_checkpoints"
    name = Column(String(80), primary_key=True)
    cursor = Column(UUID(as_uuid=True), nullable=True)
    scanned = Column(BigInteger, nullable=False, default=0, server_default="0")
    differences = Column(BigInteger, nullable=False, default=0, server_default="0")
    unresolved = Column(BigInteger, nullable=False, default=0, server_default="0")
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
