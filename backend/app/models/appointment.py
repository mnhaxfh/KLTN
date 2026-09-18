# app/models/appointment.py
import uuid, enum
from sqlalchemy import Column, String, Integer, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.database import Base

class AppointmentStatus(str, enum.Enum):
    pending = "pending"
    confirmed = "confirmed"
    completed = "completed"
    cancelled = "cancelled"

class PaymentStatus(str, enum.Enum):
    free = "free"
    unpaid = "unpaid"
    paid = "paid"

class Appointment(Base):
    __tablename__ = "appointments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.patient_id"), nullable=False, index=True)
    doctor_id = Column(UUID(as_uuid=True), ForeignKey("doctors.doctor_id"), nullable=False, index=True)
    twin_id = Column(UUID(as_uuid=True), ForeignKey("doctor_digital_twins.id", ondelete="SET NULL"), nullable=True)
    chat_session_id = Column(UUID(as_uuid=True), ForeignKey("chat_sessions.id", ondelete="SET NULL"), nullable=True)
    slot_id = Column(UUID(as_uuid=True), ForeignKey("doctor_time_slots.id", ondelete="SET NULL"), nullable=True, index=True)
    scheduled_at = Column(DateTime(timezone=True), nullable=False)
    duration_minutes = Column(Integer, nullable=False, default=30)
    reason = Column(String(500), nullable=True)
    status = Column(Enum(AppointmentStatus), nullable=False, default=AppointmentStatus.pending)
    payment_status = Column(Enum(PaymentStatus), nullable=False, default=PaymentStatus.free)
    cancel_reason = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    # Relationships — dùng cho selectinload trong get_upcoming()
    doctor = relationship("Doctor", foreign_keys=[doctor_id], primaryjoin="Appointment.doctor_id == Doctor.doctor_id", lazy="raise")