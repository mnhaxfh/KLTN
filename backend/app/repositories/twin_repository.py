from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.doctor_digital_twin import DoctorDigitalTwin
from app.models.doctor import Doctor, ApprovalStatus


class TwinRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_by_id(self, twin_id) -> DoctorDigitalTwin | None:
        result = await self.db.execute(
            select(DoctorDigitalTwin).where(DoctorDigitalTwin.id == twin_id)
        )
        return result.scalar_one_or_none()

    async def get_by_doctor_id(self, doctor_id) -> DoctorDigitalTwin | None:
        result = await self.db.execute(
            select(DoctorDigitalTwin).where(DoctorDigitalTwin.doctor_id == doctor_id)
        )
        return result.scalar_one_or_none()

    async def create(self, doctor_id, **kwargs) -> DoctorDigitalTwin:
        twin = DoctorDigitalTwin(doctor_id=doctor_id, **kwargs)
        self.db.add(twin)
        await self.db.commit()
        await self.db.refresh(twin)
        return twin

    async def update(self, twin: DoctorDigitalTwin, data: dict) -> DoctorDigitalTwin:
        # KHÔNG skip None/False — exclude_unset đã xử lý ở service rồi
        for key, value in data.items():
            setattr(twin, key, value)
        await self.db.commit()
        await self.db.refresh(twin)
        return twin

    async def list_active_with_doctor(
        self, specialty: str | None = None
    ) -> list[tuple[DoctorDigitalTwin, Doctor]]:
        """Trả (twin, doctor) để service lấy full_name/specialty/rating cho TwinPublicOut."""
        query = (
            select(DoctorDigitalTwin, Doctor)
            .join(Doctor, Doctor.doctor_id == DoctorDigitalTwin.doctor_id)
            .where(
                DoctorDigitalTwin.is_active == True,
                Doctor.approval_status == ApprovalStatus.approved,
            )
        )
        if specialty:
            query = query.where(Doctor.specialty == specialty)
        result = await self.db.execute(query)
        return result.all()
