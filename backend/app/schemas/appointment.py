from pydantic import BaseModel, field_validator
from datetime import datetime, timezone
from uuid import UUID


# Bệnh nhân CHỈ gửi thời gian — bác sĩ do backend tự ghép, KHÔNG nhận doctor_id/slot_id từ FE
class AppointmentCreate(BaseModel):
    scheduled_at: datetime
    reason: str | None = None
    chat_session_id: UUID | None = None
    twin_id: UUID | None = None
    medical_record_id: UUID | None = None


class AppointmentStatusUpdate(BaseModel):
    status: str
    cancel_reason: str | None = None


class AppointmentOut(BaseModel):
    id: UUID
    patient_id: UUID
    doctor_id: UUID
    slot_id: UUID | None
    twin_id: UUID | None
    chat_session_id: UUID | None
    scheduled_at: datetime
    duration_minutes: int
    reason: str | None
    status: str
    payment_status: str
    cancel_reason: str | None
    created_at: datetime

    @field_validator("scheduled_at", "created_at", mode="after")
    @classmethod
    def ensure_utc(cls, v: datetime) -> datetime:
        """
        Slot/appointment time trong DB là giờ VN (UTC+7) lưu dạng naive (không offset).
        Gắn +07:00 để Pydantic serialize thành "2026-09-14T08:00:00+07:00",
        JS new Date(...) parse đúng → hiện 08:00 thay vì 15:00.
        """
        from datetime import timezone, timedelta
        VN_TZ = timezone(timedelta(hours=7))
        if v is not None and v.tzinfo is None:
            return v.replace(tzinfo=VN_TZ)
        return v

    class Config:
        from_attributes = True
