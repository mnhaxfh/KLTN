import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException
from app.api.media import download_dentai_history_image, download_appointment_asset, check_appointment_image_access
from app.core.dependencies import get_current_user
from app.models.user import UserRole
from app.models.appointment import AppointmentStatus
from app.schemas.media import protect_analyzed_images
from app.services.dentai_client import DentAIClient


class PrivateMediaTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.patient = SimpleNamespace(id=uuid4(), role=UserRole.patient, is_active=True, external_user_id="dentai_user_test")
        self.doctor = SimpleNamespace(id=uuid4(), role=UserRole.doctor, is_active=True)
        self.record = SimpleNamespace(id=uuid4(), patient_id=self.patient.id, doctor_id=None, ai_result_metadata={"images": [{"image_ref": "dentai_image_test", "annotated_url": "http://old/media/private.png"}]})
        self.appt = SimpleNamespace(patient_id=self.patient.id, doctor_id=self.doctor.id, status=AppointmentStatus.confirmed)
        self.db = AsyncMock()
        self.db.get.return_value = self.patient

    def test_metadata_hides_legacy_urls_without_mutating_storage(self):
        protected = protect_analyzed_images(self.record.id, self.record.ai_result_metadata)
        self.assertEqual(protected["images"][0]["annotated_url"], f"/media/medical-records/{self.record.id}/dentai-images/0")
        self.assertEqual(self.record.ai_result_metadata["images"][0]["annotated_url"], "http://old/media/private.png")

    def test_appointment_access_patient_assigned_doctor_admin_only(self):
        for user in (self.patient, self.doctor, SimpleNamespace(id=uuid4(), role=UserRole.admin)):
            check_appointment_image_access(self.appt, user)
        for user in (SimpleNamespace(id=uuid4(), role=UserRole.patient), SimpleNamespace(id=uuid4(), role=UserRole.doctor), SimpleNamespace(id=uuid4(), role=UserRole.receptionist)):
            with self.assertRaises(HTTPException):
                check_appointment_image_access(self.appt, user)
        self.appt.status = AppointmentStatus.pending
        with self.assertRaises(HTTPException):
            check_appointment_image_access(self.appt, self.doctor)

    async def test_patient_can_view_before_booking_and_headers_are_private(self):
        with patch("app.api.media.MedicalRecordRepository.get_by_id", AsyncMock(return_value=self.record)), patch.object(DentAIClient, "download_patient_image", AsyncMock(return_value=(b"image", "image/png"))) as upstream:
            response = await download_dentai_history_image(self.record.id, 0, self.patient, self.db)
            upstream.assert_awaited_once_with(self.patient.external_user_id, "dentai_image_test")
            self.assertEqual(response.headers["cache-control"], "private, no-store")
            self.assertEqual(response.body, b"image")

    async def test_other_patient_and_invalid_index_never_call_upstream(self):
        stranger = SimpleNamespace(id=uuid4(), role=UserRole.patient)
        with patch("app.api.media.MedicalRecordRepository.get_by_id", AsyncMock(return_value=self.record)), patch.object(DentAIClient, "download_patient_image", AsyncMock()) as upstream:
            for user, index in ((stranger, 0), (self.patient, -1), (self.patient, 99)):
                with self.assertRaises(HTTPException) as raised:
                    await download_dentai_history_image(self.record.id, index, user, self.db)
                self.assertEqual(raised.exception.status_code, 404)
            upstream.assert_not_awaited()

    async def test_revoked_doctor_assignment_and_inactive_patient(self):
        self.db.scalar.return_value = None
        with patch("app.api.media.MedicalRecordRepository.get_by_id", AsyncMock(return_value=self.record)), patch.object(DentAIClient, "download_patient_image", AsyncMock()) as upstream:
            with self.assertRaises(HTTPException):
                await download_dentai_history_image(self.record.id, 0, self.doctor, self.db)
            self.patient.is_active = False
            with self.assertRaises(HTTPException):
                await download_dentai_history_image(self.record.id, 0, self.patient, self.db)
            upstream.assert_not_awaited()

    async def test_appointment_asset_must_belong_to_current_context(self):
        context = SimpleNamespace(ai_result=SimpleNamespace(assets=[SimpleNamespace(asset_id="right")]))
        with patch("app.api.media.AppointmentRepository.get", AsyncMock(return_value=self.appt)), patch.object(DentAIClient, "get_clinical_context", AsyncMock(return_value=context)), patch.object(DentAIClient, "download_asset", AsyncMock(return_value=(b"image", "image/png"))) as download:
            with self.assertRaises(HTTPException):
                await download_appointment_asset(uuid4(), "wrong", self.doctor, self.db)
            download.assert_not_awaited()
            response = await download_appointment_asset(uuid4(), "right", self.doctor, self.db)
            self.assertEqual(response.status_code, 200)
            download.assert_awaited_once_with("right")

    async def test_inactive_user_token_is_rejected(self):
        self.patient.is_active = False
        with patch("app.core.dependencies.decode_access_token", return_value={"sub": str(self.patient.id)}), patch("app.core.dependencies.UserRepository.get_by_id", AsyncMock(return_value=self.patient)):
            with self.assertRaises(HTTPException) as raised:
                await get_current_user("test-token", self.db)
            self.assertEqual(raised.exception.status_code, 401)

    async def test_ticket_uses_internal_path_and_rejects_arbitrary_paths(self):
        client = DentAIClient(base_url="http://internal:8002", service_token="secret")
        with patch.object(client, "create_download_ticket", AsyncMock(return_value="https://public/api/v1/integrations/telemedicine/files/download/opaque-ticket")), patch.object(client, "_download_image", AsyncMock(return_value=(b"image", "image/png"))) as download:
            await client.download_asset("asset")
            download.assert_awaited_once_with("/api/v1/integrations/telemedicine/files/download/opaque-ticket", service_auth=False)
        with patch.object(client, "create_download_ticket", AsyncMock(return_value="http://untrusted/private/secret")), patch.object(client, "_download_image", AsyncMock()) as download:
            with self.assertRaises(HTTPException):
                await client.download_asset("asset")
            download.assert_not_awaited()
