from pydantic import BaseModel, model_validator, Field
from app.schemas.appointment import CompletedAppointmentHistoryOut
from app.schemas.media import protect_analyzed_images
from uuid import UUID
from datetime import datetime, date

class DoctorDashboardOut(BaseModel):
    today_appointments: int
    in_progress: int
    completed_today: int
    pending_patients: int

class PatientSummaryOut(BaseModel):
    patient_id: UUID
    full_name: str
    date_of_birth: date | None
    gender: str | None
    blood_type: str | None
    medical_history: str | None

    class Config:
        from_attributes = True

class MedicalRecordSummaryOut(BaseModel):
    id: UUID
    ai_diagnosis_text: str | None
    doctor_diagnosis: str | None
    ai_result_metadata: dict | None = None
    created_at: datetime

    class Config:
        from_attributes = True

    @model_validator(mode="after")
    def use_authenticated_image_urls(self):
        self.ai_result_metadata = protect_analyzed_images(self.id, self.ai_result_metadata)
        return self

class PatientDetailOut(BaseModel):
    patient: PatientSummaryOut
    medical_records: list[MedicalRecordSummaryOut]
    appointment_history: list[dict]
    completed_appointments: list[CompletedAppointmentHistoryOut]

class DiagnoseRequest(BaseModel):
    appointment_id: UUID
    diagnosis: str = Field(min_length=1, max_length=10000)
    prescription: str | None = Field(default=None, max_length=10000)

class DoctorAdminOut(BaseModel):
    doctor_id: UUID
    full_name: str
    email: str | None = None
    specialty: str
    experience_years: int | None
    approval_status: str
    created_at: datetime
    class Config:
        from_attributes = True
