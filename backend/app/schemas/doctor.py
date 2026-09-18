from pydantic import BaseModel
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

class PatientDetailOut(BaseModel):
    patient: PatientSummaryOut
    medical_records: list[MedicalRecordSummaryOut]
    appointment_history: list[dict]

class DiagnoseRequest(BaseModel):
    appointment_id: UUID
    diagnosis: str
    prescription: str | None = None

class DoctorAdminOut(BaseModel):
    doctor_id: UUID
    full_name: str
    specialty: str
    experience_years: int | None
    approval_status: str
    created_at: datetime
    class Config:
        from_attributes = True
