from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.doctor import Doctor
from app.models.user import User
from app.core.access_policy import doctor_eligibility_conditions

class DoctorRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    def new(self, **kwargs) -> Doctor:
        doctor = Doctor(**kwargs)
        self.db.add(doctor)
        return doctor

    async def get_by_id(self, doctor_id) -> Doctor | None:
        result = await self.db.execute(select(Doctor).where(Doctor.doctor_id == doctor_id))
        return result.scalar_one_or_none()

    async def update(self, doctor: Doctor, data: dict) -> Doctor:
        for key, value in data.items():
            if value is not None:
                setattr(doctor, key, value)
        await self.db.commit()
        await self.db.refresh(doctor)
        return doctor

    async def list_all(self, approval_status: str | None = None) -> list[Doctor]:
        stmt = select(Doctor)
        if approval_status:
            stmt = stmt.where(Doctor.approval_status == approval_status)
        result = await self.db.execute(stmt.order_by(Doctor.created_at.desc()))
        return result.scalars().all()

    async def list_for_scheduling(self, approval_status: str | None = None) -> list[Doctor]:
        stmt = select(Doctor).join(User, User.id == Doctor.doctor_id).where(
            *doctor_eligibility_conditions(),
        )
        if approval_status:
            stmt = stmt.where(Doctor.approval_status == approval_status)
        result = await self.db.execute(stmt.order_by(Doctor.created_at.desc()))
        return result.scalars().all()
