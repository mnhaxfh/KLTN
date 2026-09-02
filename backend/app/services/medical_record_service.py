from fastapi import HTTPException, status
from app.repositories.medical_record_repository import MedicalRecordRepository

class MedicalRecordService:
    def __init__(self, repo: MedicalRecordRepository):
        self.repo = repo

    async def list_for_user(self, current_user):
        if current_user.role.value == "patient":
            return await self.repo.list_by_patient(current_user.id)
        elif current_user.role.value == "doctor":
            return await self.repo.list_by_doctor(current_user.id)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only patient or doctor can list medical records")

    async def list_by_patient_for_doctor(self, patient_id, current_user):
        if current_user.role.value != "doctor":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only doctor can access this endpoint")
        return await self.repo.list_by_patient(patient_id)

    async def get_detail(self, record_id, current_user):
        record = await self.repo.get_by_id(record_id)
        if not record:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Medical record not found")
        if current_user.id not in (record.patient_id, record.doctor_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your medical record")
        return record

    async def update(self, record_id, current_user, data: dict):
        record = await self.repo.get_by_id(record_id)
        if not record:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Medical record not found")
        if current_user.role.value != "doctor" or record.doctor_id != current_user.id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the responsible doctor can edit this record")
        return await self.repo.update(record, data)