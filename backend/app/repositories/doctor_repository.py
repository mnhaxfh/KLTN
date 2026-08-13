from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.doctor import Doctor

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