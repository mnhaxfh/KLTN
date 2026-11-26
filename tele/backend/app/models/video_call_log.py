# app/models/video_call_log.py
import uuid, enum
from sqlalchemy import Column, String, Integer, DateTime, Enum, ForeignKey, BigInteger, Boolean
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
    # Participants belong to this session; appointment assignments can change.
    # NULL is reserved for legacy calls whose original participants are unknown.
    doctor_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    patient_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    # Mã phiên gốc dentAI; không lưu cookie/JWT và không phải FK sang DB khác.
    doctor_login_session_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    patient_login_session_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    doctor_security_version = Column(BigInteger, nullable=False, default=0, server_default="0")
    patient_security_version = Column(BigInteger, nullable=False, default=0, server_default="0")
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    end_reason = Column(String(40), nullable=True)
    # Chỉ ghi khi backend quan sát identity bệnh nhân thật trong LiveKit.
    patient_joined_at = Column(DateTime(timezone=True), nullable=True)
    schedule_revision = Column(BigInteger, nullable=False, default=0, server_default="0")
    # Ghi trước khi trả token: True = có thể đã cấp, False = chưa cấp, NULL = dữ liệu cũ chưa biết.
    patient_token_issued = Column(Boolean, nullable=True, default=False)
