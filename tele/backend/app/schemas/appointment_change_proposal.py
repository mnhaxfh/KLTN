"""Hợp đồng phương án: không nhận vai trò, hạn hoặc danh tính do trình duyệt khai."""
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ProposalCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    expected_request_version: int = Field(ge=0, strict=True)
    doctor_id: UUID
    scheduled_at: datetime
    patient_message: str = Field(min_length=1, max_length=500)

    @field_validator("scheduled_at")
    @classmethod
    def timezone_required(cls, value):
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("Giờ đề xuất phải kèm múi giờ.")
        return value


class ProposalAction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_proposal_version: int = Field(ge=1, strict=True)


class ProposalDecision(ProposalAction):
    choice: Literal["approved", "rejected"]


class ProposalPhoneDecision(ProposalDecision):
    contacted_patient: Literal[True]
    contact_phone: str = Field(min_length=8, max_length=20)
    note_internal: str = Field(min_length=1, max_length=1000)

    @field_validator("contacted_patient", mode="before")
    @classmethod
    def attestation_required(cls, value):
        if value is not True:
            raise ValueError("Cần xác nhận đã thực sự trao đổi với bệnh nhân.")
        return value

    @field_validator("note_internal")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Cần ghi chú cuộc trao đổi với bệnh nhân.")
        return value.strip()


class ProviderCancel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    expected_schedule_revision: int = Field(ge=0, strict=True)
    reason: str = Field(min_length=1, max_length=500)


class DecisionReceipt(BaseModel):
    choice: str
    channel: Literal["web", "phone"]
    on_behalf: bool
    actor_id: UUID
    actor_name: str
    created_at: datetime


class ProposalOut(BaseModel):
    id: UUID
    request_id: UUID
    appointment_id: UUID
    version: int
    status: str
    original_doctor_id: UUID
    original_doctor_name: str
    original_scheduled_at: datetime
    doctor_id: UUID
    doctor_name: str
    scheduled_at: datetime
    duration_minutes: int
    expires_at: datetime
    patient_message: str
    schedule_revision: int
    server_time: datetime
    decision: DecisionReceipt | None = None


class ProviderCancelOut(BaseModel):
    appointment_id: UUID
    status: Literal["cancelled"]
    cancellation_source: Literal["provider"]
    schedule_revision: int


class ProposalOption(BaseModel):
    doctor_id: UUID
    doctor_name: str
    scheduled_at: datetime
    expires_at: datetime


class ProposalOptionsOut(BaseModel):
    appointment_id: UUID
    schedule_revision: int
    server_time: datetime
    options: list[ProposalOption]
