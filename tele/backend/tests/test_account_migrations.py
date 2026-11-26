"""Exercise the real Alembic upgrade on isolated legacy PostgreSQL schemas."""
import asyncio
import os
from pathlib import Path
import unittest
from unittest.mock import patch
from uuid import uuid4

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings


def migration_config():
    backend = Path(__file__).resolve().parents[1]
    # DDL được kiểm trong cùng tiến trình unittest, khác với CLI production.
    # Không để fileConfig(alembic.ini) tắt logger của các test chạy sau.
    config = Config()
    config.set_main_option("script_location", str(backend / "alembic"))
    return config


class AccountMigrationGraphTests(unittest.TestCase):
    def test_pdf_and_account_security_have_one_head(self):
        graph = ScriptDirectory.from_config(migration_config())
        self.assertEqual(len(graph.get_heads()), 1)
        self.assertIsNotNone(graph.get_revision("i7e8f9a0b1c2"))


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires test PostgreSQL")
class AccountMigrationPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = "account_migration_test_" + uuid4().hex
        self.url = os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"]
        self.connect_args = {"server_settings": {"search_path": self.schema}}
        self.engine = create_async_engine(self.url, poolclass=NullPool, connect_args=self.connect_args)
        self.addAsyncCleanup(self.engine.dispose)
        async with self.engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
        self.addAsyncCleanup(self.drop_schema)

    async def drop_schema(self):
        async with self.engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))

    async def migrate_to(self, revision):
        # env.py opens its own async engine/loop. Route it to this test's schema.
        def run_upgrade():
            def schema_engine(url, **kwargs):
                return create_async_engine(url, **kwargs, connect_args=self.connect_args)

            with patch.object(settings, "DATABASE_URL", self.url), patch(
                "sqlalchemy.ext.asyncio.create_async_engine", side_effect=schema_engine
            ):
                command.upgrade(migration_config(), revision)

        await asyncio.to_thread(run_upgrade)

    async def upgrade_baseline(self, revision, has_pdf=False, has_security=False):
        await self.migrate_to(revision)
        user_id, record_id = uuid4(), uuid4()
        async with self.engine.begin() as conn:
            await conn.execute(text("INSERT INTO users (id, email, hashed_password, role, is_active) "
                                    "VALUES (:id, :email, 'test', 'patient', false)"),
                               {"id": user_id, "email": f"{user_id}@test.invalid"})
            if has_security:
                await conn.execute(text("UPDATE users SET security_version = 3 WHERE id = :id"), {"id": user_id})
            await conn.execute(text("INSERT INTO patients (patient_id, full_name) VALUES (:id, 'Migration patient')"),
                               {"id": user_id})
            await conn.execute(text("INSERT INTO medical_records (id, patient_id) VALUES (:id, :patient)"),
                               {"id": record_id, "patient": user_id})
            if has_pdf:
                await conn.execute(text("UPDATE medical_records SET pdf_url = :pdf WHERE id = :id"),
                                   {"id": record_id, "pdf": "medical-pdfs/existing.pdf"})

        await self.migrate_to("head")
        async with self.engine.connect() as conn:
            versions = (await conn.execute(text("SELECT version_num FROM alembic_version"))).scalars().all()
            expected_head = ScriptDirectory.from_config(migration_config()).get_current_head()
            self.assertEqual(versions, [expected_head])
            for table in ("system_audit_logs", "livekit_events", "webhook_outbox", "sync_checkpoints",
                          "live_scribe_drafts", "transcript_gaps"):
                self.assertIsNotNone(await conn.scalar(text("SELECT to_regclass(:table)"), {"table": table}))
            call_columns = (await conn.execute(text("""
                SELECT column_name, is_nullable FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'video_call_logs'
                  AND column_name IN ('doctor_login_session_id', 'patient_login_session_id')
            """))).all()
            self.assertCountEqual(call_columns, [("doctor_login_session_id", "YES"), ("patient_login_session_id", "YES")])
            row = (await conn.execute(text("SELECT is_active, security_version FROM users WHERE id=:id"),
                                      {"id": user_id})).one()
            self.assertFalse(row.is_active)
            self.assertEqual(row.security_version, 3 if has_security else 0)
            record = (await conn.execute(text("SELECT patient_id, pdf_url, pdf_source_version "
                                              "FROM medical_records WHERE id=:id"), {"id": record_id})).one()
            self.assertEqual(record, (user_id, "medical-pdfs/existing.pdf" if has_pdf else None, None))
            self.assertEqual((await conn.execute(text("SELECT count(*) FROM dentai_account_states"))).scalar_one(), 0)

    async def test_deployed_pdf_schema_preserves_pdf_and_locked_user(self):
        await self.upgrade_baseline("c4d5e6f7a8b9", has_pdf=True)

    async def test_account_security_branch_gains_pdf_without_resetting_version(self):
        await self.upgrade_baseline("h6d7e8f9a0b1", has_security=True)

    async def test_common_legacy_schema_applies_both_branches(self):
        await self.upgrade_baseline("f4b5c6d7e8f9")

    async def test_current_deployed_schema_gains_durable_sync(self):
        await self.upgrade_baseline("i7e8f9a0b1c2", has_pdf=True, has_security=True)
