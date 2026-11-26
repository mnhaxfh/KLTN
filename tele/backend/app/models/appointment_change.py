"""Yêu cầu, phương án và quyết định độc lập với lịch khám chính thức."""
import uuid

from sqlalchemy import (BigInteger, Boolean, CheckConstraint, Column, DateTime, ForeignKey,
                        Index, Integer, String, UniqueConstraint, text)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from app.db.database import Base


class AppointmentChangeRequest(Base):
    __tablename__ = "appointment_change_requests"
    __table_args__ = (
        CheckConstraint("kind IN ('doctor_change','reschedule','cancel')", name="ck_change_request_kind"),
        CheckConstraint("status IN ('open','in_progress','resolved','rejected','withdrawn','superseded')",
                        name="ck_change_request_status"),
        CheckConstraint("version >= 0 AND expected_schedule_revision >= 0 AND original_duration_minutes > 0",
                        name="ck_change_request_numbers"),
        CheckConstraint("length(trim(reason_internal)) BETWEEN 1 AND 1000", name="ck_change_request_reason"),
        UniqueConstraint("requested_by_id", "request_key", name="uq_change_request_key"),
        Index("uq_change_request_active", "appointment_id", unique=True,
              postgresql_where=text("status IN ('open','in_progress')")),
        Index("ix_change_request_queue", "status", "created_at", "id"),
        Index("ix_change_request_appointment", "appointment_id", "created_at", "id"),
    )
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id"), nullable=False)
    requested_by_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    request_key = Column(UUID(as_uuid=True), nullable=False)
    payload_hash = Column(String(64), nullable=False)
    kind = Column(String(20), nullable=False)
    status = Column(String(20), nullable=False, default="open", server_default="open")
    expected_schedule_revision = Column(BigInteger, nullable=False)
    original_doctor_id = Column(UUID(as_uuid=True), ForeignKey("doctors.doctor_id"), nullable=False)
    original_scheduled_at = Column(DateTime(timezone=True), nullable=False)
    original_duration_minutes = Column(Integer, nullable=False)
    reason_internal = Column(String(1000), nullable=False)
    patient_message = Column(String(500), nullable=True)
    is_urgent = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    received_by_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    version = Column(BigInteger, nullable=False, default=0, server_default="0")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())


class AppointmentChangeProposal(Base):
    __tablename__ = "appointment_change_proposals"
    __table_args__ = (
        UniqueConstraint("request_id", "version", name="uq_change_proposal_version"),
        CheckConstraint("version > 0 AND duration_minutes > 0", name="ck_change_proposal_numbers"),
        CheckConstraint("status IN ('awaiting_patient','applied','rejected','expired','withdrawn','superseded','unavailable')",
                        name="ck_change_proposal_status"),
        Index("uq_change_proposal_waiting", "request_id", unique=True,
              postgresql_where=text("status = 'awaiting_patient'")),
        Index("ix_change_proposal_expiry", "status", "expires_at"),
    )
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    request_id = Column(UUID(as_uuid=True), ForeignKey("appointment_change_requests.id"), nullable=False)
    version = Column(BigInteger, nullable=False)
    doctor_id = Column(UUID(as_uuid=True), ForeignKey("doctors.doctor_id"), nullable=False)
    scheduled_at = Column(DateTime(timezone=True), nullable=False)
    duration_minutes = Column(Integer, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    patient_message = Column(String(500), nullable=False)
    status = Column(String(20), nullable=False, default="awaiting_patient", server_default="awaiting_patient")
    created_by_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AppointmentChangeDecision(Base):
    __tablename__ = "appointment_change_decisions"
    __table_args__ = (
        UniqueConstraint("proposal_id", name="uq_change_decision_proposal"),
        CheckConstraint("choice IN ('approved','rejected')", name="ck_change_decision_choice"),
        CheckConstraint("(channel = 'web' AND NOT on_behalf AND actor_id = patient_id) OR "
                        "(channel = 'phone' AND on_behalf AND actor_id <> patient_id)",
                        name="ck_change_decision_channel"),
    )
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    proposal_id = Column(UUID(as_uuid=True), ForeignKey("appointment_change_proposals.id"), nullable=False)
    actor_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.patient_id"), nullable=False)
    choice = Column(String(12), nullable=False)
    channel = Column(String(10), nullable=False)
    on_behalf = Column(Boolean, nullable=False)
    note_internal = Column(String(1000), nullable=True)
    contact_last_four = Column(String(4), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AppointmentChangeEvent(Base):
    __tablename__ = "appointment_change_events"
    __table_args__ = (
        UniqueConstraint("request_id", "version", name="uq_change_event_version"),
        CheckConstraint("version >= 0", name="ck_change_event_version"),
        CheckConstraint("actor_id IS NOT NULL OR action IN ('proposal_expired','superseded')",
                        name="ck_change_event_system_actor"),
        CheckConstraint("action IN ('created','received','withdrawn','rejected','superseded',"
                        "'proposed','proposal_withdrawn','proposal_expired','proposal_unavailable',"
                        "'patient_rejected','applied','provider_cancelled')",
                        name="ck_change_event_action"),
    )
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    request_id = Column(UUID(as_uuid=True), ForeignKey("appointment_change_requests.id"), nullable=False)
    version = Column(BigInteger, nullable=False)
    action = Column(String(20), nullable=False)
    actor_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    note_internal = Column(String(1000), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AppointmentChangeOperation(Base):
    """Khóa gửi lặp gắn với phiên thao tác; không lưu số điện thoại/nội dung thô."""
    __tablename__ = "appointment_change_operations"
    __table_args__ = (UniqueConstraint("actor_id", "request_key", name="uq_change_operation_key"),)
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id"), nullable=False)
    actor_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    request_key = Column(UUID(as_uuid=True), nullable=False)
    payload_hash = Column(String(64), nullable=False)
    operation = Column(String(30), nullable=False)
    result_id = Column(UUID(as_uuid=True), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
