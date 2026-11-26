# app/models/appointment.py
import uuid, enum
from sqlalchemy import Column, String, Integer, BigInteger, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.database import Base

class AppointmentStatus(str, enum.Enum):
    pending = "pending"
    confirmed = "confirmed"
    completed = "completed"
    cancelled = "cancelled"
    rescheduled = "rescheduled"
    no_show = "no_show"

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
    cancellation_source = Column(String(12), nullable=True)
    cancelled_by_id = Column(UUID(as_uuid=True), ForeignKey("users.id", name="fk_appointments_cancelled_by"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    sync_sequence = Column(BigInteger, nullable=False, default=0, server_default="0")
    # Mỗi lần đổi lịch là một lần hẹn mới, dù giữ nguyên ID để đồng bộ.
    schedule_revision = Column(BigInteger, nullable=False, default=0, server_default="0")
    sync_context = Column(JSONB, nullable=True)
    # Lưu từng lần xác nhận; đổi lịch không xóa lịch sử vắng mặt trước đó.
    no_show_history = Column(JSONB, nullable=False, default=list, server_default="[]")
    # Lịch sử nội bộ; không đưa lý do thay bác sĩ vào kết quả cho bệnh nhân/bác sĩ.
    doctor_change_history = Column(JSONB, nullable=False, default=list, server_default="[]")

    # Relationships — luôn eager-load tường minh trong repository.
    patient = relationship("Patient", foreign_keys=[patient_id], lazy="raise")
    doctor = relationship("Doctor", foreign_keys=[doctor_id], primaryjoin="Appointment.doctor_id == Doctor.doctor_id", lazy="raise")
    medical_records = relationship(
        "MedicalRecord",
        primaryjoin="Appointment.id == MedicalRecord.appointment_id",
        lazy="raise",
    )

    @property
    def doctor_name(self):
        return self.doctor.full_name if self.doctor else None

    @property
    def doctor_specialty(self):
        return self.doctor.specialty if self.doctor else None

    @property
    def patient_name(self):
        return self.patient.full_name if self.patient else None

    @property
    def patient_phone(self):
        return self.patient.phone_number if self.patient else None

    @property
    def patient_date_of_birth(self):
        return self.patient.date_of_birth if self.patient else None

    @property
    def ai_record(self):
        return next((record for record in self.medical_records if record.source == "dentai" and record.deleted_at is None), None)

    @property
    def has_ai_context(self):
        return self.ai_record is not None or bool(self.sync_context)

    @property
    def ai_summary(self):
        return self.ai_record.ai_diagnosis_text if self.ai_record else None

    @property
    def dental_case_id(self):
        return self.ai_record.dental_case_id if self.ai_record else None
