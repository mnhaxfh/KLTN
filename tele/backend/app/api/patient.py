from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.models.user import UserRole
from app.repositories.patient_repository import PatientRepository
from app.repositories.user_repository import UserRepository
from app.services.patient_service import PatientService
from app.schemas.patient import PatientProfileOut, PatientProfileUpdate, PatientDashboardOut
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.medical_record_repository import MedicalRecordRepository

router = APIRouter(prefix="/patients", tags=["Patient"])

def get_patient_service(db: AsyncSession = Depends(get_db)) -> PatientService:
    return PatientService(
        PatientRepository(db), UserRepository(db),
        AppointmentRepository(db), MedicalRecordRepository(db),
    )
@router.get("/me", response_model=PatientProfileOut)
async def get_me(current_user = Depends(require_role(UserRole.patient)),
                  service: PatientService = Depends(get_patient_service)):
    return await service.get_profile(current_user)

@router.put("/me", response_model=PatientProfileOut)
async def update_me(payload: PatientProfileUpdate,
                     current_user = Depends(require_role(UserRole.patient)),
                     service: PatientService = Depends(get_patient_service)):
    return await service.update_profile(current_user, payload.model_dump(exclude_unset=True))

@router.get("/dashboard", response_model=PatientDashboardOut)
async def dashboard(current_user = Depends(require_role(UserRole.patient)),
                     service: PatientService = Depends(get_patient_service)):
    return await service.get_dashboard(current_user)