from sqlalchemy import BigInteger, CheckConstraint, Column, String, Text, Date, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class Patient(Base):
    __tablename__ = "patients"

    patient_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    full_name = Column(String(255), nullable=False)
    dentai_legacy_report_name = Column(String(255), nullable=True)
    phone_number = Column(String(20), nullable=True)
    dentai_phone_version = Column(BigInteger, nullable=True)
    __table_args__ = (CheckConstraint("dentai_phone_version IS NULL OR dentai_phone_version > 0",
                                    name="ck_patient_dentai_phone_version"),)
    date_of_birth = Column(Date, nullable=True)
    gender = Column(String(10), nullable=True)
    address = Column(String(500), nullable=True)
    blood_type = Column(String(5), nullable=True)
    medical_history = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    def dentai_name_changes(self, display_name: str, legacy_report_name: str | None) -> dict:
        display_name = display_name.strip()
        if not display_name:
            return {}
        legacy_report_name = (legacy_report_name or "").strip() or None
        if legacy_report_name == display_name:
            legacy_report_name = None
        if (self.full_name, self.dentai_legacy_report_name) == (display_name, legacy_report_name):
            return {}
        return {"full_name": display_name, "dentai_legacy_report_name": legacy_report_name}
