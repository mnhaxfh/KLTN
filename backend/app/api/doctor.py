from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.models.user import UserRole
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.patient_repository import PatientRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.repositories.notification_repository import NotificationRepository
from app.repositories.device_token_repository import DeviceTokenRepository
from app.services.doctor_service import DoctorService
from app.services.notification_service import NotificationService
from app.schemas.doctor import DiagnoseRequest

router = APIRouter(prefix="/doctor", tags=["Doctor"])

def get_doctor_service(db: AsyncSession = Depends(get_db)) -> DoctorService:
    notif_service = NotificationService(NotificationRepository(db), DeviceTokenRepository(db))
    return DoctorService(
        AppointmentRepository(db), PatientRepository(db), MedicalRecordRepository(db), notif_service
    )

@router.get("/dashboard")
async def dashboard(current_user = Depends(require_role(UserRole.doctor)),
                     service: DoctorService = Depends(get_doctor_service)):
    return await service.get_dashboard(current_user.id)

@router.get("/patient/{patient_id}")
async def patient_detail(patient_id, current_user = Depends(require_role(UserRole.doctor)),
                          service: DoctorService = Depends(get_doctor_service)):
    patient, records, history = await service.get_patient_detail(current_user.id, patient_id)
    return {"patient": patient, "medical_records": records, "appointment_history": history}

@router.post("/diagnose")
async def diagnose(payload: DiagnoseRequest, current_user = Depends(require_role(UserRole.doctor)),
                    service: DoctorService = Depends(get_doctor_service)):
    return await service.diagnose(current_user.id, payload.appointment_id, payload.diagnosis, payload.prescription)