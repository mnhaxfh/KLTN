from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.utils.datetime import as_utc_datetime, as_vietnam_datetime


class CompletedAppointmentHistoryOut(BaseModel):
    appointment_id: UUID
    scheduled_at: datetime
    doctor_id: UUID
    doctor_name: str | None
    reason: str | None
    record_id: UUID | None


class BookingContextRef(BaseModel):
    case_ref: str = Field(min_length=1, max_length=80)
    image_ref: str = Field(min_length=1, max_length=80)


class AppointmentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    doctor_id: UUID
    scheduled_at: datetime
    reason: str | None = Field(default=None, max_length=500)
    chat_session_id: UUID | None = None
    twin_id: UUID | None = None
    medical_record_id: UUID | None = None
    context_ref: BookingContextRef | None = None

    @field_validator("reason")
    @classmethod
    def normalize_reason(cls, value):
        if value is None:
            return None
        return value.strip() or None

    @field_validator("scheduled_at")
    @classmethod
    def normalize_booking_time(cls, value):
        try:
            normalized = as_utc_datetime(value)
            as_vietnam_datetime(normalized)
        except (OverflowError, ValueError) as exc:
            raise ValueError("Thời gian khám nằm ngoài phạm vi hỗ trợ") from exc
        return normalized


class AppointmentStatusUpdate(BaseModel):
    status: str
    cancel_reason: str | None = None
    scheduled_at: datetime | None = None
    no_show_reason: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_transition_payload(self):
        allowed = {"confirmed", "completed", "cancelled", "rescheduled", "no_show"}
        if self.status not in allowed:
            raise ValueError("Trạng thái lịch hẹn không hợp lệ")
        if self.status == "rescheduled" and self.scheduled_at is None:
            raise ValueError("scheduled_at là bắt buộc khi đổi lịch")
        if self.status == "cancelled" and not (self.cancel_reason or "").strip():
            raise ValueError("Vui lòng nhập lý do huỷ lịch")
        if self.status == "no_show" and not (self.no_show_reason or "").strip():
            raise ValueError("Vui lòng nhập lý do ghi nhận vắng mặt")
        return self


class NoShowEntry(BaseModel):
    at: datetime
    scheduled_at: datetime
    actor_id: UUID
    actor_role: str
    reason: str
    schedule_revision: int | None = None


class AppointmentDoctorChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    doctor_id: UUID
    expected_schedule_revision: int = Field(ge=0, strict=True)
    reason: str = Field(min_length=1, max_length=500)

    @field_validator("reason", mode="before")
    @classmethod
    def trim_change_reason(cls, value):
        return value.strip() if isinstance(value, str) else value


class AppointmentDoctorOption(BaseModel):
    doctor_id: UUID
    full_name: str
    specialty: str | None = None


class AppointmentDoctorOptions(BaseModel):
    appointment_id: UUID
    current_doctor_id: UUID
    current_doctor_name: str | None = None
    schedule_revision: int
    scheduled_at: datetime
    duration_minutes: int
    server_time: datetime
    change_deadline: datetime
    can_change: bool
    block_reason: str | None = None
    doctors: list[AppointmentDoctorOption] = Field(default_factory=list)

    @field_validator("scheduled_at", "server_time", "change_deadline", mode="after")
    @classmethod
    def vietnam_time(cls, value):
        return as_vietnam_datetime(value)


class ActiveChangeRequestOut(BaseModel):
    id: UUID
    kind: str
    status: str
    version: int


class LatestChangeProposalOut(BaseModel):
    id: UUID
    request_id: UUID
    status: str
    expires_at: datetime


class AppointmentOut(BaseModel):
    id: UUID
    patient_id: UUID
    doctor_id: UUID
    doctor_name: str | None = None
    doctor_specialty: str | None = None
    patient_name: str | None = None
    patient_phone: str | None = None
    patient_date_of_birth: date | None = None
    has_ai_context: bool = False
    metadata_sync_pending: bool = False
    ai_summary: str | None = None
    dental_case_id: int | None = None
    slot_id: UUID | None
    twin_id: UUID | None
    chat_session_id: UUID | None
    scheduled_at: datetime
    duration_minutes: int
    reason: str | None
    status: str
    payment_status: str
    cancel_reason: str | None
    cancellation_source: str | None = None
    can_request_change: bool = False
    change_request_block_reason: str | None = None
    active_change_request: ActiveChangeRequestOut | None = None
    latest_change_proposal: LatestChangeProposalOut | None = None
    created_at: datetime
    no_show_history: list[NoShowEntry] = Field(default_factory=list)
    scheduled_end_at: datetime | None = None
    attendance_deadline: datetime | None = None
    server_time: datetime | None = None
    join_opens_at: datetime | None = None
    join_too_early: bool = False
    is_overdue: bool = False
    overdue_unconfirmed: bool = False
    can_join: bool = False
    join_block_reason: str | None = None
    can_mark_no_show: bool = False
    attendance_verification_pending: bool = False
    schedule_revision: int = 0
    can_change_doctor: bool = False
    doctor_change_deadline: datetime | None = None
    doctor_change_block_reason: str | None = None

    @field_validator("scheduled_at", "created_at", mode="after")
    @classmethod
    def serialize_in_vietnam_time(cls, value: datetime) -> datetime:
        """Expose all appointment timestamps as explicit UTC+07:00 values."""
        return as_vietnam_datetime(value)

    class Config:
        from_attributes = True
