# app/models/doctor_digital_twin.py
import uuid
from sqlalchemy import Column, String, Text, Boolean, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func
from app.db.database import Base

class DoctorDigitalTwin(Base):
    __tablename__ = "doctor_digital_twins"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    doctor_id = Column(UUID(as_uuid=True), ForeignKey("doctors.doctor_id", ondelete="CASCADE"), nullable=False, unique=True)
    twin_name = Column(String(255), nullable=False)
    base_model = Column(String(100), default="llama-3.2-vision")
    lora_adapter_path = Column(String(500), nullable=True)
    system_prompt = Column(Text, nullable=True)
    vision_analysis_style = Column(Text, nullable=True)
    rag_collection_name = Column(String(255), nullable=True)
    communication_style = Column(JSONB, nullable=True)
    voice_clone_id = Column(String(255), nullable=True)
    avatar_config = Column(JSONB, nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())