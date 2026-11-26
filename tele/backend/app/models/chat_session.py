# app/models/chat_session.py
import uuid, enum
from sqlalchemy import Column, String, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.database import Base

class ChatSessionStatus(str, enum.Enum):
    active = "active"
    ended = "ended"

class ChatSession(Base):
    __tablename__ = "chat_sessions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.patient_id"), nullable=False, index=True)
    twin_id = Column(UUID(as_uuid=True), ForeignKey("doctor_digital_twins.id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(String(255), nullable=True)
    llm_model_used = Column(String(100), nullable=True)
    status = Column(Enum(ChatSessionStatus), default=ChatSessionStatus.active)
    started_at = Column(DateTime(timezone=True), server_default=func.now())
    ended_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    messages = relationship("ChatMessage", back_populates="session", order_by="ChatMessage.created_at")