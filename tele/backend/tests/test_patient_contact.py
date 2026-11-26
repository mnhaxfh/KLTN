import asyncio
import hashlib
import hmac
import json
import os
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException
from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.models
from app.api.patient_contact import PatientContactInput, router
from app.core.config import settings
from app.db.database import Base
from app.db.session import get_db
from app.models.patient import Patient
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.user import User, UserRole
from app.repositories.patient_repository import PatientRepository
from app.services.dentai_client import SsoSessionSubject
from app.services.patient_contact import apply_patient_contact
from app.services.patient_service import PatientService
from app.utils.phone import normalize_contact_phone


class PatientContactContractTests(unittest.TestCase):
    def test_legacy_subject_preserves_phone_but_explicit_empty_clears_it(self):
        patient = Patient(phone_number="0912345678", dentai_phone_version=None)
        subject = SsoSessionSubject(external_user_id="dentai_user_a", display_name="A", role="patient")
        apply_patient_contact(patient, subject.phone_number, subject.phone_version)
        self.assertEqual(patient.phone_number, "0912345678")
        for value in (None, "", "không có số hợp lệ"):
            patient.dentai_phone_version = None
            apply_patient_contact(patient, value, 1)
            self.assertIsNone(patient.phone_number)

    def test_contact_is_normalized_and_old_version_cannot_overwrite_new_value(self):
        patient = Patient(phone_number=None, dentai_phone_version=None)
        apply_patient_contact(patient, "+84 912-345-678", 2)
        self.assertEqual(patient.phone_number, "0912345678")
        apply_patient_contact(patient, "0987654321", 1)
        apply_patient_contact(patient, "(0912) 345.678", 2)
        self.assertEqual((patient.phone_number, patient.dentai_phone_version), ("0912345678", 2))
        with self.assertRaises(HTTPException) as error:
            apply_patient_contact(patient, "0987654321", 2)
        self.assertEqual(error.exception.status_code, 409)

    def test_clear_cannot_be_undone_by_delayed_older_snapshot(self):
        patient = Patient(phone_number="0912345678", dentai_phone_version=1)
        apply_patient_contact(patient, None, 3)
        apply_patient_contact(patient, "0987654321", 2)
        self.assertEqual((patient.phone_number, patient.dentai_phone_version), (None, 3))

    def test_sso_requires_version_and_contact_to_be_present_together(self):
        base = dict(external_user_id="dentai_user_a", display_name="A", role="patient")
        for data in (dict(phone_number=None), dict(phone_version=1),
                     dict(phone_number="0912345678", phone_version=True),
                     dict(phone_number="0912345678", phone_version=0)):
            with self.subTest(data=data), self.assertRaises(ValidationError):
                SsoSessionSubject(**base, **data)

    def test_client_cannot_supply_local_user_or_role_or_invalid_version(self):
        base = dict(external_user_id="dentai_user_a", version=1, phone_number="0912345678")
        for change in (dict(user_id=str(uuid4())), dict(role="admin"), dict(version=True),
                       dict(version=0), dict(external_user_id="someone@example.test")):
            with self.subTest(change=change), self.assertRaises(ValidationError):
                PatientContactInput(**{**base, **change})

    def test_contact_comparison_and_sync_use_identical_normalization(self):
        from app.services.appointment_change_proposal import normalize_contact_phone as decision_normalize
        for value in ("+84 912-345-678", "0912345678", None, "invalid", "１２３４５６７８９"):
            self.assertEqual(normalize_contact_phone(value), decision_normalize(value))


class PatientContactOwnershipTests(unittest.IsolatedAsyncioTestCase):
    async def test_linked_patient_cannot_override_authoritative_phone_with_profile_api(self):
        service = PatientService(AsyncMock(), AsyncMock())
        user = SimpleNamespace(identity_source="dentai", id=uuid4())
        for phone in ("0987654321", None, ""):
            with self.assertRaises(HTTPException) as error:
                await service.update_profile(user, {"phone_number": phone})
            self.assertEqual(error.exception.status_code, 409)
        service.patient_repo.update.assert_not_awaited()

    async def test_local_patient_can_still_edit_own_contact(self):
        patient = SimpleNamespace()
        repo = AsyncMock()
        repo.get_by_id.return_value = patient
        service = PatientService(repo, AsyncMock())
        service.get_profile = AsyncMock()
        await service.update_profile(SimpleNamespace(id=uuid4(), identity_source="local"),
                                     {"phone_number": "0912345678"})
        repo.update.assert_awaited_once_with(patient, {"phone_number": "0912345678"})


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class PatientContactPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = "patient_contact_test_" + uuid4().hex
        self.engine = create_async_engine(os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"], poolclass=NullPool,
            connect_args={"server_settings": {"search_path": self.schema}})
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        self.addAsyncCleanup(self.cleanup_database)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
            await conn.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
            await conn.run_sync(Base.metadata.create_all)
        self.user_id, self.external_id = uuid4(), "dentai_user_" + uuid4().hex
        async with self.factory() as db:
            db.add(User(id=self.user_id, role=UserRole.patient, email=f"{self.user_id}@test.invalid",
                        hashed_password="test", identity_source="dentai", external_user_id=self.external_id))
            await db.flush()
            db.add(Patient(patient_id=self.user_id, full_name="Bệnh nhân kiểm thử", phone_number="0900000000"))
            await db.commit()
        app = FastAPI()
        app.include_router(router)
        async def database():
            async with self.factory() as db:
                yield db
        app.dependency_overrides[get_db] = database
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")

    async def asyncTearDown(self):
        await self.client.aclose()

    async def cleanup_database(self):
        async with self.engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        await self.engine.dispose()

    async def send(self, version=1, phone="+84 912 345 678", *, signature=True, external=None):
        raw = json.dumps(dict(external_user_id=external or self.external_id, version=version, phone_number=phone)).encode()
        timestamp = str(int(time.time()))
        headers = {"Content-Type": "application/json", "X-DentAI-Timestamp": timestamp}
        if signature:
            headers["X-DentAI-Signature"] = hmac.new(settings.TELEMEDICINE_WEBHOOK_SECRET.encode(),
                timestamp.encode() + b"." + raw, hashlib.sha256).hexdigest()
        return await self.client.post("/integrations/dentai/patient-contact", content=raw, headers=headers)

    async def read(self):
        async with self.factory() as db:
            patient = await db.get(Patient, self.user_id)
            return patient.phone_number, patient.dentai_phone_version

    async def test_signed_contact_updates_old_profile_and_duplicate_is_idempotent(self):
        for _ in range(2):
            response = await self.send()
            self.assertEqual(response.status_code, 200, response.text)
            self.assertNotIn("phone_number", response.json())
        self.assertEqual(await self.read(), ("0912345678", 1))

    async def test_unsigned_request_cannot_change_contact(self):
        response = await self.send(signature=False)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(await self.read(), ("0900000000", None))

    async def test_changed_and_cleared_contact_survive_reordered_delivery(self):
        self.assertEqual((await self.send(2, "0987654321")).status_code, 200)
        self.assertEqual((await self.send(1)).status_code, 200)
        self.assertEqual(await self.read(), ("0987654321", 2))
        self.assertEqual((await self.send(3, None)).status_code, 200)
        self.assertEqual((await self.send(2, "0987654321")).status_code, 200)
        self.assertEqual(await self.read(), (None, 3))

    async def test_conflicting_same_version_rejected_without_modification(self):
        await self.send()
        self.assertEqual((await self.send(1, "0987654321")).status_code, 409)
        self.assertEqual(await self.read(), ("0912345678", 1))

    async def test_unknown_or_other_role_not_provisioned_or_modified(self):
        self.assertEqual((await self.send(external="dentai_user_missing")).status_code, 404)
        async with self.factory() as db:
            user = await db.get(User, self.user_id)
            user.role = UserRole.doctor
            await db.commit()
        self.assertEqual((await self.send()).status_code, 409)
        self.assertEqual(await self.read(), ("0900000000", None))

    async def test_concurrent_deliveries_keep_highest_version(self):
        responses = await asyncio.gather(*(self.send(v, "0912345678" if v == 9 else "0987654321")
                                           for v in (3, 8, 1, 9, 2, 5)))
        self.assertTrue(all(r.status_code == 200 for r in responses))
        self.assertEqual(await self.read(), ("0912345678", 9))

    async def test_contact_migration_round_trip_preserves_existing_phone(self):
        import importlib.util
        from pathlib import Path
        from alembic.migration import MigrationContext
        from alembic.operations import Operations
        path = Path(__file__).parents[1] / "alembic/versions/u9e0f1a2b3c4_patient_contact_version.py"
        spec = importlib.util.spec_from_file_location("patient_contact_migration", path)
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)
        async with self.engine.begin() as conn:
            def round_trip(sync):
                with Operations.context(MigrationContext.configure(sync)):
                    migration.downgrade()
                    migration.upgrade()
            await conn.run_sync(round_trip)
        self.assertEqual(await self.read(), ("0900000000", None))
