import uuid
from sqlalchemy import Column, String, Text, Float, ForeignKey, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base


class TranscriptSegment(Base):
    __tablename__ = "transcript_segments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id", ondelete="CASCADE"),
                            nullable=False, index=True)
    speaker = Column(String(16), nullable=False)      # "doctor" | "patient"
    text = Column(Text, nullable=False)
    start_ts = Column(Float, nullable=False)          # epoch seconds, do agent worker gửi lên
    end_ts = Column(Float, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
