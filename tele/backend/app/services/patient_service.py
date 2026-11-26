import asyncio
from fastapi import HTTPException
from app.repositories.patient_repository import PatientRepository
from app.repositories.user_repository import UserRepository
from app.schemas.patient import (
    PatientProfileOut,
    PatientDashboardOut,
    UpcomingAppointmentOut,
    LatestAiResultOut,
    LatestPrescriptionOut,
)


class PatientService:
    def __init__(self, patient_repo: PatientRepository, user_repo: UserRepository,
                 appointment_repo=None, record_repo=None):
        self.patient_repo = patient_repo
        self.user_repo = user_repo
        self.appointment_repo = appointment_repo
        self.record_repo = record_repo

    async def get_profile(self, current_user) -> PatientProfileOut:
        patient = await self.patient_repo.get_by_id(current_user.id)
        return PatientProfileOut(
            patient_id=patient.patient_id,
            email=current_user.email,
            **{
                k: getattr(patient, k)
                for k in ["full_name", "phone_number", "date_of_birth", "gender",
                          "address", "blood_type", "medical_history"]
            },
        )

    async def update_profile(self, current_user, data: dict):
        if getattr(current_user, "identity_source", None) == "dentai" and "phone_number" in data:
            raise HTTPException(409, "Vui lòng cập nhật số điện thoại trong hồ sơ dentAI.")
        patient = await self.patient_repo.get_by_id(current_user.id, for_update=data.get("full_name") is not None)
        await self.patient_repo.update(patient, data)
        return await self.get_profile(current_user)

    async def get_dashboard(self, current_user) -> PatientDashboardOut:
        if not self.appointment_repo or not self.record_repo:
            # Fallback stub nếu chưa inject đủ repo
            return PatientDashboardOut(
                total_visits=0, upcoming_appointments=[],
                latest_ai_result=None, latest_prescription=None,
            )

        total_visits, upcoming, ai_record, rx_record = await asyncio.gather(
            self.appointment_repo.count_completed(current_user.id),
            self.appointment_repo.get_upcoming(current_user.id),
            self.record_repo.get_latest_with_ai_result(current_user.id),
            self.record_repo.get_latest_with_prescription(current_user.id),
        )

        # a.doctor được eager-load bằng selectinload trong get_upcoming()
        # nên truy cập a.doctor.full_name ở đây là an toàn
        upcoming_out = [
            UpcomingAppointmentOut(
                id=a.id,
                doctor_name=a.doctor.full_name if a.doctor else "Unknown",
                scheduled_at=a.scheduled_at,
                status=a.status.value,
            )
            for a in upcoming
        ]

        return PatientDashboardOut(
            total_visits=total_visits,
            upcoming_appointments=upcoming_out,
            latest_ai_result=LatestAiResultOut(
                medical_record_id=ai_record.id,
                ai_diagnosis_text=ai_record.ai_diagnosis_text,
                created_at=ai_record.created_at,
            ) if ai_record else None,
            latest_prescription=LatestPrescriptionOut(
                medical_record_id=rx_record.id,
                prescription=rx_record.prescription,
                created_at=rx_record.created_at,
            ) if rx_record else None,
        )
