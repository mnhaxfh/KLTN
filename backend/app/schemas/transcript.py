from uuid import UUID
from pydantic import BaseModel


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


class TreatmentRecordOut(BaseModel):
    trieu_chung: str | None = None
    tien_su: str | None = None
    kham_lam_sang: str | None = None
    chan_doan_so_bo: str | None = None
    huong_dieu_tri: str | None = None
    ket_luan: str | None = None          # Đoạn văn kết luận tổng hợp của bác sĩ tư vấn
    raw_transcript: str | None = None   # trả kèm để bác sĩ đối chiếu khi chỉnh sửa