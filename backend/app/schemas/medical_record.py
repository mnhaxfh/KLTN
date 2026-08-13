from pydantic import BaseModel, model_validator
from datetime import datetime
from uuid import UUID

class MedicalRecordSummaryOut(BaseModel):
    id: UUID
    patient_id: UUID
    doctor_id: UUID
    ai_diagnosis_text: str | None
    doctor_diagnosis: str | None
    created_at: datetime

    class Config:
        from_attributes = True

class MedicalRecordDetailOut(BaseModel):
    id: UUID
    patient_id: UUID
    doctor_id: UUID
    twin_id: UUID | None
    appointment_id: UUID | None
    chat_session_id: UUID | None
    ai_diagnosis_text: str | None
    ai_result_metadata: dict | None
    doctor_diagnosis: str | None
    prescription: str | None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

class MedicalRecordUpdate(BaseModel):
    doctor_diagnosis: str | None = None
    prescription: str | None = None

    @model_validator(mode="after")
    def at_least_one_field(self):
        if self.doctor_diagnosis is None and self.prescription is None:
            raise ValueError("At least one of doctor_diagnosis or prescription must be provided")
        return self