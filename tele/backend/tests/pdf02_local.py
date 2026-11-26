"""Run the opt-in, disposable PDF-02 HTTP stack; never read a project .env.

From tele/backend: python -m tests.pdf02_local
Requires the dedicated PostgreSQL/MinIO ports documented in pdf-02-unified-report.md.
Generated actor credentials stay in the ignored .production-smoke directory.
"""
import asyncio
import os
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[3]
    os.environ.update({
        "PDF_LOCAL_PROFILE": "pdf02", "PDF02_WITH_AI": "true",
        "PDF02_CONFIG": str(root / ".production-smoke/pdf02/config.json"),
        "DATABASE_URL": "postgresql+asyncpg://pdf02:pdf02-test-only@127.0.0.1:55441/pdf02",
        "SECRET_KEY": "pdf02-synthetic-test-signing-key-never-production",
        "MINIO_ENDPOINT": "127.0.0.1:19020", "MINIO_ACCESS_KEY": "pdf02test",
        "MINIO_SECRET_KEY": "pdf02-test-only-secret", "MINIO_BUCKET_MEDICAL_PDFS": "medical-pdfs",
        "LIVEKIT_API_KEY": "pdf02", "LIVEKIT_API_SECRET": "pdf02-synthetic-unused-key",
        "INTERNAL_API_SECRET": "pdf02-synthetic", "TELEMEDICINE_SERVICE_TOKEN": "pdf02-synthetic-service",
        "TELEMEDICINE_WEBHOOK_SECRET": "pdf02-synthetic-webhook", "DENTAI_API_BASE_URL": "http://127.0.0.1:18191",
        "UNIFIED_SESSIONS_ENABLED": "false", "UNIFIED_SESSIONS_REQUIRED": "true",
        "LIVE_SCRIBE_ENABLED": "false", "LLM_FALLBACK_ENABLED": "false",
        "AWS_EC2_METADATA_DISABLED": "true", "DEBUG": "false", "TELE_LOCAL_AUTH_ENABLED": "true",
        "APP_ENV": "development", "CORS_ORIGINS": "http://127.0.0.1:3181,http://127.0.0.1:3182",
    })
    from pydantic_settings import BaseSettings
    original_init = BaseSettings.__init__

    def without_dotenv(self, *args, **kwargs):
        kwargs["_env_file"] = None
        original_init(self, *args, **kwargs)

    BaseSettings.__init__ = without_dotenv
    from tests.pdf01_local_stack import app, require_disposable_environment
    from app.db.database import engine, Base
    from app.models.doctor_time_slot import DoctorTimeSlot
    from app import models  # noqa: F401 - register all tables before create_all

    require_disposable_environment()

    async def tables():
        async with engine.begin() as connection:
            await connection.run_sync(lambda c: DoctorTimeSlot.__table__.c.status.type.create(c, checkfirst=True))
            await connection.run_sync(Base.metadata.create_all)
        await engine.dispose()

    asyncio.run(tables())
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=18191, log_level="warning")


if __name__ == "__main__":
    main()
