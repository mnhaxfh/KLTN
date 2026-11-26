"""PDF access and upload regressions without external storage dependencies."""
import io
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.testclient import TestClient
from starlette.datastructures import Headers

from app.api.media import router, download_medical_record_pdf
from app.api.medical_record import upload_pdf_for_record
from app.core.security import create_access_token
from app.db.session import get_db
from app.models.user import UserRole
from app.utils.storage_client import PdfObjectMissing, PdfStorageUnavailable, parse_pdf_reference


class MedicalRecordPdfTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.patient = SimpleNamespace(id=uuid4(), role=UserRole.patient, is_active=True)
        self.doctor = SimpleNamespace(id=uuid4(), role=UserRole.doctor, is_active=True)
        self.record = SimpleNamespace(id=uuid4(), patient_id=self.patient.id, doctor_id=self.doctor.id,
            appointment_id=uuid4(), deleted_at=None, pdf_source_version="0:synthetic", pdf_url='s3://medical-pdfs/report.pdf',
            created_at=datetime.now(timezone.utc), updated_at=datetime.now(timezone.utc))
        self.db = AsyncMock()
        self.db.execute.return_value = Mock(scalar_one_or_none=Mock(return_value=None))
        source = patch("app.services.medical_record_pdf.build_report_source", AsyncMock(
            return_value={"version": "0:synthetic", "ready": True, "snapshot": {"doctorConclusion": "Synthetic saved conclusion"}}))
        source.start()
        self.addCleanup(source.stop)

    def file(self, data=b'%PDF-1.4\n%%EOF', mime='application/pdf'):
        return UploadFile(io.BytesIO(data), filename='report.pdf', headers=Headers({'content-type': mime}))

    async def test_patient_download_is_private_and_reads_only_selected_record(self):
        with patch('app.api.media.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)) as get, patch(
            'app.api.media.download_pdf', Mock(return_value=(b'%PDF-1.4', 'application/pdf'))) as download:
            response = await download_medical_record_pdf(self.record.id, self.patient, self.db)
        get.assert_awaited_once_with(self.record.id)
        download.assert_called_once_with(self.record.pdf_url)
        self.assertEqual(response.body, b'%PDF-1.4')
        self.assertEqual(response.headers['cache-control'], 'private, no-store')
        self.assertEqual(response.headers['x-content-type-options'], 'nosniff')

    async def test_foreign_patient_and_unassigned_doctor_cannot_read_storage(self):
        self.db.scalar.return_value = None
        strangers = [SimpleNamespace(id=uuid4(), role=role) for role in (UserRole.patient, UserRole.doctor)]
        with patch('app.api.media.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)), patch(
            'app.api.media.download_pdf', Mock()) as download:
            for user in strangers:
                with self.assertRaises(HTTPException) as error:
                    await download_medical_record_pdf(self.record.id, user, self.db)
                self.assertEqual(error.exception.status_code, 403)
        download.assert_not_called()

    async def test_missing_pdf_or_missing_storage_object_returns_404(self):
        with patch('app.api.media.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)), patch(
            'app.api.media.download_pdf', Mock(side_effect=PdfObjectMissing())):
            with self.assertRaises(HTTPException) as error:
                await download_medical_record_pdf(self.record.id, self.patient, self.db)
            self.assertEqual(error.exception.status_code, 404)
            self.assertEqual(error.exception.detail["code"], "pdf_object_missing")
            self.record.pdf_url = None
            with self.assertRaises(HTTPException) as error:
                await download_medical_record_pdf(self.record.id, self.patient, self.db)
            self.assertEqual(error.exception.status_code, 404)

    async def test_upload_writes_the_authorized_record_id(self):
        with patch('app.api.medical_record.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)) as get, patch(
            'app.api.medical_record.upload_pdf', AsyncMock(return_value='s3://medical-pdfs/new.pdf')), patch(
            'app.api.medical_record.MedicalRecordService.attach_pdf', AsyncMock(return_value=(self.record, True))) as update:
            await upload_pdf_for_record(self.record.id, self.file(), self.doctor, self.db, source_version="0:synthetic")
        get.assert_awaited_once_with(self.record.id)
        update.assert_awaited_once_with(self.record.id, self.doctor, 's3://medical-pdfs/new.pdf', '0:synthetic')

    async def test_rejected_attachment_cleans_new_object_and_preserves_permission_error(self):
        with patch('app.api.medical_record.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)), patch(
            'app.api.medical_record.upload_pdf', AsyncMock(return_value='s3://medical-pdfs/new.pdf')), patch(
            'app.api.medical_record.MedicalRecordService.attach_pdf', AsyncMock(side_effect=HTTPException(403, 'Revoked'))), patch(
            'app.api.medical_record.delete_pdf', AsyncMock()) as delete:
            with self.assertRaises(HTTPException) as error:
                await upload_pdf_for_record(self.record.id, self.file(), self.doctor, self.db, source_version="0:synthetic")
        self.assertEqual(error.exception.status_code, 403)
        self.db.rollback.assert_awaited_once()
        delete.assert_awaited_once_with('s3://medical-pdfs/new.pdf')

    async def test_storage_cleanup_failure_does_not_mask_permission_error(self):
        with patch('app.api.medical_record.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)), patch(
            'app.api.medical_record.upload_pdf', AsyncMock(return_value='s3://medical-pdfs/new.pdf')), patch(
            'app.api.medical_record.MedicalRecordService.attach_pdf', AsyncMock(side_effect=HTTPException(403, 'Revoked'))), patch(
            'app.api.medical_record.delete_pdf', AsyncMock(side_effect=RuntimeError('Storage unavailable'))), patch(
            'app.api.medical_record.logger.exception') as log_error:
            # Alembic configures logging in migration tests and can disable
            # this logger. Verify the error is reported without relying on
            # process-wide logging state or the order of test modules.
            with self.assertRaises(HTTPException) as error:
                await upload_pdf_for_record(self.record.id, self.file(), self.doctor, self.db, source_version="0:synthetic")
        self.assertEqual(error.exception.status_code, 403)
        log_error.assert_called_once_with("Could not remove unused PDF upload for record %s", self.record.id)

    async def test_unavailable_storage_is_not_reported_as_missing(self):
        with patch('app.api.media.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)), patch(
            'app.api.media.download_pdf', Mock(side_effect=PdfStorageUnavailable())):
            with self.assertRaises(HTTPException) as error:
                await download_medical_record_pdf(self.record.id, self.patient, self.db)
        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(error.exception.detail["code"], "pdf_storage_unavailable")

    async def test_upload_rejects_foreign_doctor_and_patient_before_storage(self):
        with patch('app.api.medical_record.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)), patch(
            'app.api.medical_record.upload_pdf', AsyncMock()) as upload:
            for user in (self.patient, SimpleNamespace(id=uuid4(), role=UserRole.doctor)):
                with self.assertRaises(HTTPException) as error:
                    await upload_pdf_for_record(self.record.id, self.file(), user, self.db)
                self.assertEqual(error.exception.status_code, 403)
        upload.assert_not_awaited()

    async def test_stale_owner_cannot_upload_pdf_after_appointment_reassignment(self):
        self.db.scalar.return_value = None
        with patch('app.api.medical_record.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)), patch(
            'app.api.medical_record.upload_pdf', AsyncMock()) as upload:
            with self.assertRaises(HTTPException) as error:
                await upload_pdf_for_record(self.record.id, self.file(), self.doctor, self.db, source_version="0:synthetic")
            self.assertEqual(error.exception.status_code, 403)
        upload.assert_not_awaited()

    async def test_upload_rejects_non_pdf_and_oversize_before_storage(self):
        with patch('app.api.medical_record.MedicalRecordRepository.get_by_id', AsyncMock(return_value=self.record)), patch(
            'app.api.medical_record.upload_pdf', AsyncMock()) as upload:
            for file in (self.file(mime='text/plain'), self.file(b'x' * (10 * 1024 * 1024 + 1))):
                with self.assertRaises(HTTPException) as error:
                    await upload_pdf_for_record(self.record.id, file, self.doctor, self.db, source_version="0:synthetic")
                self.assertEqual(error.exception.status_code, 400)
                await file.close()
        upload.assert_not_awaited()

    def test_pdf_storage_references_cannot_escape_pdf_bucket(self):
        self.assertEqual(parse_pdf_reference('s3://medical-pdfs/report.pdf'), ('medical-pdfs', 'report.pdf'))
        for reference in ('s3://medical-images/report.pdf', 's3://medical-pdfs/../report.pdf', 's3://medical-pdfs/report.png'):
            with self.assertRaises(ValueError):
                parse_pdf_reference(reference)

    def test_router_requires_bearer_and_rejects_inactive_accounts(self):
        app = FastAPI()
        app.include_router(router, prefix='/api/v1')
        async def db(): return self.db
        app.dependency_overrides[get_db] = db
        path = f'/api/v1/media/medical-records/{self.record.id}/pdf'
        self.patient.is_active = False
        with TestClient(app) as client, patch('app.core.dependencies.UserRepository.get_by_id', AsyncMock(return_value=self.patient)), patch(
            'app.api.media.download_pdf', Mock()) as download:
            self.assertEqual(client.get(path).status_code, 401)
            token = create_access_token(str(self.patient.id), 'patient')
            self.assertEqual(client.get(path, headers={'Authorization': f'Bearer {token}'}).status_code, 401)
        download.assert_not_called()
