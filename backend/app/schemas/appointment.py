from pydantic import BaseModel
from datetime import datetime
from uuid import UUID

class AppointmentCreate(BaseModel):
    doctor_id: UUID
    chat_session_id: UUID | None = None
    scheduled_at: datetime
    duration_minutes: int = 30
    reason: str | None = None

class AppointmentStatusUpdate(BaseModel):
    status: str
    cancel_reason: str | None = None

class AppointmentOut(BaseModel):
    id: UUID
    patient_id: UUID
    doctor_id: UUID
    twin_id: UUID | None
    chat_session_id: UUID | None
    scheduled_at: datetime
    duration_minutes: int
    reason: str | None
    status: str
    payment_status: str
    cancel_reason: str | None
    created_at: datetime

    class Config:
        from_attributes = True