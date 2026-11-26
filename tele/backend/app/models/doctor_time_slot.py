# app/models/doctor_time_slot.py
import uuid, enum
from sqlalchemy import Column, DateTime, ForeignKey, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID, ENUM as PG_ENUM
from sqlalchemy.sql import func
from app.db.database import Base


class SlotStatus(str, enum.Enum):
    # value = chuỗi gửi xuống PostgreSQL — phải UPPERCASE để khớp enum slotstatus trong DB
    available = "AVAILABLE"
    reserved  = "RESERVED"
    booked    = "BOOKED"
    blocked   = "BLOCKED"


# Khai báo postgresql ENUM với create_type=False (đã tạo bằng migration),
# values_callable ép dùng .value (UPPERCASE) thay vì .name (lowercase).
_slotstatus_pg = PG_ENUM(
    "AVAILABLE", "RESERVED", "BOOKED", "BLOCKED",
    name="slotstatus",
    create_type=False,   # đã tạo qua migration — không để SQLAlchemy tạo lại
)


class DoctorTimeSlot(Base):
    __tablename__ = "doctor_time_slots"

    id          = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    schedule_id = Column(UUID(as_uuid=True), ForeignKey("doctor_schedules.id",  ondelete="CASCADE"), nullable=False)
    doctor_id   = Column(UUID(as_uuid=True), ForeignKey("doctors.doctor_id",    ondelete="CASCADE"), nullable=False)
    # Slot times are Vietnam wall-clock values; the DB columns are timestamp
    # without time zone (see the schedule-slot migration).
    start_time  = Column(DateTime(timezone=False), nullable=False)
    end_time    = Column(DateTime(timezone=False), nullable=False)
    status      = Column(_slotstatus_pg, nullable=False, default="AVAILABLE")
    reserved_until           = Column(DateTime, nullable=True)
    reserved_by_patient_id   = Column(UUID(as_uuid=True), ForeignKey("patients.patient_id"), nullable=True)
    created_at  = Column(DateTime(timezone=True), server_default=func.now())
    updated_at  = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (UniqueConstraint("doctor_id", "start_time", name="uq_doctor_slot_time"),)
