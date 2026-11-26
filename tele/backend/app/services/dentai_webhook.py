"""Transactional producer. Delivery belongs exclusively to the outbox worker."""
import hashlib
import hmac
import json
import uuid
from datetime import datetime, timezone
from sqlalchemy import select
from app.core.config import settings
from app.models.appointment import Appointment
from app.models.user import User
from app.models.medical_record import MedicalRecord
from app.models.webhook_outbox import WebhookOutbox

APPOINTMENT_FIELDS = ("appointment_id", "patient_external_id", "doctor_external_id", "status", "scheduled_at", "duration_minutes", "reason")
CONSULTATION_FIELDS = ("appointment_id", "consultation_id", "status", "completed_at", "summary", "prescription", "report_id", "report_version")


def fingerprint(data, consultation=False):
    values = {key: data.get(key) for key in (CONSULTATION_FIELDS if consultation else APPOINTMENT_FIELDS)}
    for key in ("scheduled_at", "completed_at"):
        if values.get(key):
            values[key] = datetime.fromisoformat(values[key].replace("Z", "+00:00")).astimezone(timezone.utc).isoformat()
    return hashlib.sha256(json.dumps(values, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


class DentAIWebhookService:
    def __init__(self, base_url=None, webhook_secret=None):
        self.base_url = (base_url or settings.DENTAI_API_BASE_URL).rstrip("/")
        self.webhook_secret = webhook_secret or settings.TELEMEDICINE_WEBHOOK_SECRET

    def compute_signature(self, timestamp, raw_body_bytes):
        return "sha256=" + hmac.new(self.webhook_secret.encode(), timestamp.encode() + b"." + raw_body_bytes, hashlib.sha256).hexdigest()

    async def applicable(self, appointment, db):
        users = [await db.get(User, appointment.patient_id), await db.get(User, appointment.doctor_id)]
        return all(user and user.identity_source == "dentai" and user.external_user_id for user in users)

    async def enqueue(self, event_type, appointment, data, db):
        # Existing appointments must be locked BEFORE reading/mutating them.
        appointment.sync_sequence = (appointment.sync_sequence or 0) + 1
        await db.flush()
        now = datetime.now(timezone.utc)
        event_id = "evt_" + uuid.uuid4().hex
        body = json.dumps({"event_id": event_id, "type": event_type, "sequence": appointment.sync_sequence,
                           "occurred_at": now.isoformat(), "data": data}, ensure_ascii=False,
                          separators=(",", ":"), sort_keys=True)
        event = WebhookOutbox(event_id=event_id, event_type=event_type, appointment_id=appointment.id,
                              sequence=appointment.sync_sequence, raw_body=body,
                              payload_hash=hashlib.sha256(body.encode()).hexdigest(), occurred_at=now,
                              status="pending" if await self.applicable(appointment, db) else "not_applicable")
        db.add(event)
        await db.flush()
        return event

    async def emit_appointment_created(self, appointment, db):
        return await self.enqueue("appointment.created", appointment, await self._build_appointment_data(appointment, db), db)

    async def emit_appointment_updated(self, appointment, db, *, notification_source=None):
        data = await self._build_appointment_data(appointment, db)
        if notification_source == "tele":
            # Cùng giao dịch đã lưu hộp thư Tele; projection không tạo bản báo thứ hai.
            data["notification_source"] = "tele"
        return await self.enqueue("appointment.updated", appointment, data, db)

    async def emit_consultation_completed(self, appointment, record, db, snapshot=False):
        if not record.doctor_id or not (record.doctor_diagnosis or "").strip():
            return None
        # SELECT khóa lịch có thể autoflush PDF và expire updated_at do DB sinh.
        # Nạp cột bằng async trước khi dùng mốc của bệnh án cũ chưa có timestamp tư vấn.
        await db.refresh(record, attribute_names=["updated_at"])
        record.consultation_completed_at = record.consultation_completed_at or record.updated_at or datetime.now(timezone.utc)
        record.consultation_updated_at = record.consultation_updated_at or record.updated_at or record.consultation_completed_at
        await db.flush()
        return await self.enqueue("consultation.snapshot" if snapshot else "consultation.completed",
                                  appointment, self.consultation_data(appointment, record), db)

    def consultation_data(self, appointment, record):
        return {"appointment_id": str(appointment.id), "consultation_id": str(record.id), "status": "completed",
                "completed_at": (record.consultation_completed_at or record.updated_at).isoformat(),
                "updated_at": (record.consultation_updated_at or record.updated_at).isoformat(),
                "summary": record.doctor_diagnosis or "", "prescription": record.prescription or "",
                "report_id": str(record.id), "report_version": hashlib.sha256((record.pdf_url or "").encode()).hexdigest(),
                "report_download_url": "", "report_expires_at": None}

    async def _build_appointment_data(self, appointment, db):
        patient = await db.get(User, appointment.patient_id)
        doctor = await db.get(User, appointment.doctor_id)
        context = appointment.sync_context
        if not context:
            # Only use references explicitly persisted in a linked source
            # record. Multiple candidates require operator resolution.
            records = (await db.execute(select(MedicalRecord).where(MedicalRecord.appointment_id == appointment.id,
                       MedicalRecord.source == "dentai", MedicalRecord.deleted_at.is_(None)))).scalars()
            refs = {(image["case_ref"], image["image_ref"]) for record in records
                    for image in (record.ai_result_metadata or {}).get("images", [])
                    if image.get("case_ref") and image.get("image_ref")}
            if len(refs) == 1:
                case_ref, image_ref = refs.pop()
                context = {"case_ref": case_ref, "image_ref": image_ref}
        return {"appointment_id": str(appointment.id),
                "patient_external_id": patient.external_user_id or f"tele_user_{appointment.patient_id}",
                "doctor_external_id": doctor.external_user_id or f"tele_user_{appointment.doctor_id}",
                "status": getattr(appointment.status, "value", appointment.status),
                "scheduled_at": appointment.scheduled_at.isoformat(), "duration_minutes": appointment.duration_minutes or 30,
                "reason": (appointment.reason or "").strip(),
                "updated_at": (appointment.updated_at or appointment.created_at).isoformat(),
                "context_ref": context}


async def lock_appointment(db, appointment_id):
    return (await db.execute(select(Appointment).where(Appointment.id == appointment_id)
                             .with_for_update().execution_options(populate_existing=True))).scalar_one_or_none()


async def sync_record_edit(db, record, *, snapshot=False):
    """Sync a saved clinical result, silently for PDF-only changes."""
    if record.appointment_id:
        appointment = await lock_appointment(db, record.appointment_id)
        if appointment and getattr(appointment.status, "value", appointment.status) == "completed":
            if not snapshot:
                record.consultation_updated_at = datetime.now(timezone.utc)
            await DentAIWebhookService().emit_consultation_completed(appointment, record, db, snapshot=snapshot)
