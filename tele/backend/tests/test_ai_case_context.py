"""AI case eligibility and selected-image report regressions on isolated PostgreSQL."""
import os
import unittest
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock, patch
from fastapi import HTTPException
from app.api.media import download_report_ai_image, download_medical_record_pdf
from app.models.appointment import Appointment, AppointmentStatus
from app.models.medical_record import MedicalRecord
from app.models.user import User, UserRole
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.doctor_service import DoctorService
from app.services.medical_record_pdf import build_report_source
from app.services.medical_record_service import MedicalRecordService
from app.services.ai_case_context import annotate_booking_eligibility
from tests import test_pdf_content_sync as pdf_fixture
from tests import test_selected_doctor_booking as booking_fixture

PAIR = {"case_ref": "selected-case", "image_ref": "selected-image"}
OTHER = {"case_ref": "other-case", "image_ref": "other-image"}


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class SelectedAiReportTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = pdf_fixture.PdfContentSyncTests.asyncSetUp
    asyncTearDown = pdf_fixture.PdfContentSyncTests.asyncTearDown

    async def legacy(self, db):
        old = await db.get(MedicalRecord, self.record_id)
        old.source, old.dental_case_id = "dentai", 101
        old.ai_result_metadata = {"images": [
            {**OTHER, "caption": "OTHER IMAGE"}, {**PAIR, "caption": "AI SELECTED - SYNTHETIC"}]}
        patient = await db.get(User, self.patient_id)
        patient.external_user_id = "synthetic-pdf-patient"
        appointment = Appointment(id=uuid4(), patient_id=self.patient_id, doctor_id=self.doctor_id,
            scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed, sync_context=PAIR)
        db.add(appointment)
        await db.commit()
        current = await DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db)).diagnose(
            self.doctor_id, appointment.id, pdf_fixture.FINAL, None)
        return old, current, appointment

    async def test_selected_ai_is_versioned_and_old_pdf_is_refused_after_source_edit(self):
        async with self.factory() as db:
            old, current, _ = await self.legacy(db)
            first = await build_report_source(current, db)
            await MedicalRecordRepository(db).update_pdf_url(current, pdf_fixture.PDF, first["version"])
            metadata = deepcopy(old.ai_result_metadata)
            metadata["images"][1]["caption"] = "UPDATED SELECTED AI"
            old.ai_result_metadata = metadata
            await db.commit()
            second = await build_report_source(current, db)
            self.assertNotEqual(first["version"], second["version"])
            self.assertNotEqual(first["snapshot"]["aiRecord"]["annotatedUrl"], second["snapshot"]["aiRecord"]["annotatedUrl"])
            with patch("app.api.media.download_pdf") as storage, self.assertRaises(HTTPException) as error:
                await download_medical_record_pdf(current.id, self.doctor, db)
            self.assertEqual(error.exception.status_code, 409)
            storage.assert_not_called()

    async def test_unmapped_context_blocks_export_without_rewriting_old_record(self):
        async with self.factory() as db:
            old, current, appointment = await self.legacy(db)
            appointment.sync_context = {"case_ref": "unknown", "image_ref": "unknown"}
            await db.commit()
            source = await build_report_source(current, db)
            self.assertFalse(source["ready"])
            self.assertIsNone(source["snapshot"]["aiRecord"])
            self.assertTrue(source["error"])
            with self.assertRaises(HTTPException) as error:
                await MedicalRecordService(MedicalRecordRepository(db)).attach_pdf(
                    current.id, self.doctor, pdf_fixture.PDF, source["version"])
            self.assertEqual(error.exception.status_code, 409)
            await db.refresh(old)
            self.assertEqual(old.doctor_diagnosis, pdf_fixture.OLD)
            self.assertFalse(db.dirty)

    async def test_ambiguous_matching_sources_fail_closed(self):
        async with self.factory() as db:
            old, current, _ = await self.legacy(db)
            db.add(MedicalRecord(patient_id=self.patient_id, source="dentai", dental_case_id=102,
                ai_result_metadata=deepcopy(old.ai_result_metadata)))
            await db.commit()
            self.assertFalse((await build_report_source(current, db))["ready"])

    async def test_image_proxy_uses_only_selected_image_for_doctor_and_patient(self):
        async with self.factory() as db:
            old, current, _ = await self.legacy(db)
            source = await build_report_source(current, db)
            version = source["snapshot"]["aiRecord"]["annotatedUrl"].split("version=")[1]
            for actor in (self.doctor, SimpleNamespace(id=self.patient_id, role=UserRole.patient)):
                with patch("app.api.media.DentAIClient.download_patient_image", AsyncMock(return_value=(b"synthetic-image", "image/png"))) as download:
                    result = await download_report_ai_image(current.id, version, actor, db)
                self.assertEqual(result.body, b"synthetic-image")
                self.assertEqual(result.headers["cache-control"], "private, no-store")
                download.assert_awaited_once_with("synthetic-pdf-patient", "selected-image")
            with self.assertRaises(HTTPException) as error:
                await download_report_ai_image(current.id, version, SimpleNamespace(id=uuid4(), role=UserRole.patient), db)
            self.assertEqual(error.exception.status_code, 404)
            self.assertEqual(old.doctor_diagnosis, pdf_fixture.OLD)

    async def test_image_proxy_rechecks_binding_after_io(self):
        async with self.factory() as db:
            _, current, appointment = await self.legacy(db)
            source = await build_report_source(current, db)
            version = source["snapshot"]["aiRecord"]["annotatedUrl"].split("version=")[1]
            async def change_binding(*_args):
                async with self.factory() as other:
                    appt = await other.get(Appointment, appointment.id)
                    appt.sync_context = OTHER
                    await other.commit()
                return b"old-image", "image/png"
            with patch("app.api.media.DentAIClient.download_patient_image", side_effect=change_binding), self.assertRaises(HTTPException) as error:
                await download_report_ai_image(current.id, version, self.doctor, db)
            self.assertEqual(error.exception.status_code, 409)


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class AiBookingEligibilityTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = booking_fixture.SelectedDoctorBookingTests.asyncSetUp
    asyncTearDown = booking_fixture.SelectedDoctorBookingTests.asyncTearDown
    slot = booking_fixture.SelectedDoctorBookingTests.slot
    record = booking_fixture.SelectedDoctorBookingTests.record
    book = booking_fixture.SelectedDoctorBookingTests.book
    counts = booking_fixture.SelectedDoctorBookingTests.counts

    async def test_cancel_flow_releases_binding_and_allows_exactly_one_new_booking(self):
        from app.repositories.slot_repository import SlotRepository
        from app.services.appointment_service import AppointmentService
        from app.schemas.appointment import AppointmentStatusUpdate
        await self.slot()
        record_id = await self.record()
        first = await self.book(medical_record_id=record_id)
        async with self.factory() as db:
            patient = await db.get(User, self.patients[0])
            service = AppointmentService(AppointmentRepository(db), SlotRepository(db), db)
            await service.update_status(first.id, AppointmentStatusUpdate(status="cancelled", cancel_reason="Synthetic cancellation"), patient)
            record = await db.get(MedicalRecord, record_id, populate_existing=True)
            self.assertIsNone(record.appointment_id)
            await annotate_booking_eligibility([record], db)
            self.assertTrue(record.booking_eligible)
        second = await self.book(medical_record_id=record_id)
        self.assertNotEqual(first.id, second.id)
        async with self.factory() as db:
            record = await db.get(MedicalRecord, record_id)
            self.assertEqual(record.appointment_id, second.id)
            await annotate_booking_eligibility([record], db)
            self.assertFalse(record.booking_eligible)

    async def test_only_cancelled_appointments_release_a_case_in_list_and_create(self):
        await self.slot()
        old_id = uuid4()
        record_id = await self.record(appointment_id=None)
        async with self.factory() as db:
            old = Appointment(id=old_id, patient_id=self.patients[0], doctor_id=self.doctors[1],
                scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed,
                sync_context={"case_ref": "case1", "image_ref": "image1"})
            db.add(old)
            await db.commit()
            for status in (AppointmentStatus.pending, AppointmentStatus.confirmed, AppointmentStatus.rescheduled,
                           AppointmentStatus.completed, AppointmentStatus.no_show, AppointmentStatus.cancelled):
                old.status = status
                await db.commit()
                record = await db.get(MedicalRecord, record_id)
                await annotate_booking_eligibility([record], db)
                self.assertEqual(record.booking_eligible, status == AppointmentStatus.cancelled, status)
        booked = await self.book(medical_record_id=record_id)
        self.assertEqual(booked.status, AppointmentStatus.confirmed)

    async def test_any_image_of_the_same_case_blocks_all_sibling_images(self):
        await self.slot()
        record_id = await self.record(dental_case_id=101, ai_result_metadata={"images": [
            {"case_ref": "case1", "image_ref": "image1"}, {"case_ref": "case2", "image_ref": "image2"}]})
        async with self.factory() as db:
            db.add(Appointment(id=uuid4(), patient_id=self.patients[0], doctor_id=self.doctors[1],
                scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed,
                sync_context={"case_ref": "case2", "image_ref": "image2"}))
            await db.commit()
        with self.assertRaises(HTTPException) as error:
            await self.book(medical_record_id=record_id, context_ref={"case_ref": "case1", "image_ref": "image1"})
        self.assertEqual(error.exception.detail["code"], "ai_case_unavailable")

    async def test_successful_idempotent_replay_survives_case_becoming_unavailable(self):
        await self.slot()
        record_id, key = await self.record(), uuid4()
        first = await self.book(medical_record_id=record_id, key=key)
        replay = await self.book(medical_record_id=record_id, key=key)
        self.assertEqual(first.id, replay.id)
        with self.assertRaises(HTTPException) as error:
            # A different future slot must not permit a second use of this AI case.
            await self.slot(start=self.start + timedelta(hours=1))
            await self.book(medical_record_id=record_id, start=self.start + timedelta(hours=1))
        self.assertEqual(error.exception.status_code, 409)
