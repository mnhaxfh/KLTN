"""Quyền lịch sử bệnh án theo cuộc gọi thật trên PostgreSQL riêng."""

import base64
import hashlib
import json
import os
import unittest
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from app.api import appointment, livekit_events, media, medical_record
from app.api import doctor as doctor_api
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.core.medical_record_access import (
    can_edit_record,
    can_read_prior_appointment,
    can_read_record,
)
from app.db.session import get_db
from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor import ApprovalStatus, Doctor
from app.models.medical_record import MedicalRecord
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.medical_record_service import MedicalRecordService
from fastapi import FastAPI, HTTPException
from livekit.api import AccessToken
from sqlalchemy import update

from tests import test_medical_record_access as fixtures


@unittest.skipUnless(
    os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL riêng"
)
class CallHistoryAccessTests(unittest.IsolatedAsyncioTestCase):
    asyncTearDown = fixtures.MedicalRecordAccessTests.asyncTearDown

    async def asyncSetUp(self):
        await fixtures.MedicalRecordAccessTests.asyncSetUp(self)
        self.now = datetime.now(UTC)
        self.call_id, self.old_appointment_id = uuid4(), uuid4()
        self.third, self.second_patient = uuid4(), uuid4()
        async with self.factory() as db:
            db.add_all(
                [
                    User(
                        id=self.third,
                        email=f"{self.third}@example.test",
                        role=UserRole.doctor,
                        hashed_password="test",
                    ),
                    User(
                        id=self.second_patient,
                        email=f"{self.second_patient}@example.test",
                        role=UserRole.patient,
                        hashed_password="test",
                    ),
                ]
            )
            await db.flush()
            db.add_all(
                [
                    Doctor(
                        doctor_id=self.third,
                        full_name="Bác sĩ thứ ba",
                        approval_status=ApprovalStatus.approved,
                    ),
                    Patient(patient_id=self.second_patient, full_name="Bệnh nhân khác"),
                ]
            )
            await db.flush()
            db.add(
                Appointment(
                    id=self.old_appointment_id,
                    doctor_id=self.other.id,
                    patient_id=self.patient.id,
                    status=AppointmentStatus.completed,
                    scheduled_at=self.now - timedelta(days=10),
                )
            )
            await db.flush()
            await db.execute(
                update(MedicalRecord).values(created_at=self.now - timedelta(days=10))
            )
            await db.execute(
                update(MedicalRecord)
                .where(MedicalRecord.id == self.records["other_doctor"].id)
                .values(
                    appointment_id=self.old_appointment_id,
                    pdf_url="demo-pdf",
                    ai_result_metadata={"analyzed_images": ["demo-image"]},
                )
            )
            db.add_all(
                [
                    MedicalRecord(
                        patient_id=self.second_patient,
                        doctor_id=self.other.id,
                        created_at=self.now - timedelta(days=5),
                    ),
                    MedicalRecord(
                        patient_id=self.patient.id,
                        doctor_id=self.other.id,
                        created_at=self.now + timedelta(days=5),
                    ),
                ]
            )
            db.add(
                VideoCallLog(
                    id=self.call_id,
                    appointment_id=self.appointment_id,
                    room_id="history-demo",
                    started_at=self.now,
                    patient_joined_at=self.now,
                    doctor_user_id=self.doctor.id,
                    patient_user_id=self.patient.id,
                    doctor_security_version=0,
                    patient_security_version=0,
                    schedule_revision=0,
                )
            )
            await db.flush()
            from app.services.medical_record_pdf import build_report_source
            report = await db.get(MedicalRecord, self.records["other_doctor"].id, populate_existing=True)
            report.pdf_source_version = (await build_report_source(report, db))["version"]
            await db.commit()

    async def read_records(self, *, appointment_id=None, actor=None):
        async with self.factory() as db:
            return await MedicalRecordService(
                MedicalRecordRepository(db)
            ).list_by_patient_for_doctor(
                self.patient.id,
                actor or self.doctor,
                appointment_id or self.appointment_id,
            )

    async def change(self, model, ident, **values):
        async with self.factory() as db:
            await db.execute(update(model).where(model.id == ident).values(**values))
            await db.commit()

    async def readable_old(self):
        async with self.factory() as db:
            record = await MedicalRecordRepository(db).get_by_id(
                self.records["other_doctor"].id
            )
            return await can_read_record(record, self.doctor, db)

    async def test_call_lists_all_previous_records_with_scope_and_excludes_other_patient_future_and_deleted(
        self,
    ):
        records = await self.read_records()
        self.assertEqual(
            {r.id for r in records},
            {
                self.records[k].id
                for k in ("consultation", "dentai", "other_doctor", "legacy_ai")
            },
        )
        other = next(r for r in records if r.id == self.records["other_doctor"].id)
        self.assertEqual(
            (other.access_scope, other.access_call_id), ("call_history", self.call_id)
        )
        self.assertEqual(
            records, sorted(records, key=lambda r: r.created_at, reverse=True)
        )

    async def test_standard_list_does_not_mix_in_temporary_call_data(self):
        async with self.factory() as db:
            records = await MedicalRecordRepository(db).list_readable_by_doctor(
                self.doctor.id, self.patient.id
            )
        self.assertEqual({r.id for r in records}, {self.records["consultation"].id})
        self.assertTrue(all(r.access_scope == "standard" for r in records))

    async def test_waiting_room_without_observed_patient_does_not_grant_extended_access(
        self,
    ):
        await self.change(VideoCallLog, self.call_id, patient_joined_at=None)
        self.assertFalse(await self.readable_old())
        self.assertNotIn(
            self.records["other_doctor"].id, {r.id for r in await self.read_records()}
        )

    async def test_save_completed_keeps_access_until_server_ends_media(self):
        await self.change(
            Appointment, self.appointment_id, status=AppointmentStatus.completed
        )
        self.assertTrue(await self.readable_old())
        await self.change(
            VideoCallLog, self.call_id, ended_at=self.now + timedelta(minutes=1)
        )
        self.assertFalse(await self.readable_old())
        async with self.factory() as db:
            own = await MedicalRecordRepository(db).get_by_id(
                self.records["consultation"].id
            )
            self.assertTrue(await can_read_record(own, self.doctor, db))

    async def test_reconnect_or_reload_without_server_end_preserves_scope(self):
        self.assertTrue(await self.readable_old())
        self.assertTrue(await self.readable_old())
        self.assertIn(
            self.records["other_doctor"].id, {r.id for r in await self.read_records()}
        )

    async def test_cancellation_assignment_revision_lock_role_and_security_version_revoke(
        self,
    ):
        cases = [
            (
                Appointment,
                self.appointment_id,
                {"status": AppointmentStatus.cancelled},
                {"status": AppointmentStatus.confirmed},
            ),
            (
                Appointment,
                self.appointment_id,
                {"doctor_id": self.third},
                {"doctor_id": self.doctor.id},
            ),
            (
                Appointment,
                self.appointment_id,
                {"schedule_revision": 1},
                {"schedule_revision": 0},
            ),
            (
                VideoCallLog,
                self.call_id,
                {"revoked_at": self.now},
                {"revoked_at": None},
            ),
            (User, self.doctor.id, {"security_version": 1}, {"security_version": 0}),
            (User, self.patient.id, {"security_version": 1}, {"security_version": 0}),
            (User, self.patient.id, {"is_active": False}, {"is_active": True}),
            (
                User,
                self.doctor.id,
                {"role": UserRole.receptionist},
                {"role": UserRole.doctor},
            ),
        ]
        for model, ident, values, reset in cases:
            with self.subTest(values=values):
                await self.change(model, ident, **values)
                self.assertFalse(await self.readable_old())
                await self.change(model, ident, **reset)

    async def test_other_doctor_patient_and_receptionist_cannot_use_call_parameter(
        self,
    ):
        for actor in [
            SimpleNamespace(id=self.third, role=UserRole.doctor),
            self.patient,
            SimpleNamespace(id=uuid4(), role=UserRole.receptionist),
        ]:
            with self.assertRaises(HTTPException) as raised:
                await self.read_records(actor=actor)
            self.assertEqual(raised.exception.status_code, 403)
        records = await self.read_records(appointment_id=uuid4())
        self.assertNotIn(self.records["other_doctor"].id, {r.id for r in records})

    async def test_reading_another_doctors_record_does_not_grant_edit_or_pdf_upload(
        self,
    ):
        async with self.factory() as db:
            repo = MedicalRecordRepository(db)
            record = await repo.get_by_id(self.records["other_doctor"].id)
            self.assertTrue(await can_read_record(record, self.doctor, db))
            self.assertFalse(await can_edit_record(record, self.doctor, db))
            with self.assertRaises(HTTPException):
                await MedicalRecordService(repo).update(
                    record.id, self.doctor, {"doctor_diagnosis": "Không được ghi"}
                )
            with self.assertRaises(HTTPException):
                await MedicalRecordService(repo).attach_pdf(
                    record.id, self.doctor, "khong-duoc-ghi"
                )

    async def test_extended_access_does_not_restore_old_assignment_write_rights(self):
        await self.change(
            MedicalRecord, self.records["other_doctor"].id, doctor_id=self.doctor.id
        )
        async with self.factory() as db:
            record = await MedicalRecordRepository(db).get_by_id(
                self.records["other_doctor"].id
            )
            self.assertTrue(await can_read_record(record, self.doctor, db))
            self.assertFalse(await can_edit_record(record, self.doctor, db))

    async def http(self, actor=None):
        app = FastAPI()
        app.include_router(medical_record.router)
        app.include_router(media.router)
        app.include_router(appointment.router)
        app.include_router(doctor_api.router)
        app.include_router(livekit_events.router, prefix="/api/v1")

        async def database():
            async with self.factory() as db:
                yield db

        app.dependency_overrides[get_db] = database
        app.dependency_overrides[get_current_user] = lambda: actor or self.doctor
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        )

    async def test_completed_history_matches_patient_order_and_keeps_visits_without_reports(self):
        own_id, missing_id = uuid4(), uuid4()
        await self.change(Appointment, self.appointment_id, status=AppointmentStatus.completed)
        await self.change(Appointment, self.old_appointment_id, created_at=self.now - timedelta(days=2))
        async with self.factory() as db:
            db.add_all([
                Appointment(id=own_id, patient_id=self.patient.id, doctor_id=self.doctor.id,
                            status=AppointmentStatus.completed, scheduled_at=self.now - timedelta(days=12),
                            created_at=self.now - timedelta(days=1), reason="Tái khám"),
                Appointment(id=missing_id, patient_id=self.patient.id, doctor_id=self.other.id,
                            status=AppointmentStatus.completed, scheduled_at=self.now - timedelta(days=4),
                            created_at=self.now - timedelta(days=3)),
                Appointment(patient_id=self.second_patient, doctor_id=self.doctor.id,
                            status=AppointmentStatus.completed, scheduled_at=self.now),
                Appointment(patient_id=self.patient.id, doctor_id=self.doctor.id,
                            status=AppointmentStatus.confirmed, scheduled_at=self.now),
            ])
            await db.flush()
            db.add(MedicalRecord(patient_id=self.patient.id, appointment_id=missing_id, doctor_id=self.third))
            await db.commit()

        path = f"/appointments/{self.appointment_id}/completed-history"
        async with await self.http(self.patient) as patient:
            response = await patient.get("/appointments", params={"status": "completed"})
            self.assertEqual(response.status_code, 200, response.text)
            patient_order = [item["id"] for item in response.json()]
            expected = [ident for ident in patient_order if ident != str(self.appointment_id)]
            self.assertEqual((await patient.get(path)).status_code, 403)
        async with await self.http(self.other) as unassigned:
            self.assertEqual((await unassigned.get(path, params={"call_id": str(self.call_id)})).status_code, 403)
        async with await self.http(SimpleNamespace(id=self.third, role=UserRole.doctor)) as unrelated:
            self.assertEqual((await unrelated.get(f"/doctor/patient/{self.patient.id}")).status_code, 403)
        async with await self.http() as doctor:
            response = await doctor.get(path)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual([row["appointment_id"] for row in response.json()], [str(own_id)])
            self.assertEqual((await doctor.get(path, params={"call_id": str(uuid4())})).status_code, 403)

            params = {"call_id": str(self.call_id)}
            await self.change(VideoCallLog, self.call_id, patient_joined_at=None)
            self.assertEqual((await doctor.get(path, params=params)).status_code, 403)
            await self.change(VideoCallLog, self.call_id, patient_joined_at=self.now)
            response = await doctor.get(path, params=params)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.headers["cache-control"], "no-store")
            rows = response.json()
            self.assertEqual([row["appointment_id"] for row in rows], expected)
            self.assertEqual(expected, [str(own_id), str(self.old_appointment_id), str(missing_id)])
            self.assertEqual(rows[0]["reason"], "Tái khám")
            self.assertEqual(rows[1]["record_id"], str(self.records["other_doctor"].id))
            self.assertIsNone(rows[2]["record_id"])

            profile = await doctor.get(f"/doctor/patient/{self.patient.id}")
            self.assertEqual(profile.status_code, 200, profile.text)
            own_history = profile.json()["completed_appointments"]
            own_expected = {str(own_id), str(self.appointment_id)}
            self.assertEqual([item["appointment_id"] for item in own_history],
                             [ident for ident in patient_order if ident in own_expected])
            self.assertEqual({item["appointment_id"] for item in own_history}, own_expected)

            await self.change(VideoCallLog, self.call_id, ended_at=self.now)
            self.assertEqual((await doctor.get(path, params=params)).status_code, 403)
            self.assertEqual([row["appointment_id"] for row in (await doctor.get(path)).json()], [str(own_id)])

    async def test_signed_room_finished_revokes_all_extended_reads_without_completing_appointment(self):
        rid = self.records["other_doctor"].id
        await self.change(User, self.patient.id, external_user_id="history-patient", identity_source="dentai")
        await self.change(MedicalRecord, rid, ai_result_metadata={
            "analyzed_images": ["demo-image"], "images": [{"image_ref": "demo-ref"}],
        })
        # Export the synthetic fixture again after changing its printable AI inputs.
        async with self.factory() as db:
            from app.services.medical_record_pdf import build_report_source
            record = await db.get(MedicalRecord, rid)
            record.pdf_source_version = (await build_report_source(record, db))["version"]
            await db.commit()
        context = SimpleNamespace(ai_result=SimpleNamespace(assets=[SimpleNamespace(asset_id="demo-asset")]))
        paths = [
            f"/medical-records/{rid}",
            f"/media/medical-records/{rid}/images/0",
            f"/media/medical-records/{rid}/dentai-images/0",
            f"/media/medical-records/{rid}/pdf",
            f"/media/appointments/{self.old_appointment_id}/assets/demo-asset",
            f"/appointments/{self.old_appointment_id}/clinical-context",
        ]
        raw = json.dumps({
            "event": "room_finished", "id": "EV_" + uuid4().hex,
            "createdAt": int((self.now + timedelta(minutes=1)).timestamp()),
            "room": {"name": "history-demo"},
        }).encode()
        digest = base64.b64encode(hashlib.sha256(raw).digest()).decode()
        token = AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET).with_sha256(digest).to_jwt()
        headers = {"Content-Type": "application/webhook+json", "Authorization": token}
        with (
            patch("app.api.media.download_medical_image", return_value=(b"demo", "image/png")),
            patch("app.api.media.download_pdf", return_value=(b"%PDF-demo", "application/pdf")),
            patch("app.api.media.DentAIClient.download_patient_image", AsyncMock(return_value=(b"demo", "image/png"))),
            patch("app.api.media.DentAIClient.download_asset", AsyncMock(return_value=(b"demo", "image/png"))),
            patch("app.services.dentai_client.DentAIClient.get_clinical_context", AsyncMock(return_value=context)),
            patch("app.services.dentai_client.DentAIClient.get_patient_ai_history", AsyncMock(return_value=[])),
        ):
            async with await self.http() as client:
                for path in paths:
                    response = await client.get(path)
                    self.assertEqual(response.status_code, 200, (path, response.text))
                self.assertIn(rid, {r.id for r in await self.read_records()})
                # Sự kiện giả không được phép đóng phiên hoặc thay đổi quyền.
                invalid = await client.post("/api/v1/video/livekit-webhook", content=raw,
                                            headers={**headers, "Authorization": "invalid"})
                self.assertEqual(invalid.status_code, 401)
                self.assertTrue(await self.readable_old())
                for expected in ("accepted", "duplicate"):
                    response = await client.post("/api/v1/video/livekit-webhook", content=raw, headers=headers)
                    self.assertEqual(response.json(), {"status": expected})
                for path in paths:
                    self.assertIn((await client.get(path)).status_code, (403, 404), path)
                self.assertNotIn(rid, {r.id for r in await self.read_records()})
                own = await client.get(f"/medical-records/{self.records['consultation'].id}")
                self.assertEqual(own.status_code, 200)
        async with self.factory() as db:
            self.assertIsNotNone((await db.get(VideoCallLog, self.call_id)).ended_at)
            self.assertEqual((await db.get(Appointment, self.appointment_id)).status, AppointmentStatus.confirmed)

    async def test_detail_image_pdf_and_list_recheck_after_end(self):
        rid = self.records["other_doctor"].id
        paths = [
            f"/medical-records/{rid}",
            f"/media/medical-records/{rid}/images/0",
            f"/media/medical-records/{rid}/pdf",
        ]
        with (
            patch(
                "app.api.media.download_medical_image",
                return_value=(b"demo-image", "image/png"),
            ),
            patch(
                "app.api.media.download_pdf",
                return_value=(b"%PDF-demo", "application/pdf"),
            ),
        ):
            async with await self.http() as client:
                for path in paths:
                    response = await client.get(path)
                    self.assertEqual(response.status_code, 200, (path, response.text))
                    if "/media/" in path:
                        self.assertEqual(
                            response.headers["cache-control"], "private, no-store"
                        )
                data = (await client.get(paths[0])).json()
                self.assertEqual(data["access_scope"], "call_history")
                await self.change(VideoCallLog, self.call_id, ended_at=self.now)
                for path in paths:
                    self.assertEqual((await client.get(path)).status_code, 403, path)

    async def test_permission_ending_during_storage_io_does_not_release_pdf(self):
        async def end_during_io(*args):
            await self.change(VideoCallLog, self.call_id, ended_at=self.now)
            return b"%PDF-demo", "application/pdf"

        with patch("app.api.media.asyncio.to_thread", side_effect=end_during_io):
            async with await self.http() as client:
                response = await client.get(
                    f"/media/medical-records/{self.records['other_doctor'].id}/pdf"
                )
                self.assertEqual(response.status_code, 403)

    async def test_prior_appointment_context_requires_same_patient_active_call(self):
        async with self.factory() as db:
            old = await db.get(Appointment, self.old_appointment_id)
            self.assertTrue(await can_read_prior_appointment(old, self.doctor, db))
        await self.change(VideoCallLog, self.call_id, ended_at=self.now)
        async with self.factory() as db:
            old = await db.get(Appointment, self.old_appointment_id)
            self.assertFalse(await can_read_prior_appointment(old, self.doctor, db))

    async def test_active_call_sync_uses_patient_external_identity_and_reports_source_failure(
        self,
    ):
        await self.change(
            User,
            self.patient.id,
            external_user_id="stable-demo-patient",
            identity_source="dentai",
        )
        with patch(
            "app.services.dentai_client.DentAIClient.get_patient_ai_history",
            AsyncMock(return_value=[]),
        ) as fetch:
            await self.read_records()
            fetch.assert_awaited_once_with("stable-demo-patient", strict=True)
        with patch(
            "app.services.dentai_client.DentAIClient.get_patient_ai_history",
            AsyncMock(side_effect=HTTPException(503, "Chưa đồng bộ")),
        ):
            with self.assertRaises(HTTPException) as raised:
                await self.read_records()
            self.assertEqual(raised.exception.status_code, 503)

    async def test_server_end_while_syncing_does_not_release_extended_records(self):
        await self.change(
            User,
            self.patient.id,
            external_user_id="stable-demo-patient",
            identity_source="dentai",
        )

        async def end(_external, **kwargs):
            await self.change(VideoCallLog, self.call_id, ended_at=self.now)
            return []

        with patch(
            "app.services.dentai_client.DentAIClient.get_patient_ai_history",
            side_effect=end,
        ):
            records = await self.read_records()
            self.assertNotIn(self.records["other_doctor"].id, {r.id for r in records})

    async def test_dentai_image_and_old_appointment_asset_recheck_call_permission(self):
        rid = self.records["other_doctor"].id
        await self.change(
            User,
            self.patient.id,
            external_user_id="demo-stable-patient",
            identity_source="dentai",
        )
        await self.change(
            MedicalRecord,
            rid,
            ai_result_metadata={"images": [{"image_ref": "demo-image-ref"}]},
        )
        ctx = SimpleNamespace(
            ai_result=SimpleNamespace(assets=[SimpleNamespace(asset_id="demo-asset")])
        )
        with (
            patch(
                "app.api.media.DentAIClient.download_patient_image",
                AsyncMock(return_value=(b"demo", "image/png")),
            ),
            patch(
                "app.api.media.DentAIClient.get_clinical_context",
                AsyncMock(return_value=ctx),
            ),
            patch(
                "app.api.media.DentAIClient.download_asset",
                AsyncMock(return_value=(b"demo", "image/png")),
            ),
        ):
            async with await self.http() as client:
                paths = [
                    f"/media/medical-records/{rid}/dentai-images/0",
                    f"/media/appointments/{self.old_appointment_id}/assets/demo-asset",
                ]
                for path in paths:
                    self.assertEqual((await client.get(path)).status_code, 200, path)
                await self.change(VideoCallLog, self.call_id, ended_at=self.now)
                for path in paths:
                    self.assertIn(
                        (await client.get(path)).status_code, (403, 404), path
                    )


class DentAIHistoryFailureTests(unittest.IsolatedAsyncioTestCase):
    async def test_source_errors_are_not_reported_as_empty_success_in_strict_mode(self):
        from app.services.dentai_client import DentAIClient

        original = httpx.AsyncClient
        for response in [
            httpx.Response(404),
            httpx.Response(503),
            httpx.Response(200, json={"bad": "shape"}),
            httpx.Response(200, json=["bad-item"]),
        ]:
            with (
                self.subTest(status=response.status_code),
                patch(
                    "app.services.dentai_client.httpx.AsyncClient",
                    lambda result=response, **kw: original(
                        transport=httpx.MockTransport(lambda _: result), **kw
                    ),
                ),
            ):
                with self.assertRaises(HTTPException) as raised:
                    await DentAIClient().get_patient_ai_history(
                        "demo-stable", strict=True
                    )
                self.assertIn(raised.exception.status_code, (502, 503))
