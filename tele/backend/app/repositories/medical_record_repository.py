from datetime import datetime

from sqlalchemy import select, or_, null
from app.models.medical_record import MedicalRecord
from app.models.doctor import Doctor
from app.core.medical_record_access import doctor_record_condition, history_record_call_id

class MedicalRecordRepository:
    def __init__(self, db):
        self.db = db

    async def create(self, commit=True, **kwargs) -> MedicalRecord:
        record = MedicalRecord(**kwargs)
        self.db.add(record)
        if commit:
            await self.db.commit()
        else:
            await self.db.flush()
        await self.db.refresh(record)
        return record

    async def upsert_dentai_case(
        self,
        *,
        patient_id,
        dental_case_id: int,
        summary: str | None,
        metadata: dict,
        created_at: datetime | None = None,
    ) -> MedicalRecord:
        record = await self.get_by_source_and_dental_case_id("dentai", dental_case_id)
        if record is None:
            record = MedicalRecord(
                patient_id=patient_id,
                source="dentai",
                dental_case_id=dental_case_id,
                ai_diagnosis_text=summary,
                ai_result_metadata=metadata,
                created_at=created_at,
            )
            self.db.add(record)
        else:
            from app.services.dentai_webhook import lock_appointment
            from app.services.medical_record_pdf import record_content, invalidate_changed_report
            if record.appointment_id:
                await lock_appointment(self.db, record.appointment_id)
            await self.db.refresh(record, with_for_update=True)
            previous = record_content(record)
            record.patient_id = patient_id
            record.ai_diagnosis_text = summary
            record.ai_result_metadata = metadata
            if created_at and not record.created_at:
                record.created_at = created_at
            invalidate_changed_report(record, previous)

        await self.db.commit()
        await self.db.refresh(record)
        return record

    async def get_by_appointment_id(self, appointment_id) -> MedicalRecord | None:
        result = await self.db.execute(select(MedicalRecord).where(
            MedicalRecord.appointment_id == appointment_id, MedicalRecord.deleted_at.is_(None),
        ))
        return result.scalar_one_or_none()

    async def update(self, record: MedicalRecord, data: dict, commit=True) -> MedicalRecord:
        from app.services.medical_record_pdf import record_content, invalidate_changed_report
        previous = record_content(record)
        for k, v in data.items():
            if v is not None:
                setattr(record, k, v)
        invalidate_changed_report(record, previous)
        if commit:
            await self.db.commit()
        else:
            await self.db.flush()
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
            .order_by(MedicalRecord.created_at.desc(), MedicalRecord.id.desc())
        )
        return result.scalars().all()

    async def list_readable_by_doctor(self, doctor_id, patient_id=None, call_appointment_id=None):
        standard = doctor_record_condition(doctor_id)
        call_id = history_record_call_id(doctor_id, call_appointment_id) if call_appointment_id else null()
        query = select(MedicalRecord, standard, call_id, Doctor.full_name).outerjoin(Doctor, Doctor.doctor_id == MedicalRecord.doctor_id).where(
            MedicalRecord.deleted_at.is_(None), or_(standard, call_id.is_not(None)),
        )
        if patient_id is not None:
            query = query.where(MedicalRecord.patient_id == patient_id)
        result = await self.db.execute(query.order_by(MedicalRecord.created_at.desc()))
        records = []
        for record, standard_access, history_call_id, doctor_name in result.all():
            record.access_scope = "standard" if standard_access else "call_history"
            record.access_call_id = None if standard_access else history_call_id
            record.doctor_name = doctor_name
            records.append(record)
        return records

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

    async def get_by_source_and_dental_case_id(self, source: str, dental_case_id: int) -> MedicalRecord | None:
        result = await self.db.execute(
            select(MedicalRecord).where(
                MedicalRecord.source == source,
                MedicalRecord.dental_case_id == dental_case_id,
                MedicalRecord.deleted_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def get_by_dental_case_id(self, dental_case_id: int, patient_id) -> MedicalRecord | None:
        result = await self.db.execute(
            select(MedicalRecord)
            .where(
                MedicalRecord.dental_case_id == dental_case_id,
                MedicalRecord.patient_id == patient_id,
                MedicalRecord.deleted_at.is_(None),
            )
            .order_by(MedicalRecord.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def update_pdf_url(self, record: MedicalRecord, pdf_url: str, source_version: str | None = None) -> MedicalRecord:
        from app.services.dentai_webhook import lock_appointment, sync_record_edit
        if record.appointment_id:
            await lock_appointment(self.db, record.appointment_id)
        await self.db.refresh(record)
        record.pdf_url = pdf_url
        record.pdf_source_version = source_version
        await sync_record_edit(self.db, record, snapshot=True)
        await self.db.commit()
        await self.db.refresh(record)
        return record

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
