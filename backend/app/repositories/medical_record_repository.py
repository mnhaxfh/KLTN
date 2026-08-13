from sqlalchemy import select
from app.models.medical_record import MedicalRecord

class MedicalRecordRepository:
    def __init__(self, db):
        self.db = db

    async def create(self, **kwargs) -> MedicalRecord:
        record = MedicalRecord(**kwargs)
        self.db.add(record)
        await self.db.commit()
        await self.db.refresh(record)
        return record

    async def get_by_appointment_id(self, appointment_id) -> MedicalRecord | None:
        result = await self.db.execute(select(MedicalRecord).where(MedicalRecord.appointment_id == appointment_id))
        return result.scalar_one_or_none()

    async def update(self, record: MedicalRecord, data: dict) -> MedicalRecord:
        for k, v in data.items():
            if v is not None:
                setattr(record, k, v)
        await self.db.commit()
        await self.db.refresh(record)
        return record

    async def get_by_id(self, record_id) -> MedicalRecord | None:
        result = await self.db.execute(
            select(MedicalRecord).where(MedicalRecord.id == record_id, MedicalRecord.deleted_at.is_(None))
        )
        return result.scalar_one_or_none()

    async def list_by_patient(self, patient_id) -> list[MedicalRecord]:
        # Sửa lại so với Sprint 4/6: thêm điều kiện lọc deleted_at
        result = await self.db.execute(
            select(MedicalRecord)
            .where(MedicalRecord.patient_id == patient_id, MedicalRecord.deleted_at.is_(None))
            .order_by(MedicalRecord.created_at.desc())
        )
        return result.scalars().all()

    async def list_by_doctor(self, doctor_id) -> list[MedicalRecord]:
        result = await self.db.execute(
            select(MedicalRecord)
            .where(MedicalRecord.doctor_id == doctor_id, MedicalRecord.deleted_at.is_(None))
            .order_by(MedicalRecord.created_at.desc())
        )
        return result.scalars().all()

    async def get_latest_with_ai_result(self, patient_id) -> MedicalRecord | None:
        result = await self.db.execute(
            select(MedicalRecord)
            .where(
                MedicalRecord.patient_id == patient_id,
                MedicalRecord.ai_diagnosis_text.is_not(None),
                MedicalRecord.deleted_at.is_(None),
            )
            .order_by(MedicalRecord.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def get_latest_with_prescription(self, patient_id) -> MedicalRecord | None:
        result = await self.db.execute(
            select(MedicalRecord)
            .where(
                MedicalRecord.patient_id == patient_id,
                MedicalRecord.prescription.is_not(None),
                MedicalRecord.deleted_at.is_(None),
            )
            .order_by(MedicalRecord.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()