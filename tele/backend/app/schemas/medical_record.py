from pydantic import BaseModel, model_validator, Field
from datetime import datetime
from uuid import UUID
from typing import Literal
from app.schemas.media import protect_analyzed_images

class ReportPatientInfo(BaseModel):
    fullName: str
    dateOfBirth: str | None = None
    gender: str | None = None
    phoneNumber: str | None = None
    address: str | None = None
    patientId: str

class ReportAiRecord(BaseModel):
    dentalCaseId: int | None = None
    annotatedUrl: str | None = None
    clinicalCaption: str | None = None
    meta: dict | None = None

class ReportSnapshotOut(BaseModel):
    recordId: str
    patientInfo: ReportPatientInfo
    aiRecord: ReportAiRecord | None = None
    appointmentReason: str | None = None
    appointmentId: str | None = None
    scheduledAt: str | None = None
    reportDate: str | None = None
    doctorConclusion: str
    prescription: str | None = None
    doctorName: str | None = None

class ReportSourceOut(BaseModel):
    version: str
    snapshot: ReportSnapshotOut
    ready: bool = True
    error: str | None = None

class PdfStateOut(BaseModel):
    pdf_url: str | None = None
    pdf_source_version: str | None = None
    pdf_status: Literal["missing", "ready", "legacy_ready", "needs_regeneration", "legacy_unverified"] = "missing"

    @model_validator(mode="after")
    def hide_unverified_pdf(self):
        if self.pdf_status not in ("ready", "legacy_ready"):
            self.pdf_url = None
            self.pdf_source_version = None
        return self

class MedicalRecordSummaryOut(PdfStateOut):
    booking_eligible: bool = False
    id: UUID
    patient_id: UUID
    doctor_id: UUID | None = None
    ai_diagnosis_text: str | None = None
    doctor_diagnosis: str | None = None
    created_at: datetime
    source: str | None = None
    dental_case_id: int | None = None
    ai_result_metadata: dict | None = None
    pdf_url: str | None = None

    class Config:
        from_attributes = True

    @model_validator(mode="after")
    def use_authenticated_image_urls(self):
        self.ai_result_metadata = protect_analyzed_images(self.id, self.ai_result_metadata)
        return self

class MedicalRecordDetailOut(PdfStateOut):
    report_source: ReportSourceOut | None = None
    id: UUID
    patient_id: UUID
    doctor_id: UUID | None = None
    twin_id: UUID | None = None
    appointment_id: UUID | None = None
    chat_session_id: UUID | None = None
    ai_diagnosis_text: str | None = None
    ai_result_metadata: dict | None = None
    doctor_diagnosis: str | None = None
    prescription: str | None = None
    source: str | None = None
    dental_case_id: int | None = None
    created_at: datetime
    updated_at: datetime
    pdf_url: str | None = None
    access_scope: Literal["standard", "call_history"] = "standard"
    access_call_id: UUID | None = None
    doctor_name: str | None = None

    class Config:
        from_attributes = True

    @model_validator(mode="after")
    def use_authenticated_image_urls(self):
        self.ai_result_metadata = protect_analyzed_images(self.id, self.ai_result_metadata)
        return self

class MedicalRecordUpdate(BaseModel):
    doctor_diagnosis: str | None = Field(default=None, min_length=1, max_length=10000)
    prescription: str | None = Field(default=None, max_length=10000)

    @model_validator(mode="after")
    def at_least_one_field(self):
        if self.doctor_diagnosis is None and self.prescription is None:
            raise ValueError("At least one of doctor_diagnosis or prescription must be provided")
        return self
