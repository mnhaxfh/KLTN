"""Real database permission regressions for clinical lists, detail and media."""
import os
import io
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import app.models
from fastapi import HTTPException, UploadFile
from starlette.datastructures import Headers
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy.pool import NullPool

from app.core.medical_record_access import can_read_record
from app.api.medical_record import upload_pdf_for_record
from app.db.database import Base
from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor import Doctor, ApprovalStatus
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.medical_record import MedicalRecord
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.doctor_service import DoctorService
from app.services.medical_record_service import MedicalRecordService
from app.services.medical_record_pdf import build_report_source


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class MedicalRecordAccessTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = "record_access_test_" + uuid4().hex
        self.engine = create_async_engine(os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema}})
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        self.patient = SimpleNamespace(id=uuid4(), role=UserRole.patient)
        self.doctor = SimpleNamespace(id=uuid4(), role=UserRole.doctor)
        self.other = SimpleNamespace(id=uuid4(), role=UserRole.doctor)
        self.appointment_id = uuid4()
        async with self.factory() as db:
            for user in (self.patient, self.doctor, self.other):
                db.add(User(id=user.id, email=f"{user.id}@example.invalid", hashed_password="test", role=user.role))
            await db.flush()
            db.add(Patient(patient_id=self.patient.id, full_name="Patient"))
            for doctor in (self.doctor, self.other):
                db.add(Doctor(doctor_id=doctor.id, full_name="Doctor", approval_status=ApprovalStatus.approved))
            await db.flush()
            db.add(Appointment(id=self.appointment_id, patient_id=self.patient.id, doctor_id=self.doctor.id,
                               scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed))
            await db.flush()
            self.records = {
                "consultation": MedicalRecord(doctor_diagnosis="Synthetic saved conclusion", id=uuid4(), patient_id=self.patient.id, doctor_id=self.doctor.id, appointment_id=self.appointment_id),
                "dentai": MedicalRecord(id=uuid4(), patient_id=self.patient.id, source="dentai", dental_case_id=1),
                "other_doctor": MedicalRecord(id=uuid4(), patient_id=self.patient.id, doctor_id=self.other.id),
                "legacy_ai": MedicalRecord(id=uuid4(), patient_id=self.patient.id),
                "deleted": MedicalRecord(id=uuid4(), patient_id=self.patient.id, source="dentai", deleted_at=datetime.now(timezone.utc)),
            }
            db.add_all(self.records.values())
            await db.commit()

    async def asyncTearDown(self):
        async with self.engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        await self.engine.dispose()

    async def test_unrelated_doctor_cannot_enumerate_or_read_patient_records(self):
        async with self.factory() as db:
            service = MedicalRecordService(MedicalRecordRepository(db))
            with self.assertRaises(HTTPException) as error:
                await service.list_by_patient_for_doctor(self.patient.id, self.other)
            self.assertEqual(error.exception.status_code, 403)
            for name in ("consultation", "dentai"):
                with self.assertRaises(HTTPException):
                    await service.get_detail(self.records[name].id, self.other)
                self.assertFalse(await can_read_record(self.records[name], self.other, db))

    async def test_related_doctor_before_call_only_sees_assigned_or_owned_records(self):
        async with self.factory() as db:
            service = MedicalRecordService(MedicalRecordRepository(db))
            records = await service.list_by_patient_for_doctor(self.patient.id, self.doctor)
            self.assertEqual({r.id for r in records}, {self.records["consultation"].id})
            for record in records:
                self.assertEqual((await service.get_detail(record.id, self.doctor)).id, record.id)
                self.assertTrue(await can_read_record(record, self.doctor, db))
            for name in ("dentai", "other_doctor", "legacy_ai"):
                with self.assertRaises(HTTPException):
                    await service.get_detail(self.records[name].id, self.doctor)
            patients = SimpleNamespace(get_by_id=AsyncMock(return_value=self.patient))
            doctor_service = DoctorService(AppointmentRepository(db), patients, MedicalRecordRepository(db))
            _, detail_records, _, _ = await doctor_service.get_patient_detail(self.doctor.id, self.patient.id)
            self.assertEqual({r.id for r in detail_records}, {r.id for r in records})

    async def test_pending_cancelled_rescheduled_no_longer_authorize_clinical_access(self):
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appointment_id)
            service = MedicalRecordService(MedicalRecordRepository(db))
            for status in (AppointmentStatus.pending, AppointmentStatus.cancelled, AppointmentStatus.rescheduled):
                appointment.status = status
                await db.commit()
                with self.subTest(status=status):
                    with self.assertRaises(HTTPException):
                        await service.list_by_patient_for_doctor(self.patient.id, self.doctor)
                    for name in ("consultation", "dentai"):
                        self.assertFalse(await can_read_record(self.records[name], self.doctor, db))

    async def test_completed_consultation_readable_but_unassigned_history_not_shared_forever(self):
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appointment_id)
            appointment.status = AppointmentStatus.completed
            await db.commit()
            records = await MedicalRecordService(MedicalRecordRepository(db)).list_by_patient_for_doctor(self.patient.id, self.doctor)
            self.assertEqual([r.id for r in records], [self.records["consultation"].id])
            self.assertTrue(await can_read_record(self.records["consultation"], self.doctor, db))
            self.assertFalse(await can_read_record(self.records["dentai"], self.doctor, db))

    async def test_reassignment_revokes_old_doctor_despite_stale_record_owner(self):
        async with self.factory() as db:
            appointment = await db.get(Appointment, self.appointment_id)
            appointment.doctor_id = self.other.id
            await db.commit()
            service = MedicalRecordService(MedicalRecordRepository(db))
            with self.assertRaises(HTTPException):
                await service.get_detail(self.records["consultation"].id, self.doctor)
            with self.assertRaises(HTTPException):
                await service.update(self.records["consultation"].id, self.doctor, {"doctor_diagnosis": "Unauthorized change"})
            self.assertFalse(await can_read_record(self.records["consultation"], self.doctor, db))
            self.assertTrue(await can_read_record(self.records["consultation"], self.other, db))

    async def test_patient_keeps_own_history_and_other_patient_is_denied(self):
        async with self.factory() as db:
            service = MedicalRecordService(MedicalRecordRepository(db))
            for name in ("consultation", "dentai", "other_doctor", "legacy_ai"):
                self.assertEqual((await service.get_detail(self.records[name].id, self.patient)).id, self.records[name].id)
                self.assertTrue(await can_read_record(self.records[name], self.patient, db))
                with self.assertRaises(HTTPException):
                    await service.get_detail(self.records[name].id, SimpleNamespace(id=uuid4(), role=UserRole.patient))
            with self.assertRaises(HTTPException):
                await service.list_by_patient_for_doctor(self.patient.id, self.patient)

    async def _upload_after_concurrent_change(self, change):
        record_id = self.records['consultation'].id
        old_pdf = 's3://medical-pdfs/original.pdf'
        async with self.factory() as setup:
            record = await setup.get(MedicalRecord, record_id)
            record.pdf_url = old_pdf
            await setup.commit()

        async def storage_boundary(data):
            # A separate transaction changes permissions after the HTTP guard
            # passed, while MinIO is handling the upload.
            async with self.factory() as other_db:
                appointment = await other_db.get(Appointment, self.appointment_id)
                record = await other_db.get(MedicalRecord, record_id)
                if change == 'cancel':
                    appointment.status = AppointmentStatus.cancelled
                elif change == 'reassign':
                    appointment.doctor_id = self.other.id
                elif change == 'owner':
                    record.doctor_id = self.other.id
                elif change == 'delete':
                    record.deleted_at = datetime.now(timezone.utc)
                await other_db.commit()
            return 's3://medical-pdfs/rejected.pdf'

        async with self.factory() as db:
            file = UploadFile(io.BytesIO(b'%PDF-1.4\n%%EOF'), filename='report.pdf',
                              headers=Headers({'content-type': 'application/pdf'}))
            with patch('app.api.medical_record.upload_pdf', side_effect=storage_boundary), patch(
                'app.api.medical_record.delete_pdf', AsyncMock()) as delete:
                with self.assertRaises(HTTPException) as error:
                    await upload_pdf_for_record(record_id, file, self.doctor, db,
                        source_version=(await build_report_source(await MedicalRecordRepository(db).get_by_id(record_id), db))["version"])
                self.assertIn(error.exception.status_code, (403, 404))
                delete.assert_awaited_once_with('s3://medical-pdfs/rejected.pdf')
            await file.close()
        async with self.factory() as verify:
            self.assertEqual((await verify.get(MedicalRecord, record_id)).pdf_url, old_pdf)

    async def test_pdf_upload_rechecks_cancelled_appointment_after_storage(self):
        await self._upload_after_concurrent_change('cancel')

    async def test_pdf_upload_rechecks_reassigned_appointment_after_storage(self):
        await self._upload_after_concurrent_change('reassign')

    async def test_pdf_upload_rechecks_record_owner_after_storage(self):
        await self._upload_after_concurrent_change('owner')

    async def test_pdf_upload_rechecks_deleted_record_after_storage(self):
        await self._upload_after_concurrent_change('delete')

    async def test_pdf_upload_still_allows_current_doctor(self):
        record_id = self.records['consultation'].id
        async with self.factory() as db:
            file = UploadFile(io.BytesIO(b'%PDF-1.4\n%%EOF'), filename='report.pdf',
                              headers=Headers({'content-type': 'application/pdf'}))
            with patch('app.api.medical_record.upload_pdf', AsyncMock(return_value='s3://medical-pdfs/allowed.pdf')), patch(
                'app.api.medical_record.delete_pdf', AsyncMock()) as delete:
                record = await upload_pdf_for_record(record_id, file, self.doctor, db,
                        source_version=(await build_report_source(await MedicalRecordRepository(db).get_by_id(record_id), db))["version"])
                self.assertEqual(record.pdf_url, 's3://medical-pdfs/allowed.pdf')
                delete.assert_not_awaited()
            await file.close()
