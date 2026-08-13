from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.patient import Patient

class PatientRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    def new(self, **kwargs) -> Patient:
        patient = Patient(**kwargs)
        self.db.add(patient)
        return patient

    async def get_by_id(self, patient_id) -> Patient | None:
        result = await self.db.execute(select(Patient).where(Patient.patient_id == patient_id))
        return result.scalar_one_or_none()

    async def update(self, patient: Patient, data: dict) -> Patient:
        for key, value in data.items():
            if value is not None:
                setattr(patient, key, value)
        await self.db.commit()
        await self.db.refresh(patient)
        return patient