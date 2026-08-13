# app/models/video_call_log.py
import uuid, enum
from sqlalchemy import Column, String, Integer, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class VideoCallStatus(str, enum.Enum):
    completed = "completed"
    missed = "missed"
    rejected = "rejected"

class VideoCallLog(Base):
    __tablename__ = "video_call_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id"), nullable=False, index=True)
    room_id = Column(String(255), nullable=False)
    status = Column(Enum(VideoCallStatus), nullable=True)  # NULL = đang diễn ra
    started_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    duration_seconds = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())