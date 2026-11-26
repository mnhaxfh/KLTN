# app/models/medical_record.py
import uuid
from sqlalchemy import Column, Text, DateTime, ForeignKey, Integer, String, Index, BigInteger
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func, text
from app.db.database import Base

class MedicalRecord(Base):
    __tablename__ = "medical_records"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.patient_id"), nullable=False, index=True)
    doctor_id = Column(UUID(as_uuid=True), ForeignKey("doctors.doctor_id"), nullable=True, index=True)
    twin_id = Column(UUID(as_uuid=True), ForeignKey("doctor_digital_twins.id", ondelete="SET NULL"), nullable=True)
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id", ondelete="SET NULL"), nullable=True, index=True)
    chat_session_id = Column(UUID(as_uuid=True), ForeignKey("chat_sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    ai_diagnosis_text = Column(Text, nullable=True)
    ai_result_metadata = Column(JSONB, nullable=True)
    doctor_diagnosis = Column(Text, nullable=True)
    prescription = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    deleted_at = Column(DateTime(timezone=True), nullable=True)

    # dentAI integration fields
    # Dùng index=True ở đây chỉ để tạo single-column index thường.
    # Unique constraint thật nằm ở __table_args__ bên dưới (composite partial index)
    # để khớp chính xác với migration — tránh autogenerate sinh diff giả.
    dental_case_id = Column(Integer, nullable=True, index=True)
    source = Column(String(50), nullable=True, index=True)
    pdf_url = Column(String, nullable=True)
    report_revision = Column(BigInteger, nullable=False, default=0, server_default="0")
    pdf_source_version = Column(String(100), nullable=True)
    consultation_completed_at = Column(DateTime(timezone=True), nullable=True)
    consultation_updated_at = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        # Composite unique partial index — khớp với migration b2c3d4e5f6a7
        # Partial condition: chỉ enforce khi dental_case_id IS NOT NULL
        Index(
            "uq_medical_records_source_dental_case_id",
            "source",
            "dental_case_id",
            unique=True,
            postgresql_where=text("dental_case_id IS NOT NULL"),
        ),
    )
