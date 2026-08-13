from pydantic import BaseModel
from datetime import date, datetime
from uuid import UUID

class PatientProfileOut(BaseModel):
    patient_id: UUID
    email: str
    full_name: str
    phone_number: str | None
    date_of_birth: date | None
    gender: str | None
    address: str | None
    blood_type: str | None
    medical_history: str | None

    class Config:
        from_attributes = True

class PatientProfileUpdate(BaseModel):
    full_name: str | None = None
    phone_number: str | None = None
    date_of_birth: date | None = None
    gender: str | None = None
    address: str | None = None
    blood_type: str | None = None
    medical_history: str | None = None

class UpcomingAppointmentOut(BaseModel):
    id: UUID
    doctor_name: str
    scheduled_at: datetime
    status: str

class LastVisitOut(BaseModel):
    appointment_id: UUID
    date: date
    diagnosis_summary: str | None

class UpcomingAppointmentOut(BaseModel):
    id: UUID
    doctor_name: str
    scheduled_at: datetime
    status: str

class LatestAiResultOut(BaseModel):
    medical_record_id: UUID
    ai_diagnosis_text: str
    created_at: datetime

class LatestPrescriptionOut(BaseModel):
    medical_record_id: UUID
    prescription: str
    created_at: datetime

class PatientDashboardOut(BaseModel):
    total_visits: int
    upcoming_appointments: list[UpcomingAppointmentOut]
    latest_ai_result: LatestAiResultOut | None
    latest_prescription: LatestPrescriptionOut | None