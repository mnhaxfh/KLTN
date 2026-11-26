"""Opt-in PDF-01 local HTTP harness: real routers/DB/storage, synthetic identity upstream.

Defaults to the disposable pdf01 database and PDF01_CONFIG output path.
PDF_LOCAL_PROFILE=pdf02 selects the separate PDF-02 ports and PDF02_CONFIG.
No dependency override, session-check bypass, background worker or production endpoint.
"""
import asyncio
import json
import logging
import os
import struct
import zlib
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from sqlalchemy.engine import make_url
from jose import jwt

from app.core.config import settings
from app.core.security import create_access_token
from app.db.database import AsyncSessionLocal
from app.models.user import User, UserRole
from app.models.patient import Patient
from app.models.doctor import Doctor, ApprovalStatus
from app.models.appointment import Appointment, AppointmentStatus
from app.models.medical_record import MedicalRecord
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.doctor_service import DoctorService
from app.api import auth, medical_record, doctor, media, patient, appointment, notification, browser_sessions

OLD = "E2E KET LUAN HIEN TAI - DU LIEU GIA."
FINAL = "KET LUAN KIEM THU - DU LIEU GIA."
SESSIONS = {}
ACCOUNTS = {}
AI_CONTEXTS = {}
AI_IMAGES = {}
PROFILE = os.environ.get("PDF_LOCAL_PROFILE", "pdf01")
if PROFILE not in ("pdf01", "pdf02"):
    raise RuntimeError("Only the disposable PDF-01/PDF-02 profiles are supported")
DB_PORT, MINIO_PORT, API_PORT = (55441, 19020, 18191) if PROFILE == "pdf02" else (55431, 19010, 18091)
API_ORIGIN = f"http://127.0.0.1:{API_PORT}"


def require_disposable_environment():
    url = make_url(settings.DATABASE_URL)
    if url.host not in ("127.0.0.1", "localhost") or url.port != DB_PORT or url.database != PROFILE:
        raise RuntimeError(f"PDF harness requires its disposable localhost:{DB_PORT}/{PROFILE} database")
    if settings.MINIO_ENDPOINT != f"127.0.0.1:{MINIO_PORT}" or not settings.UNIFIED_SESSIONS_REQUIRED:
        raise RuntimeError("PDF-01 requires private local MinIO and REQUIRED enabled")
    if settings.DENTAI_API_BASE_URL.rstrip("/") != API_ORIGIN:
        raise RuntimeError("Only the synthetic identity upstream in this harness is allowed")


@asynccontextmanager
async def lifespan(_app):
    require_disposable_environment()
    logging.getLogger().setLevel(logging.WARNING)
    config = {"old": OLD, "final": FINAL, "api": API_ORIGIN + "/api/v1",
              "doctorUrl": "http://127.0.0.1:3181", "patientUrl": "http://127.0.0.1:3182"}
    async with AsyncSessionLocal() as db:
        actors = {}
        for role, suffix in [(UserRole.doctor, "doctor"), (UserRole.patient, "patient"), (UserRole.patient, "foreign")]:
            user_id, sid = uuid4(), uuid4()
            external = PROFILE + "-" + suffix + "-" + uuid4().hex
            user = User(id=user_id, email=external + "@test.invalid", role=role,
                hashed_password="not-a-login-password", identity_source="dentai", external_user_id=external)
            db.add(user)
            await db.flush()
            label = "PDF-02" if PROFILE == "pdf02" else "PDF-01"
            name = f"Bác sĩ kiểm thử {label}" if role == UserRole.doctor else f"Bệnh nhân dữ liệu giả {label}"
            if role == UserRole.doctor:
                db.add(Doctor(doctor_id=user_id, full_name=name, approval_status=ApprovalStatus.approved))
            else:
                db.add(Patient(patient_id=user_id, full_name=name, date_of_birth=date(1990, 1, 1), gender="female"))
            token = create_access_token(str(user_id), role.value, session_id=str(sid))
            expires = datetime.fromtimestamp(jwt.get_unverified_claims(token)["exp"], timezone.utc).isoformat()
            ACCOUNTS[external] = {"external_user_id": external, "version": 0, "active": True, "role": role.value}
            SESSIONS[str(sid)] = {"session_id": str(sid), "external_user_id": external,
                "security_version": 0, "role": role.value, "expires_at": expires}
            actors[suffix] = {"id": str(user_id), "role": role.value, "full_name": name,
                "approval_status": "approved" if role == UserRole.doctor else None,
                "email": user.email, "token": token}
        await db.flush()
        appt = Appointment(id=uuid4(), patient_id=UUID(actors["patient"]["id"]), doctor_id=UUID(actors["doctor"]["id"]),
            scheduled_at=datetime.now(timezone.utc), status=AppointmentStatus.confirmed,
            reason="Kiểm thử đồng bộ PDF bằng dữ liệu giả")
        db.add(appt)
        await db.commit()
        record = await DoctorService(AppointmentRepository(db), None, MedicalRecordRepository(db)).diagnose(
            appt.doctor_id, appt.id, OLD, None)
        if os.environ.get(PROFILE.upper() + "_WITH_AI") == "true":
            pair = {"case_ref": "synthetic-case-" + uuid4().hex, "image_ref": "synthetic-image-" + uuid4().hex}
            wrong = {"case_ref": "synthetic-other-" + uuid4().hex, "image_ref": "synthetic-other-image-" + uuid4().hex}
            old_appt = Appointment(id=uuid4(), patient_id=appt.patient_id, doctor_id=appt.doctor_id,
                scheduled_at=appt.scheduled_at - timedelta(days=1), status=AppointmentStatus.completed)
            db.add(old_appt)
            await db.flush()
            source = MedicalRecord(patient_id=appt.patient_id, doctor_id=appt.doctor_id,
                appointment_id=old_appt.id, source="dentai", dental_case_id=uuid4().int % 2000000000,
                doctor_diagnosis="PRIOR RESULT - SYNTHETIC", ai_diagnosis_text="Aggregate includes other images",
                ai_result_metadata={"images": [{**wrong, "caption": "OTHER IMAGE - MUST NOT APPEAR"},
                    {**pair, "caption": "AI SELECTED - SYNTHETIC", "detections": [{"tooth_fdi": "11", "mgi_level": 2}]}]})
            db.add(source)
            appt.sync_context = pair
            await db.commit()
            external = next(key for key, value in ACCOUNTS.items() if value["role"] == "patient" and key.startswith(PROFILE + "-patient-"))
            AI_IMAGES[pair["image_ref"]] = external
            AI_CONTEXTS[str(appt.id)] = {"appointment_id": str(appt.id), "patient_external_id": external,
                "ai_result": {"case_id": pair["case_ref"], "image_id": pair["image_ref"],
                    "summary": "AI SELECTED - SYNTHETIC", "assets": [{"asset_id": pair["image_ref"],
                        "kind": "annotated_image", "download_ticket_endpoint": "/synthetic"}]}}
            config.update({"aiExpected": "AI SELECTED - SYNTHETIC", "priorRecordId": str(source.id)})
        config.update({"recordId": str(record.id), "appointmentId": str(appt.id), **actors})
    target = Path(os.environ[PROFILE.upper() + "_CONFIG"]).resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(config, ensure_ascii=False), encoding="utf-8")
    yield


app = FastAPI(lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://127.0.0.1:3181", "http://127.0.0.1:3182"],
    allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
for router in (auth.router, medical_record.router, doctor.router, media.router, patient.router,
               appointment.router, notification.router, browser_sessions.router):
    app.include_router(router, prefix="/api/v1")


def service_credential(request):
    if request.headers.get("authorization") != "Bearer " + settings.TELEMEDICINE_SERVICE_TOKEN:
        raise HTTPException(403, "Synthetic service credential required")


@app.post("/api/v1/integrations/telemedicine/sessions/{operation}/")
async def session_state(operation: str, request: Request):
    service_credential(request)
    body = await request.json()
    state = SESSIONS.get(body.get("session_id"))
    if operation not in ("state", "activity") or not state or any(
        body.get(key) != state[key] for key in ("external_user_id", "security_version", "role")):
        raise HTTPException(401, {"code": "session_revoked"})
    return {**state, "server_time": datetime.now(timezone.utc).isoformat()}


@app.get("/api/v1/integrations/telemedicine/accounts/{external}/state/")
async def account_state(external: str, request: Request):
    service_credential(request)
    if external not in ACCOUNTS:
        raise HTTPException(404)
    return ACCOUNTS[external]


@app.post("/api/v1/integrations/telemedicine/notifications/")
async def shared_notifications(request: Request):
    return {"items": [], "unread_count": 0}


@app.get(f"/_{PROFILE}/ready")
async def ready():
    return {"synthetic": True, "required": settings.UNIFIED_SESSIONS_REQUIRED}


def synthetic_png():
    # Generate the test image in memory; no patient fixture or binary file.
    def chunk(name, body):
        return struct.pack(">I", len(body)) + name + body + struct.pack(">I", zlib.crc32(name + body))
    rows = b"".join(b"\x00" + b"".join(bytes((20, 90, 160) if (x // 30 + y // 30) % 2 else (220, 240, 250))
        for x in range(300)) for y in range(120))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 300, 120, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


@app.get("/api/v1/integrations/telemedicine/appointments/{appointment_id}/clinical-context")
async def synthetic_context(appointment_id: str, request: Request):
    service_credential(request)
    if request.headers.get("x-telemedicine-appointment-id") != appointment_id:
        raise HTTPException(403)
    return AI_CONTEXTS.get(appointment_id, {"appointment_id": appointment_id, "ai_result": None})


@app.get("/api/v1/integrations/telemedicine/patients/{external}/images/{image_ref}")
async def synthetic_image(external: str, image_ref: str, request: Request):
    service_credential(request)
    if AI_IMAGES.get(image_ref) != external:
        raise HTTPException(404)
    return Response(synthetic_png(), media_type="image/png")


@app.post("/api/v1/integrations/telemedicine/files/{asset_id}/download-ticket")
async def synthetic_ticket(asset_id: str, request: Request):
    service_credential(request)
    if asset_id not in AI_IMAGES:
        raise HTTPException(404)
    return {"download_url": API_ORIGIN + "/api/v1/integrations/telemedicine/files/download/" + asset_id}


@app.get("/api/v1/integrations/telemedicine/files/download/{asset_id}")
async def synthetic_asset(asset_id: str):
    if asset_id not in AI_IMAGES:
        raise HTTPException(404)
    return Response(synthetic_png(), media_type="image/png")
