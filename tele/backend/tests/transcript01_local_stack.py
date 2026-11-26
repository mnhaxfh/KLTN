"""Opt-in local ingest server for real LiveKit/STT/HTTP/PostgreSQL verification.

This is not a deployment entry point or an authentication fixture. The normal
transcript routes keep their auth dependencies. /test/* exposes synthetic test
context/results only on the dedicated internal Docker network.
"""

from contextlib import asynccontextmanager
from datetime import datetime, timezone
import os
from uuid import uuid4

from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import app.models  # noqa: F401
from app.api import transcript
from app.db.database import Base
from app.db.session import get_db
from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor import ApprovalStatus, Doctor
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog
from app.repositories.transcript_repository import TranscriptRepository


database_url = os.environ["ACCOUNT_LOCK_TEST_DATABASE_URL"]
target = make_url(database_url)
if (os.getenv("TRANSCRIPT_E2E_ISOLATED") != "1"
        or target.host != "dentai-transcript01-postgres"
        or target.database != "transcript01"):
    raise RuntimeError("This fixture requires the dedicated TRANSCRIPT-01 test database")

schema = "transcript_e2e_" + uuid4().hex
engine = create_async_engine(database_url, connect_args={"server_settings": {"search_path": schema}})
sessions = async_sessionmaker(engine, expire_on_commit=False)
doctor_id, patient_id, appointment_id = uuid4(), uuid4(), uuid4()
room_name = f"appointment-{appointment_id}-session-{uuid4().hex}"


@asynccontextmanager
async def lifespan(app):
    async with engine.begin() as connection:
        await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
        await connection.run_sync(lambda sync: DoctorTimeSlot.__table__.c.status.type.create(sync, checkfirst=True))
        await connection.run_sync(Base.metadata.create_all)
    async with sessions() as db:
        db.add_all([User(id=actor, email=f"{actor}@example.test", hashed_password="synthetic",
                         role=role, identity_source="dentai", external_user_id=str(actor))
                    for actor, role in [(doctor_id, UserRole.doctor), (patient_id, UserRole.patient)]])
        await db.flush()
        db.add(Doctor(doctor_id=doctor_id, full_name="Synthetic doctor", approval_status=ApprovalStatus.approved))
        db.add(Patient(patient_id=patient_id, full_name="Synthetic patient"))
        await db.flush()
        db.add(Appointment(id=appointment_id, patient_id=patient_id, doctor_id=doctor_id,
                           scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed))
        await db.flush()
        db.add(VideoCallLog(appointment_id=appointment_id, room_id=room_name,
                           doctor_user_id=doctor_id, patient_user_id=patient_id,
                           started_at=datetime.now(timezone.utc)))
        await db.commit()
    try:
        yield
    finally:
        async with engine.begin() as connection:
            await connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        await engine.dispose()


app = FastAPI(lifespan=lifespan)
app.include_router(transcript.router, prefix="/api/v1")


async def isolated_db():
    async with sessions() as db:
        yield db


app.dependency_overrides[get_db] = isolated_db


@app.get("/test/context")
async def context():
    return {"room_name": room_name, "doctor_id": str(doctor_id), "patient_id": str(patient_id)}


@app.get("/test/results")
async def results():
    async with sessions() as db:
        rows = await TranscriptRepository(db).list_by_appointment(appointment_id)
        return [{"id": str(row.id), "speaker": row.speaker, "text": row.text,
                 "start_ts": row.start_ts, "end_ts": row.end_ts} for row in rows]


@app.get("/test/gaps")
async def gaps():
    from sqlalchemy import select
    from app.models.transcript_gap import TranscriptGap
    from app.schemas.transcript import TranscriptGapOut
    async with sessions() as db:
        rows = (await db.scalars(select(TranscriptGap).order_by(TranscriptGap.start_ts))).all()
        return [TranscriptGapOut.model_validate(row).model_dump(mode='json') for row in rows]
