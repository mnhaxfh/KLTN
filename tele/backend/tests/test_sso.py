import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

from fastapi import HTTPException

from app.api.sso import SSOConsumeRequest, sso_consume
from app.models.doctor import ApprovalStatus, Doctor
from app.models.patient import Patient
from app.models.user import UserRole
from app.services.dentai_client import SsoExchangeResponse, SsoSessionSubject, AccountStateResponse


class SSODestinationTests(unittest.IsolatedAsyncioTestCase):
    async def test_notification_opens_exact_appointment_only_for_booking_roles_without_context(self):
        target = '/appointments?appointment_id=' + str(uuid4())
        for role in (UserRole.patient, UserRole.doctor, UserRole.receptionist):
            response, _ = await self.consume(role, target)
            self.assertEqual(response.target_url, target)
        for bad in (target + '&role=admin', target + '#outside', target.replace('/appointments', '//outside.test/appointments'),
                    '/appointments?appointment_id=bad', '/appointments?appointment_id=%2Foutside'):
            response, _ = await self.consume(UserRole.patient, bad)
            self.assertEqual(response.target_url, '/book')
        response, _ = await self.consume(UserRole.admin, target)
        self.assertNotEqual(response.target_url, target)
        response, _ = await self.consume(UserRole.patient, target, clinical_context={'case_id': 'opaque-case', 'image_id': 'opaque-image'})
        self.assertEqual(response.target_url, '/book?dental_case_ref=opaque-case&dental_image_ref=opaque-image')
        response, _ = await self.consume(UserRole.doctor, target, purpose='join_room', appointment_ref='call-test')
        self.assertEqual(response.target_url, '/call/call-test')

    async def consume(self, role, destination=None, *, new_user=False, is_active=True, profile=None, display_name="Test User", display_email=None, purpose="booking", clinical_context=None, appointment_ref=None, contact=None, provision_only=False, session_id=None, legacy_report_name=None):
        db = AsyncMock()
        db.add = Mock()
        user = None if new_user else SimpleNamespace(
            id=uuid4(), email="staff@example.test", role=role, is_active=is_active,
        )
        db.execute.return_value = Mock(scalar_one_or_none=Mock(return_value=user))
        db.scalar.return_value = SimpleNamespace(active=is_active, version=0)
        db.get.return_value = profile
        exchange = SsoExchangeResponse(
            session_subject=SsoSessionSubject(
                external_user_id="dentai_user_test", display_name=display_name, role=role.value,
                display_email=display_email,
                legacy_report_name=legacy_report_name,
                session_id=session_id,
                **(contact or {}),
            ),
            purpose=purpose, expires_at="2030-01-01T00:00:00Z",
            clinical_context_ref=clinical_context, appointment_ref=appointment_ref,
            provision_only=provision_only,
        )
        with (
            patch("app.api.sso.DentAIClient") as client,
            patch("app.api.sso.PatientRepository.get_by_id", AsyncMock(return_value=profile)),
            patch("app.api.sso.DoctorRepository.get_by_id", AsyncMock(return_value=profile)),
            patch("app.api.sso.create_access_token", return_value="test-access-token") as mint,
            patch("app.api.sso.hash_password", return_value="test-password-hash"),
            patch("app.api.sso.apply_snapshot", AsyncMock()),
        ):
            client.return_value.exchange_sso_ticket = AsyncMock(return_value=exchange)
            client.return_value.get_account_state = AsyncMock(return_value=AccountStateResponse(
                external_user_id="dentai_user_test", version=0, active=is_active, role=role.value,
            ))
            client.return_value.get_session_state = AsyncMock()
            response = await sso_consume(SSOConsumeRequest(ticket="test-ticket", next=destination,
                                          audience=("patient" if role == UserRole.patient else "staff") if session_id else None), db)
            if provision_only:
                mint.assert_not_called()
            if session_id:
                self.assertEqual(mint.call_args.kwargs["session_id"], str(session_id))
        return response, db

    async def test_background_provision_does_not_issue_browser_token(self):
        response, _ = await self.consume(UserRole.doctor, provision_only=True)
        self.assertIsNone(response.access_token)

    async def test_linked_sso_passes_session_to_tele_token(self):
        sid = uuid4()
        response, _ = await self.consume(UserRole.patient, session_id=sid)
        self.assertEqual(response.session_id, str(sid))

    async def test_patient_sso_transfers_contact_for_new_existing_and_missing_profiles(self):
        contact = dict(phone_number="+84 912 345 678", phone_version=1)
        for new_user in (False, True):
            _, db = await self.consume(UserRole.patient, new_user=new_user, contact=contact)
            patient = next(call.args[0] for call in db.add.call_args_list if isinstance(call.args[0], Patient))
            self.assertEqual((patient.phone_number, patient.dentai_phone_version), ("0912345678", 1))
        patient = Patient(full_name="Tên cũ", phone_number="0900000000", dentai_phone_version=None)
        await self.consume(UserRole.patient, profile=patient, contact=contact)
        self.assertEqual((patient.phone_number, patient.dentai_phone_version), ("0912345678", 1))
        await self.consume(UserRole.patient, profile=patient, contact=dict(phone_number=None, phone_version=2))
        self.assertIsNone(patient.phone_number)
        await self.consume(UserRole.patient, profile=patient, contact=contact)
        self.assertIsNone(patient.phone_number)

    async def test_existing_profiles_refresh_name_without_overwriting_other_fields(self):
        for role in (UserRole.patient, UserRole.doctor, UserRole.receptionist):
            fields = dict(full_name="Old Name", phone_number="0123456789", medical_history="Private history")
            profile = Patient(**fields) if role == UserRole.patient else SimpleNamespace(**fields)
            profile.approval_status = ApprovalStatus.approved
            response, db = await self.consume(role, profile=profile, display_name="Quang Minh")
            self.assertEqual(response.user.full_name, "Quang Minh")
            self.assertEqual(profile.full_name, "Quang Minh")
            self.assertEqual(profile.phone_number, "0123456789")
            self.assertEqual(profile.medical_history, "Private history")
            self.assertEqual(profile.approval_status, ApprovalStatus.approved)
            db.commit.assert_awaited_once()
            response, _ = await self.consume(role, profile=profile, display_name=" ")
            self.assertEqual(response.user.full_name, "Quang Minh")

    async def test_patient_sso_stores_current_and_legacy_names_and_accepts_older_payloads(self):
        patient = Patient(full_name="Văn An Nguyễn")
        response, _ = await self.consume(UserRole.patient, profile=patient, display_name="Nguyễn Văn An",
                                         legacy_report_name="Văn An Nguyễn")
        self.assertEqual(response.user.full_name, "Nguyễn Văn An")
        self.assertEqual((patient.full_name, patient.dentai_legacy_report_name), ("Nguyễn Văn An", "Văn An Nguyễn"))
        self.assertNotIn("legacy_report_name", response.user.model_dump())
        await self.consume(UserRole.patient, profile=patient, display_name="Tên Mới")
        self.assertEqual((patient.full_name, patient.dentai_legacy_report_name), ("Tên Mới", None))

    async def test_profile_email_is_display_only_and_does_not_change_tele_identity(self):
        response, _ = await self.consume(UserRole.doctor, display_email='doctor@dentai.example.test')
        self.assertEqual(response.user.display_email, 'doctor@dentai.example.test')
        self.assertEqual(response.user.email, 'staff@example.test')
        legacy, _ = await self.consume(UserRole.doctor)
        self.assertIsNone(legacy.user.display_email)

    async def test_all_sso_roles_receive_the_authenticated_display_profile(self):
        for role in (UserRole.admin, UserRole.receptionist, UserRole.doctor, UserRole.patient):
            response, _ = await self.consume(role, display_name="Tên dentAI mới", display_email="new@example.test")
            self.assertEqual((response.user.full_name, response.user.display_email), ("Tên dentAI mới", "new@example.test"))

    async def test_receptionist_redirects_to_schedule_only_for_allowed_destination(self):
        for destination in ("/receptionist/schedules", "/appointments"):
            response, _ = await self.consume(UserRole.receptionist, destination)
            self.assertEqual(response.target_url, destination)
            self.assertEqual(response.user.role, "receptionist")
        for destination in (None, "https://outside.example.test", "//outside.example.test", "/admin"):
            with self.subTest(destination=destination):
                response, _ = await self.consume(UserRole.receptionist, destination)
                self.assertEqual(response.target_url, "/appointments")

    async def test_other_roles_keep_their_default_destination(self):
        for role, expected in ((UserRole.patient, "/book"), (UserRole.doctor, "/appointments")):
            response, _ = await self.consume(role, "/receptionist/schedules")
            self.assertEqual(response.target_url, expected)

    async def test_patient_destinations_are_local_and_role_scoped(self):
        for destination in ("/", "/book", "/appointments"):
            response, _ = await self.consume(UserRole.patient, destination)
            self.assertEqual(response.target_url, destination)
        for destination in ("/schedule", "/admin", "https://outside.example.test", "//outside.example.test", "/book?patient_id=other"):
            response, _ = await self.consume(UserRole.patient, destination)
            self.assertEqual(response.target_url, "/book")
        for role in (UserRole.doctor, UserRole.receptionist, UserRole.admin):
            for destination in ("/", "/book"):
                response, _ = await self.consume(role, destination)
                self.assertEqual(response.target_url, "/appointments")

    async def test_patient_navigation_preserves_clinical_context_and_call(self):
        for destination in ("/", "/appointments", "/book"):
            response, _ = await self.consume(UserRole.patient, destination, clinical_context={"case_id": "opaque-case", "image_id": "opaque-image"})
            self.assertEqual(response.target_url, "/book?dental_case_ref=opaque-case&dental_image_ref=opaque-image")
            response, _ = await self.consume(UserRole.patient, destination, purpose="join_room", appointment_ref="appointment-test")
            self.assertEqual(response.target_url, "/call/appointment-test")

    async def test_doctor_can_open_personal_pages_only(self):
        for destination in ("/appointments", "/schedule"):
            response, _ = await self.consume(UserRole.doctor, destination)
            self.assertEqual(response.target_url, destination)
        for destination in ("/receptionist/schedules", "https://outside.example.test", "//outside.example.test", "/schedule?doctor_id=other"):
            response, _ = await self.consume(UserRole.doctor, destination)
            self.assertEqual(response.target_url, "/appointments")
        for role in (UserRole.patient, UserRole.receptionist, UserRole.admin):
            response, _ = await self.consume(role, "/schedule")
            self.assertNotEqual(response.target_url, "/schedule")

    async def test_admin_can_open_only_the_shared_schedule_destination(self):
        response, _ = await self.consume(UserRole.admin, "/receptionist/schedules")
        self.assertEqual(response.target_url, "/receptionist/schedules")
        for destination in ("https://outside.example.test", "//outside.example.test", "/admin"):
            response, _ = await self.consume(UserRole.admin, destination)
            self.assertEqual(response.target_url, "/appointments")

    async def test_new_dentai_doctor_remains_automatically_approved(self):
        response, db = await self.consume(UserRole.doctor, new_user=True)
        self.assertEqual(response.user.approval_status, "approved")
        doctor = next(call.args[0] for call in db.add.call_args_list if isinstance(call.args[0], Doctor))
        self.assertEqual(doctor.approval_status, ApprovalStatus.approved)

    async def test_inactive_account_cannot_consume_ticket(self):
        with self.assertRaises(HTTPException) as error:
            await self.consume(UserRole.receptionist, "/receptionist/schedules", is_active=False)
        self.assertEqual(error.exception.status_code, 403)
