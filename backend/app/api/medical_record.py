from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.medical_record_service import MedicalRecordService
from app.schemas.medical_record import MedicalRecordSummaryOut, MedicalRecordDetailOut, MedicalRecordUpdate

router = APIRouter(prefix="/medical-records", tags=["Medical Record"])

def get_medical_record_service(db: AsyncSession = Depends(get_db)) -> MedicalRecordService:
    return MedicalRecordService(MedicalRecordRepository(db))

@router.get("", response_model=list[MedicalRecordSummaryOut])
async def list_medical_records(current_user = Depends(get_current_user),
                                service: MedicalRecordService = Depends(get_medical_record_service)):
    return await service.list_for_user(current_user)

@router.get("/by-patient/{patient_id}", response_model=list[MedicalRecordDetailOut])
async def list_by_patient(patient_id: str,
                           current_user = Depends(get_current_user),
                           service: MedicalRecordService = Depends(get_medical_record_service)):
    """Doctor xem tất cả hồ sơ bệnh án của 1 bệnh nhân (dùng trong video call)."""
    return await service.list_by_patient_for_doctor(patient_id, current_user)

@router.get("/{record_id}", response_model=MedicalRecordDetailOut)
async def get_medical_record(record_id, current_user = Depends(get_current_user),
                              service: MedicalRecordService = Depends(get_medical_record_service)):
    return await service.get_detail(record_id, current_user)

@router.put("/{record_id}", response_model=MedicalRecordDetailOut)
async def update_medical_record(record_id, payload: MedicalRecordUpdate,
                                 current_user = Depends(get_current_user),
                                 service: MedicalRecordService = Depends(get_medical_record_service)):
    return await service.update(record_id, current_user, payload.model_dump(exclude_unset=True))