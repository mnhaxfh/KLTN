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

    async def get_by_id(self, patient_id, *, for_update: bool = False) -> Patient | None:
        query = select(Patient).where(Patient.patient_id == patient_id)
        if for_update:
            query = query.with_for_update().execution_options(populate_existing=True)
        result = await self.db.execute(query)
        return result.scalar_one_or_none()

    async def update(self, patient: Patient, data: dict) -> Patient:
        if data.get("full_name") is not None and data["full_name"] != patient.full_name:
            patient.dentai_legacy_report_name = None
        for key, value in data.items():
            if value is not None:
                setattr(patient, key, value)
        await self.db.commit()
        await self.db.refresh(patient)
        return patient
