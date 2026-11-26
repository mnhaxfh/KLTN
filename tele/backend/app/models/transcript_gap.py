"""Metadata tổng hợp phần audio không nhận; không chứa PCM/nội dung tư vấn."""
from sqlalchemy import BigInteger, Boolean, Column, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base


class TranscriptGap(Base):
    __tablename__ = "transcript_gaps"
    event_id = Column(UUID(as_uuid=True), primary_key=True)
    call_id = Column(UUID(as_uuid=True), ForeignKey("video_call_logs.id", ondelete="CASCADE"), nullable=False, index=True)
    worker_id = Column(UUID(as_uuid=True), nullable=False)
    publication_id = Column(String(128), nullable=False)
    speaker = Column(String(16), nullable=False)
    version = Column(BigInteger, nullable=False)
    start_ts = Column(Float, nullable=False)
    end_ts = Column(Float, nullable=False)
    dropped_duration_ms = Column(BigInteger, nullable=False)
    dropped_frames = Column(BigInteger, nullable=False)
    gap_count = Column(Integer, nullable=False)
    recovered = Column(Boolean, nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
