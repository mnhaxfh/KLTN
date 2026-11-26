from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


ChangeKind = Literal["doctor_change", "reschedule", "cancel"]
ChangeStatus = Literal["open", "in_progress", "resolved", "rejected", "withdrawn", "superseded"]


class ChangeRequestCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: ChangeKind
    expected_schedule_revision: int = Field(ge=0, strict=True)
    reason_internal: str = Field(min_length=1, max_length=1000)
    patient_message: str | None = Field(default=None, max_length=500)
    is_urgent: bool = Field(default=False, strict=True)

    @field_validator("reason_internal", mode="before")
    @classmethod
    def trim_text(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("patient_message", mode="before")
    @classmethod
    def normalize_message(cls, value):
        return (value.strip() or None) if isinstance(value, str) else value


class ChangeRequestAction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_request_version: int = Field(ge=0, strict=True)


class ChangeRequestReject(ChangeRequestAction):
    note_internal: str = Field(min_length=1, max_length=1000)
    patient_message: str | None = Field(default=None, max_length=500)

    @field_validator("note_internal", "patient_message", mode="before")
    @classmethod
    def trim_text(cls, value):
        return value.strip() if isinstance(value, str) else value


class ChangeRequestPublicOut(BaseModel):
    id: UUID
    appointment_id: UUID
    kind: ChangeKind
    status: ChangeStatus
    patient_message: str
    original_scheduled_at: datetime
    original_duration_minutes: int
    version: int
    is_current: bool
    created_at: datetime
    updated_at: datetime
    server_time: datetime


class ChangeRequestStaffOut(ChangeRequestPublicOut):
    reason_internal: str
    is_urgent: bool
    expected_schedule_revision: int
    original_doctor_id: UUID
    requested_by_id: UUID
    received_by_id: UUID | None


class ChangeEventOut(BaseModel):
    version: int
    action: str
    actor_id: UUID | None
    note_internal: str | None
    created_at: datetime


class ChangeRequestDetailOut(BaseModel):
    request: ChangeRequestStaffOut | ChangeRequestPublicOut
    # Chỉ bác sĩ tạo yêu cầu và lễ tân được nhận nhật ký nội bộ.
    history: list[ChangeEventOut] | None = None


class ChangeRequestPage(BaseModel):
    items: list[ChangeRequestStaffOut | ChangeRequestPublicOut]
    total: int
    limit: int
    offset: int
