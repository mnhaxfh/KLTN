"""PDF-01: a changed conclusion must invalidate the previously exported report."""
import asyncio
import io
import os
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock, patch
from fastapi import HTTPException, UploadFile
from starlette.datastructures import Headers
from app.api.medical_record import upload_pdf_for_record
from app.api.media import download_medical_record_pdf
from app.models.medical_record import MedicalRecord
from app.schemas.medical_record import MedicalRecordDetailOut
from app.services.medical_record_pdf import build_report_source, annotate_report

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.models
from app.db.database import Base
from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor import ApprovalStatus, Doctor
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.models.webhook_outbox import WebhookOutbox
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.doctor_service import DoctorService
from app.services.medical_record_service import MedicalRecordService

OLD = "E2E KET LUAN HIEN TAI - DU LIEU GIA."
FINAL = "KET LUAN KIEM THU - DU LIEU GIA."
PDF = "s3://medical-pdfs/synthetic-old-report.pdf"


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class PdfContentSyncTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = "pdf01_test_" + uuid4().hex
        self.engine = create_async_engine(os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema}})
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as db:
            await db.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await db.run_sync(lambda connection: DoctorTimeSlot.__table__.c.status.type.create(connection, checkfirst=True))
            await db.run_sync(Base.metadata.create_all)
        self.patient_id, self.doctor_id, self.appointment_id = uuid4(), uuid4(), uuid4()
        self.doctor = SimpleNamespace(id=self.doctor_id, role=UserRole.doctor)
        async with self.factory() as db:
            db.add_all([User(id=self.patient_id, email=f"{self.patient_id}@test.invalid", hashed_password="synthetic", role=UserRole.patient),
                User(id=self.doctor_id, email=f"{self.doctor_id}@test.invalid", hashed_password="synthetic", role=UserRole.doctor)])
            await db.flush()
            db.add_all([Patient(patient_id=self.patient_id, full_name="Benh nhan kiem thu"),
                Doctor(doctor_id=self.doctor_id, full_name="Bac si kiem thu", approval_status=ApprovalStatus.approved)])
            await db.flush()
            db.add(Appointment(id=self.appointment_id, patient_id=self.patient_id, doctor_id=self.doctor_id,
                scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed))
            await db.commit()
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db))
            record = await service.diagnose(self.doctor_id, self.appointment_id, OLD, "Loi dan da luu")
            self.record_id = record.id
            await MedicalRecordRepository(db).update_pdf_url(record, PDF)

    async def asyncTearDown(self):
        async with self.engine.begin() as db:
            await db.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        await self.engine.dispose()

    async def test_diagnose_edit_invalidates_previously_exported_pdf(self):
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db))
            record = await service.diagnose(self.doctor_id, self.appointment_id, FINAL, None)
            self.assertEqual(record.doctor_diagnosis, FINAL)
            self.assertEqual(record.prescription, "Loi dan da luu")
            self.assertIsNone(record.pdf_url, "The old PDF must not remain the current report after completion")

    async def test_record_edit_invalidates_previously_exported_pdf(self):
        async with self.factory() as db:
            record = await MedicalRecordService(MedicalRecordRepository(db)).update(
                self.record_id, self.doctor, {"doctor_diagnosis": FINAL})
            self.assertEqual(record.doctor_diagnosis, FINAL)
            self.assertIsNone(record.pdf_url, "The old PDF must not remain the current report after a record edit")

    async def test_noop_diagnose_preserves_exported_pdf(self):
        async with self.factory() as db:
            service = DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db))
            record = await service.diagnose(self.doctor_id, self.appointment_id, OLD, None)
            self.assertEqual(record.pdf_url, PDF)
            self.assertEqual(record.doctor_diagnosis, OLD)

    async def test_prescription_is_in_snapshot_and_edit_invalidates_pdf(self):
        async with self.factory() as db:
            record = await db.get(MedicalRecord, self.record_id)
            source = await build_report_source(record, db)
            self.assertEqual(source["snapshot"]["prescription"], "Loi dan da luu")
            await MedicalRecordRepository(db).update_pdf_url(record, PDF, source["version"])
            changed = await MedicalRecordService(MedicalRecordRepository(db)).update(
                self.record_id, self.doctor, {"prescription": "Lời dặn mới - dữ liệu kiểm thử"})
            self.assertIsNone(changed.pdf_url)
            self.assertNotEqual(changed.report_source["version"], source["version"])
            self.assertEqual(changed.report_source["snapshot"]["prescription"], "Lời dặn mới - dữ liệu kiểm thử")

    async def test_unchanged_prescription_keeps_verified_pdf(self):
        async with self.factory() as db:
            record = await db.get(MedicalRecord, self.record_id)
            source = await build_report_source(record, db)
            await MedicalRecordRepository(db).update_pdf_url(record, PDF, source["version"])
            saved = await MedicalRecordService(MedicalRecordRepository(db)).update(
                self.record_id, self.doctor, {"prescription": "Loi dan da luu"})
            self.assertEqual(saved.pdf_status, "ready")
            self.assertEqual(saved.pdf_source_version, source["version"])

    async def test_reused_ai_report_contains_only_the_current_appointment_selected_image(self):
        context = {"case_ref": "selected-case", "image_ref": "selected-image"}
        async with self.factory() as db:
            original = await db.get(MedicalRecord, self.record_id)
            original.source, original.dental_case_id = "dentai", 101
            original.ai_diagnosis_text = "Aggregate from multiple images"
            original.ai_result_metadata = {"images": [
                {"case_ref": "other-case", "image_ref": "other-image", "caption": "Other image"},
                {**context, "caption": "AI SELECTED IMAGE - SYNTHETIC", "detections": [{"tooth_fdi": "11", "mgi_level": 2}]},
            ]}
            await db.commit()
            # A legacy booking created before the new no-reuse rule.
            current = Appointment(id=uuid4(), patient_id=self.patient_id, doctor_id=self.doctor_id,
                scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed, sync_context=context)
            db.add(current)
            await db.commit()
            new = await DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db)).diagnose(
                self.doctor_id, current.id, FINAL, None)
            self.assertIsNone(new.ai_result_metadata)
            source = await build_report_source(new, db)
            ai = source["snapshot"]["aiRecord"]
            self.assertIsNotNone(ai, "The official report must retain the appointment's selected AI")
            self.assertEqual(ai["clinicalCaption"], "AI SELECTED IMAGE - SYNTHETIC")
            self.assertEqual([i["image_ref"] for i in ai["meta"]["images"]], ["selected-image"])
            await db.refresh(original)
            self.assertEqual((original.appointment_id, original.doctor_diagnosis, original.pdf_url),
                             (self.appointment_id, OLD, PDF))
            self.assertFalse(db.dirty)

    async def source(self, db):
        record = await MedicalRecordRepository(db).get_by_id(self.record_id)
        return (await build_report_source(record, db))["version"]

    async def current_pdf(self):
        async with self.factory() as db:
            record = await MedicalRecordRepository(db).get_by_id(self.record_id)
            version = await self.source(db)
            await MedicalRecordRepository(db).update_pdf_url(record, PDF, version)
            return version

    async def late_upload(self, via_diagnose):
        async def storage_boundary(_body):
            async with self.factory() as other:
                if via_diagnose:
                    await DoctorService(AppointmentRepository(other), None, MedicalRecordRepository(other)).diagnose(
                        self.doctor_id, self.appointment_id, FINAL, None)
                else:
                    await MedicalRecordService(MedicalRecordRepository(other)).update(
                        self.record_id, self.doctor, {"doctor_diagnosis": FINAL})
            return "s3://medical-pdfs/late-synthetic.pdf"
        async with self.factory() as db:
            version = await self.source(db)
            file = UploadFile(io.BytesIO(b"%PDF-1.4\n%%EOF"), filename="synthetic.pdf",
                headers=Headers({"content-type": "application/pdf"}))
            with patch("app.api.medical_record.upload_pdf", side_effect=storage_boundary), patch(
                "app.api.medical_record.delete_pdf", AsyncMock()) as delete:
                with self.assertRaises(HTTPException) as error:
                    await upload_pdf_for_record(self.record_id, file, self.doctor, db, source_version=version)
                self.assertEqual(error.exception.status_code, 409)
                delete.assert_awaited_once_with("s3://medical-pdfs/late-synthetic.pdf")
            await file.close()
        async with self.factory() as db:
            record = await db.get(MedicalRecord, self.record_id)
            self.assertEqual(record.doctor_diagnosis, FINAL)
            self.assertIsNone(record.pdf_url)

    async def test_late_upload_cannot_restore_pdf_after_diagnose(self):
        await self.late_upload(True)

    async def test_late_upload_cannot_restore_pdf_after_record_edit(self):
        await self.late_upload(False)

    async def test_aba_edit_rejects_an_old_source_even_when_text_matches_again(self):
        async with self.factory() as db:
            original = await self.source(db)
            service = MedicalRecordService(MedicalRecordRepository(db))
            await service.update(self.record_id, self.doctor, {"doctor_diagnosis": FINAL})
            await service.update(self.record_id, self.doctor, {"doctor_diagnosis": OLD})
            self.assertNotEqual(await self.source(db), original)
            with self.assertRaises(HTTPException) as error:
                await service.attach_pdf(self.record_id, self.doctor, PDF, original)
            self.assertEqual(error.exception.status_code, 409)

    async def test_noop_record_save_retains_verified_pdf_and_source_version(self):
        version = await self.current_pdf()
        async with self.factory() as db:
            record = await MedicalRecordService(MedicalRecordRepository(db)).update(
                self.record_id, self.doctor, {"doctor_diagnosis": OLD})
            self.assertEqual((record.pdf_url, record.pdf_source_version, record.pdf_status), (PDF, version, "ready"))
            self.assertEqual((await build_report_source(record, db))["version"], version)

    async def test_legacy_read_is_unverified_and_does_not_rewrite_stored_record(self):
        async with self.factory() as db:
            record = await MedicalRecordService(MedicalRecordRepository(db)).get_detail(self.record_id, self.doctor)
            response = MedicalRecordDetailOut.model_validate(record)
            self.assertEqual(response.pdf_status, "legacy_unverified")
            self.assertIsNone(response.pdf_url)
            self.assertEqual(record.pdf_url, PDF)
            self.assertFalse(db.dirty)

    async def test_verified_v1_remains_readable_without_becoming_the_v2_source(self):
        async with self.factory() as db:
            record = await db.get(MedicalRecord, self.record_id)
            record.pdf_source_version = "0:previous-version"
            source = await build_report_source(record, db)
            record.pdf_source_version = source["legacy_version"]
            await db.commit()
            detail = MedicalRecordDetailOut.model_validate(
                await MedicalRecordService(MedicalRecordRepository(db)).get_detail(self.record_id, self.doctor))
            self.assertEqual(detail.pdf_status, "legacy_ready")
            self.assertEqual(detail.pdf_url, PDF)
            self.assertNotEqual(detail.pdf_source_version, detail.report_source.version)
            with patch("app.api.media.download_pdf", return_value=(b"%PDF-1.4", "application/pdf")) as download:
                result = await download_medical_record_pdf(self.record_id, self.doctor, db, detail.pdf_source_version)
                self.assertEqual(result.body, b"%PDF-1.4")
                with self.assertRaises(HTTPException) as error:
                    await download_medical_record_pdf(self.record_id, self.doctor, db, detail.report_source.version)
                self.assertEqual(error.exception.status_code, 409)
                download.assert_called_once_with(PDF)

    async def test_v1_name_compatibility_keeps_exact_fingerprint_and_current_report_name(self):
        async with self.factory() as db:
            record = await db.get(MedicalRecord, self.record_id)
            patient = await db.get(Patient, self.patient_id)
            patient.full_name = "Văn An Nguyễn"
            record.pdf_source_version = "0:previous-version"
            record.pdf_source_version = (await build_report_source(record, db))["legacy_version"]
            saved = record.pdf_source_version
            patient.full_name = "Nguyễn Văn An"
            patient.dentai_legacy_report_name = "Văn An Nguyễn"
            await db.commit()
            detail = await annotate_report(record, db)
            self.assertEqual(detail.pdf_status, "legacy_ready")
            self.assertEqual(detail.report_source["snapshot"]["patientInfo"]["fullName"], "Nguyễn Văn An")
            self.assertNotEqual(detail.report_source["version"], saved)
            self.assertEqual(detail.pdf_source_version, saved)
            patient.address = "Địa chỉ mới"
            await db.commit()
            self.assertEqual((await annotate_report(record, db)).pdf_status, "needs_regeneration")

    async def test_verified_missing_pdf_can_be_replaced_with_the_same_source(self):
        version = await self.current_pdf()
        replacement = "s3://medical-pdfs/recovered.pdf"
        async with self.factory() as db, self.factory() as writer:
            with patch("app.services.medical_record_service.pdf_exists", AsyncMock(return_value=False)), patch(
                "app.api.medical_record.upload_pdf", AsyncMock(return_value=replacement)
            ):
                service = MedicalRecordService(MedicalRecordRepository(db))
                record = await service.get_detail(self.record_id, self.doctor, verify_pdf=True)
                self.assertEqual(record.pdf_status, "missing")
                self.assertIsNone(MedicalRecordDetailOut.model_validate(record).pdf_url)
                self.assertEqual(record.pdf_url, PDF)
                result = await upload_pdf_for_record(self.record_id, self.pdf_file(), self.doctor, writer, version)
                self.assertEqual((result.pdf_url, result.pdf_source_version), (replacement, version))

    @staticmethod
    def pdf_file():
        return UploadFile(io.BytesIO(b"%PDF-1.4\n%%EOF"), filename="synthetic.pdf",
            headers=Headers({"content-type": "application/pdf"}))

    async def test_two_uploads_same_version_keep_one_attachment_and_one_snapshot(self):
        async with self.factory() as db:
            version = await self.source(db)
            query = select(WebhookOutbox.event_id).where(
                WebhookOutbox.appointment_id == self.appointment_id,
                WebhookOutbox.event_type == "consultation.snapshot",
            )
            before = set((await db.scalars(query)).all())

        staged = []
        both_staged = asyncio.Event()

        async def upload(_data):
            ref = f"s3://medical-pdfs/{uuid4()}.pdf"
            staged.append(ref)
            if len(staged) == 2:
                both_staged.set()
            await asyncio.wait_for(both_staged.wait(), 5)
            return ref

        async def post():
            async with self.factory() as db:
                result = await upload_pdf_for_record(self.record_id, self.pdf_file(), self.doctor, db, version)
                return result.pdf_url

        with patch("app.api.medical_record.upload_pdf", side_effect=upload), patch(
            "app.services.medical_record_service.pdf_exists", AsyncMock(return_value=True)), patch(
            "app.api.medical_record.delete_pdf", AsyncMock()) as delete:
            first, second = await asyncio.gather(post(), post())
        self.assertEqual(first, second)
        delete.assert_awaited_once_with(next(ref for ref in staged if ref != first))
        async with self.factory() as db:
            after = set((await db.scalars(query)).all())
            self.assertEqual(len(after - before), 1)

    async def test_nonclinical_timestamp_updates_do_not_invalidate_source(self):
        version = await self.current_pdf()
        async with self.factory() as db:
            record = await db.get(MedicalRecord, self.record_id)
            record.consultation_updated_at = datetime.now(timezone.utc)
            await db.commit()
            await db.refresh(record)
            self.assertEqual((await build_report_source(record, db))["version"], version)

    async def test_read_guard_detects_source_changes_outside_the_edit_helper(self):
        await self.current_pdf()
        async with self.factory() as db:
            record = await db.get(MedicalRecord, self.record_id)
            record.ai_diagnosis_text = "Nhan dinh AI kiem thu da doi"
            await db.commit()
        async with self.factory() as db:
            record = await MedicalRecordService(MedicalRecordRepository(db)).get_detail(self.record_id, self.doctor)
            self.assertEqual(record.pdf_status, "needs_regeneration")
            self.assertIsNone(MedicalRecordDetailOut.model_validate(record).pdf_url)
            with patch("app.api.media.download_pdf") as storage:
                with self.assertRaises(HTTPException) as error:
                    await download_medical_record_pdf(self.record_id, self.doctor, db)
                self.assertEqual(error.exception.status_code, 409)
                storage.assert_not_called()

    async def test_download_rechecks_source_after_storage_io(self):
        await self.current_pdf()
        loop = asyncio.get_running_loop()
        async def edit_conclusion():
            async with self.factory() as other:
                await MedicalRecordService(MedicalRecordRepository(other)).update(
                    self.record_id, self.doctor, {"doctor_diagnosis": FINAL})
        def storage_boundary(_reference):
            asyncio.run_coroutine_threadsafe(edit_conclusion(), loop).result(timeout=20)
            return b"%PDF-1.4 synthetic old body", "application/pdf"
        async with self.factory() as db:
            with patch("app.api.media.download_pdf", side_effect=storage_boundary):
                with self.assertRaises(HTTPException) as error:
                    await download_medical_record_pdf(self.record_id, self.doctor, db)
                self.assertEqual(error.exception.status_code, 409)

    async def test_upload_failure_keeps_the_already_verified_attachment(self):
        version = await self.current_pdf()
        async with self.factory() as db:
            file = UploadFile(io.BytesIO(b"%PDF-1.4\n%%EOF"), filename="synthetic.pdf",
                headers=Headers({"content-type": "application/pdf"}))
            with patch("app.api.medical_record.upload_pdf", AsyncMock(side_effect=RuntimeError("synthetic storage failure"))):
                with self.assertRaises(RuntimeError):
                    await upload_pdf_for_record(self.record_id, file, self.doctor, db, source_version=version)
            await file.close()
        async with self.factory() as db:
            record = await db.get(MedicalRecord, self.record_id)
            self.assertEqual((record.pdf_url, record.pdf_source_version), (PDF, version))

    async def test_failed_clinical_commit_preserves_the_verified_pdf_and_conclusion(self):
        version = await self.current_pdf()
        async with self.factory() as db:
            with patch("app.services.dentai_webhook.DentAIWebhookService.emit_consultation_completed",
                       AsyncMock(side_effect=RuntimeError("synthetic transaction failure"))):
                with self.assertRaises(RuntimeError):
                    await MedicalRecordService(MedicalRecordRepository(db)).update(
                        self.record_id, self.doctor, {"doctor_diagnosis": FINAL})
            await db.rollback()
        async with self.factory() as db:
            record = await db.get(MedicalRecord, self.record_id)
            self.assertEqual((record.doctor_diagnosis, record.pdf_url, record.pdf_source_version), (OLD, PDF, version))
