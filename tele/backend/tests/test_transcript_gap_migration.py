"""Diễn tập migration trên database tạm, giữ dữ liệu lâm sàng cũ."""
import asyncio
import os
from pathlib import Path
import re
import subprocess
import sys
import unittest
from uuid import uuid4
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import select, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
import asyncpg
from app.models.user import User, UserRole
from app.models.patient import Patient
from app.models.medical_record import MedicalRecord


def migration_heads():
    backend_dir = Path(__file__).resolve().parents[1]
    config = Config(str(backend_dir / 'alembic.ini'))
    config.set_main_option('script_location', str(backend_dir / 'alembic'))
    return ScriptDirectory.from_config(config).get_heads()


class ReleaseMigrationGraphTests(unittest.TestCase):
    def test_release_has_one_head(self):
        self.assertEqual(len(migration_heads()), 1)


@unittest.skipUnless(os.getenv('ACCOUNT_LOCK_TEST_DATABASE_URL'), 'Requires isolated PostgreSQL')
class TranscriptGapMigrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_upgrade_downgrade_reupgrade_preserves_legacy_record(self):
        await self.check_upgrade('w1a2b3c4d5e6', round_trip=True)

    async def test_upgrade_from_either_branch_or_both_heads_preserves_records(self):
        for starting_revision in ('x2b3c4d5e6f7', 'y3c4d5e6f7a8', 'heads', 'z4c5d6e7f8a9'):
            with self.subTest(starting_revision=starting_revision):
                await self.check_upgrade(starting_revision)

    async def check_upgrade(self, starting_revision, *, round_trip=False):
        url = make_url(os.environ['ACCOUNT_LOCK_TEST_DATABASE_URL'])
        name = 'pr151_migration_' + uuid4().hex
        self.assertRegex(name, r'^pr151_migration_[a-f0-9]{32}$')
        admin = await asyncpg.connect(host=url.host, port=url.port or 5432,
            user=url.username, password=url.password, database=url.database)
        await admin.execute(f'CREATE DATABASE "{name}"')
        env = {**os.environ, 'DATABASE_URL': url.set(database=name).render_as_string(hide_password=False)}
        async def migrate(target, command='upgrade'):
            def run():
                result = subprocess.run([sys.executable, '-B', '-m', 'alembic', command, target],
                    env=env, capture_output=True, text=True, timeout=120)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            await asyncio.to_thread(run)
        engine = create_async_engine(env['DATABASE_URL'])
        try:
            await migrate('w1a2b3c4d5e6')
            factory = async_sessionmaker(engine, expire_on_commit=False)
            patient_id, record_id = uuid4(), uuid4()
            async with factory() as db:
                db.add(User(id=patient_id, email=f'{patient_id}@example.test', role=UserRole.patient, hashed_password='synthetic'))
                await db.flush()
                # Chỉ tạo fixture bằng các cột có mặt tại revision đang kiểm thử.
                await db.execute(text(
                    'INSERT INTO patients (patient_id, full_name) VALUES (:id, :full_name)'
                ), {'id': patient_id, 'full_name': 'Kiểm thử migration'})
                await db.execute(text(
                    'INSERT INTO medical_records (id, patient_id, doctor_diagnosis, pdf_url) '
                    'VALUES (:id, :patient_id, :diagnosis, :pdf_url)'
                ), {
                    'id': record_id, 'patient_id': patient_id,
                    'diagnosis': 'Kết luận giả được giữ nguyên',
                    'pdf_url': 's3://synthetic/legacy.pdf',
                })
                await db.commit()
            if starting_revision != 'w1a2b3c4d5e6':
                # Giữ đúng trạng thái đã áp dụng hai nhánh nhưng chưa merge revision.
                if starting_revision == 'heads':
                    await migrate('x2b3c4d5e6f7')
                    await migrate('y3c4d5e6f7a8')
                else:
                    await migrate(starting_revision)
            has_pdf_version = starting_revision in ('x2b3c4d5e6f7', 'heads', 'z4c5d6e7f8a9')
            if has_pdf_version:
                async with factory() as db:
                    await db.execute(text(
                        'UPDATE medical_records SET report_revision = 17, '
                        'pdf_source_version = :version WHERE id = :id'
                    ), {'version': 'synthetic-existing-version', 'id': record_id})
                    await db.commit()
            await migrate('head')
            if round_trip:
                await migrate('w1a2b3c4d5e6', 'downgrade')
                async with factory() as db:
                    legacy = (await db.execute(text(
                        'SELECT doctor_diagnosis, pdf_url FROM medical_records WHERE id = :id'
                    ), {'id': record_id})).one()
                    self.assertEqual(tuple(legacy), ('Kết luận giả được giữ nguyên', 's3://synthetic/legacy.pdf'))
                await migrate('head')
            async with factory() as db:
                record = await db.scalar(select(MedicalRecord).where(MedicalRecord.id == record_id))
                self.assertEqual(record.doctor_diagnosis, 'Kết luận giả được giữ nguyên')
                self.assertEqual(record.pdf_url, 's3://synthetic/legacy.pdf')
                self.assertEqual(record.report_revision, 17 if has_pdf_version else 0)
                self.assertEqual(record.pdf_source_version, 'synthetic-existing-version' if has_pdf_version else None)
                patient = await db.get(Patient, patient_id)
                self.assertEqual(patient.full_name, 'Kiểm thử migration')
                self.assertIsNone(patient.dentai_legacy_report_name)
                self.assertEqual(set((await db.scalars(text('SELECT version_num FROM alembic_version'))).all()), set(migration_heads()))
                self.assertIsNotNone(await db.scalar(text("SELECT to_regclass('public.transcript_gaps')")))
        finally:
            await engine.dispose()
            if re.fullmatch(r'pr151_migration_[a-f0-9]{32}', name):
                await admin.execute(f'DROP DATABASE "{name}" WITH (FORCE)')
            await admin.close()
