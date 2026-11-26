from uuid import UUID
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator


class TranscriptSegmentIn(BaseModel):
    room_name: str          # dạng "appointment-<uuid>", agent worker gửi nguyên ctx.room.name
    speaker: str             # "doctor" | "patient"
    text: str
    start_ts: float
    end_ts: float


class TranscriptSegmentOut(BaseModel):
    id: UUID
    speaker: str
    text: str
    start_ts: float
    end_ts: float

    class Config:
        from_attributes = True


class TranscriptGapIn(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    event_id: UUID
    worker_id: UUID
    room_name: str = Field(min_length=1, max_length=255)
    publication_id: str = Field(min_length=1, max_length=128)
    speaker: Literal["doctor", "patient"]
    version: int = Field(ge=1, le=2**63 - 1, strict=True)
    start_ts: float = Field(ge=0)
    end_ts: float = Field(ge=0)
    dropped_duration_ms: int = Field(ge=1, le=2**63 - 1, strict=True)
    dropped_frames: int = Field(ge=1, le=2**63 - 1, strict=True)
    gap_count: int = Field(ge=1, le=2**31 - 1, strict=True)
    recovered: bool = Field(strict=True)

    @model_validator(mode="after")
    def valid_range(self):
        if self.end_ts < self.start_ts or self.gap_count > self.dropped_frames:
            raise ValueError("Khoảng gián đoạn không hợp lệ.")
        return self


class TranscriptGapOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    event_id: UUID
    speaker: Literal["doctor", "patient"]
    start_ts: float
    end_ts: float
    dropped_duration_ms: int
    dropped_frames: int
    gap_count: int
    recovered: bool


class TranscriptViewOut(BaseModel):
    appointment_id: UUID
    room_name: str | None
    segments: list[TranscriptSegmentOut]
    gaps: list[TranscriptGapOut]


class TreatmentRecordOut(BaseModel):
    trieu_chung: str | None = None
    tien_su: str | None = None
    kham_lam_sang: str | None = None
    chan_doan_so_bo: str | None = None
    huong_dieu_tri: str | None = None
    ket_luan: str | None = None          # Đoạn văn kết luận tổng hợp của bác sĩ tư vấn
    raw_transcript: str | None = None   # trả kèm để bác sĩ đối chiếu khi chỉnh sửa
