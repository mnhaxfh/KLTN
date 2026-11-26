"""PostgreSQL SQL/migration contracts plus opt-in isolated database coverage."""

import importlib.util
import io
import os
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import JSON, create_engine, inspect, select, func, text
from sqlalchemy.dialects import postgresql

from app.models.live_scribe import LiveScribeDraft
from app.repositories.live_scribe_repository import DraftWriteConflict, LiveScribeRepository
from app.services.live_scribe.schema import ScribeSnapshot


def migration():
    path = Path(__file__).resolve().parents[1] / "alembic/versions/v0f1a2b3c4d5_live_scribe_drafts.py"
    spec = importlib.util.spec_from_file_location("scribe_migration", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PersistenceContracts(unittest.IsolatedAsyncioTestCase):
    async def test_migration_adds_exactly_one_table_with_the_current_parent(self):
        script = migration()
        self.assertEqual(script.down_revision, "u9e0f1a2b3c4")
        output = io.StringIO()
        context = MigrationContext.configure(dialect_name="postgresql", opts={"as_sql": True, "output_buffer": output})
        with patch.object(script, "op", Operations(context)):
            script.upgrade()
        sql = output.getvalue()
        self.assertEqual(sql.count("CREATE TABLE"), 1)
        self.assertIn("CREATE TABLE live_scribe_drafts", sql)
        self.assertNotIn("ALTER TABLE medical_records", sql)
        self.assertNotIn("provider_limits", sql)
        self.assertNotIn("source_segments", sql)
        self.assertIn("waiting_provider", sql)
        graph = ScriptDirectory.from_config(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")))
        self.assertEqual(graph.get_heads(), [script.revision])

    async def test_repository_only_updates_the_draft_and_checks_expected_version(self):
        db = SimpleNamespace(scalar=AsyncMock(return_value=4), commit=AsyncMock())
        snapshot = ScribeSnapshot(version=4, status="waiting_provider", error_code="provider_unavailable", retry_after_sec=7)
        await LiveScribeRepository(db).save("fake-room", expected_version=3, snapshot=snapshot, cursor=[],
                                           model="fake", prompt_version="fake")
        statement = db.scalar.await_args.args[0]
        sql = str(statement.compile(dialect=postgresql.dialect()))
        self.assertIn("UPDATE live_scribe_drafts", sql)
        self.assertIn("live_scribe_drafts.version =", sql)
        self.assertNotIn("medical_records", sql)
        self.assertEqual(statement.compile().params["content"]["error_code"], "provider_unavailable")
        db.commit.assert_awaited_once()

    async def test_conflicting_save_never_commits(self):
        db = SimpleNamespace(scalar=AsyncMock(return_value=None), commit=AsyncMock())
        with self.assertRaises(DraftWriteConflict):
            await LiveScribeRepository(db).save("fake", expected_version=2, snapshot=ScribeSnapshot(version=3),
                                               cursor=[], model="fake", prompt_version="fake")
        db.commit.assert_not_called()

    async def test_source_query_has_time_lower_bound_and_no_invented_room_filter(self):
        from datetime import datetime, timezone
        from uuid import uuid4
        db = SimpleNamespace(scalars=AsyncMock(return_value=SimpleNamespace(all=lambda: [])))
        await LiveScribeRepository(db).session_segments(uuid4(), datetime.now(timezone.utc))
        sql = str(db.scalars.await_args.args[0].compile(dialect=postgresql.dialect()))
        self.assertIn("created_at >=", sql)
        self.assertIn("appointment_id =", sql)
        self.assertNotIn("room_name", sql)

    async def test_model_has_no_relationship_into_patient_responses_and_one_fk(self):
        self.assertFalse(inspect(LiveScribeDraft).relationships)
        self.assertEqual({key.target_fullname for key in LiveScribeDraft.__table__.foreign_keys}, {"appointments.id"})


class MigrationReconciliationTests(unittest.TestCase):
    """Exercise table repair and row preservation on an isolated in-memory DB.

SQLite uses JSON in place of JSONB; PostgreSQL DDL is checked above.
"""

    def setUp(self):
        self.engine = create_engine("sqlite://")
        self.addCleanup(self.engine.dispose)
        self.connection = self.engine.connect()
        self.addCleanup(self.connection.close)
        self.connection.exec_driver_sql("CREATE TABLE patients (patient_id UUID PRIMARY KEY)")
        self.connection.exec_driver_sql("CREATE TABLE appointments (id UUID PRIMARY KEY)")

    def upgrade(self):
        script = migration()
        with patch.object(script, "op", Operations(MigrationContext.configure(self.connection))), patch.object(
            script.postgresql, "JSONB", JSON
        ):
            script.upgrade()

    def test_legacy_scribe_database_gains_booking_and_keeps_saved_draft(self):
        self.connection.exec_driver_sql("CREATE TABLE live_scribe_drafts (room_name TEXT PRIMARY KEY, content TEXT)")
        self.connection.execute(text("INSERT INTO live_scribe_drafts VALUES (:room, :content)"),
                                {"room": "fake-room", "content": '{"symptom":"fake dental note"}'})
        before = self.connection.exec_driver_sql("SELECT * FROM live_scribe_drafts").all()
        self.upgrade()
        self.upgrade()
        self.assertEqual(self.connection.exec_driver_sql("SELECT * FROM live_scribe_drafts").all(), before)
        self.assertEqual({column["name"] for column in inspect(self.connection).get_columns("appointment_booking_requests")},
                         {"patient_id", "request_key", "payload_hash", "appointment_id", "created_at"})

    def test_upstream_database_gains_drafts_and_keeps_booking_request(self):
        self.connection.exec_driver_sql("CREATE TABLE appointment_booking_requests (request_key TEXT, payload_hash TEXT)")
        self.connection.exec_driver_sql("INSERT INTO appointment_booking_requests VALUES ('fake-key', 'fake-hash')")
        before = self.connection.exec_driver_sql("SELECT * FROM appointment_booking_requests").all()
        self.upgrade()
        self.upgrade()
        self.assertEqual(self.connection.exec_driver_sql("SELECT * FROM appointment_booking_requests").all(), before)
        self.assertIn("content", {column["name"] for column in inspect(self.connection).get_columns("live_scribe_drafts")})
        self.assertIn("ix_live_scribe_drafts_appointment_id",
                      {index["name"] for index in inspect(self.connection).get_indexes("live_scribe_drafts")})


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL; never use the deployment DB")
class LiveScribePostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from tests.test_medical_record_access import MedicalRecordAccessTests
        await MedicalRecordAccessTests.asyncSetUp(self)
        self.doctor.is_active = True

    async def asyncTearDown(self):
        from tests.test_medical_record_access import MedicalRecordAccessTests
        await MedicalRecordAccessTests.asyncTearDown(self)

    async def test_real_revision_round_trip_is_isolated_to_the_one_table(self):
        script = migration()
        async with self.engine.begin() as connection:
            before = await connection.run_sync(lambda conn: set(inspect(conn).get_table_names()))
            def migrate(conn):
                with patch.object(script, "op", Operations(MigrationContext.configure(conn))):
                    script.downgrade()
                    script.upgrade()
            await connection.run_sync(migrate)
            after = await connection.run_sync(lambda conn: set(inspect(conn).get_table_names()))
        self.assertEqual(before, after)

    async def test_deployed_u9_upgrade_preserves_appointments_booking_keys_and_records(self):
        import asyncio
        from uuid import uuid4
        from alembic import command
        from alembic.script import ScriptDirectory
        from sqlalchemy.ext.asyncio import create_async_engine
        from tests.test_account_migrations import migration_config
        from app.core.config import settings

        request_key = uuid4()
        async with self.engine.begin() as connection:
            await connection.execute(text("DROP TABLE live_scribe_drafts"))
            await connection.execute(text("INSERT INTO appointment_booking_requests "
                "(patient_id, request_key, payload_hash, appointment_id) VALUES (:patient, :key, :hash, :appointment)"),
                {"patient": self.patient.id, "key": request_key, "hash": "a" * 64,
                 "appointment": self.appointment_id})
            before = {}
            for table in ("appointments", "appointment_booking_requests", "medical_records", "users"):
                before[table] = (await connection.execute(text(f'SELECT row_to_json(t)::text FROM "{table}" t ORDER BY row_to_json(t)::text'))).scalars().all()

        def run_upgrade():
            def schema_engine(url, **kwargs):
                return create_async_engine(url, **kwargs,
                    connect_args={"server_settings": {"search_path": self.schema}})
            with patch.object(settings, "DATABASE_URL", os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"]), patch(
                "sqlalchemy.ext.asyncio.create_async_engine", side_effect=schema_engine
            ):
                config = migration_config()
                command.stamp(config, "u9e0f1a2b3c4")
                command.upgrade(config, "head")

        await asyncio.to_thread(run_upgrade)
        async with self.engine.connect() as connection:
            self.assertEqual(await connection.scalar(text("SELECT version_num FROM alembic_version")),
                             ScriptDirectory.from_config(migration_config()).get_current_head())
            self.assertIsNotNone(await connection.scalar(text("SELECT to_regclass('live_scribe_drafts')")))
            for table, rows in before.items():
                self.assertEqual((await connection.execute(text(f'SELECT row_to_json(t)::text FROM "{table}" t ORDER BY row_to_json(t)::text'))).scalars().all(), rows)

    async def test_real_repository_preserves_locks_and_does_not_save_clinical_records(self):
        from datetime import datetime, timedelta, timezone
        from uuid import uuid4
        from app.models.appointment import Appointment
        from app.models.medical_record import MedicalRecord
        from app.models.webhook_outbox import WebhookOutbox
        from app.models.video_call_log import VideoCallLog
        from app.models.transcript_segment import TranscriptSegment
        from app.services.live_scribe_service import LiveScribeService, LiveScribeSessionManager
        from app.schemas.live_scribe import EditRequest
        from tests import live_scribe_fixtures as fixtures
        from tests import test_live_scribe_core as core
        now = datetime.now(timezone.utc)
        room_name = f"appointment-{self.appointment_id}-session-{uuid4().hex}"
        async with self.factory() as db:
            db.add(VideoCallLog(appointment_id=self.appointment_id, room_id=room_name, doctor_user_id=self.doctor.id,
                                started_at=now-timedelta(seconds=1), ended_at=now))
            db.add(TranscriptSegment(appointment_id=self.appointment_id, speaker="patient", text="Đau răng",
                                     start_ts=1.0, end_ts=2.0))
            await db.commit()
            before = (await db.scalar(select(func.count()).select_from(MedicalRecord)),
                      await db.scalar(select(func.count()).select_from(WebhookOutbox)),
                      await db.scalar(select(Appointment.status).where(Appointment.id == self.appointment_id)))
        manager = LiveScribeSessionManager(self.factory, fixtures.settings(), provider=core.FakeLLM(core.response(text="Đau răng")))
        self.addAsyncCleanup(manager.aclose)
        async with self.factory() as db:
            service = LiveScribeService(LiveScribeRepository(db), manager)
            await service.get(self.appointment_id, room_name, self.doctor)
            engine = manager._sessions[room_name].engine
            await engine.flush()
            await service.patch(self.appointment_id, EditRequest(room_name=room_name, operation="edit", field="trieu_chung",
                                value="Bác sĩ sửa", expected_version=engine.snapshot.version), self.doctor)
            await service.finalize(self.appointment_id, room_name, self.doctor)
            await engine.flush()
        async with self.factory() as db:
            row = await LiveScribeRepository(db).get(room_name)
            self.assertTrue(row.final)
            self.assertEqual(row.locked_fields, ["trieu_chung"])
            after = (await db.scalar(select(func.count()).select_from(MedicalRecord)),
                     await db.scalar(select(func.count()).select_from(WebhookOutbox)),
                     await db.scalar(select(Appointment.status).where(Appointment.id == self.appointment_id)))
        self.assertEqual(before, after)
