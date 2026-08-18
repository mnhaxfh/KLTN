from fastapi import HTTPException, status
from app.repositories.twin_repository import TwinRepository
from app.repositories.doctor_repository import DoctorRepository
from app.models.doctor import ApprovalStatus
from app.schemas.twin import TwinPublicOut


class TwinService:
    def __init__(self, twin_repo: TwinRepository, doctor_repo: DoctorRepository):
        self.twin_repo = twin_repo
        self.doctor_repo = doctor_repo

    async def create(self, doctor_id, data: dict):
        doctor = await self.doctor_repo.get_by_id(doctor_id)
        if not doctor or doctor.approval_status != ApprovalStatus.approved:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Doctor not approved yet")
        if await self.twin_repo.get_by_doctor_id(doctor_id):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Twin already exists, use PUT to update")
        return await self.twin_repo.create(doctor_id, **data)

    async def get_own(self, doctor_id):
        twin = await self.twin_repo.get_by_doctor_id(doctor_id)
        if not twin:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Twin not found")
        return twin

    async def update_own(self, doctor_id, data: dict):
        twin = await self.get_own(doctor_id)
        return await self.twin_repo.update(twin, data)

    async def list_public(self, specialty: str | None) -> list[TwinPublicOut]:
        rows = await self.twin_repo.list_active_with_doctor(specialty)
        return [
            TwinPublicOut(
                id=twin.id,
                doctor_id=twin.doctor_id,
                twin_name=twin.twin_name,
                doctor_full_name=doctor.full_name,
                specialty=doctor.specialty,
                rating=float(doctor.rating),
                avatar_config=twin.avatar_config,
            )
            for twin, doctor in rows
        ]
