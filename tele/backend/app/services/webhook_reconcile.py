"""Bounded reconciliation. Dry-run is the operational default."""
import json
import hashlib
import uuid
from datetime import datetime, timedelta, timezone
import httpx
from sqlalchemy import select, func, update
from app.core.config import settings
from app.db.database import AsyncSessionLocal
from app.models.appointment import Appointment
from app.models.medical_record import MedicalRecord
from app.models.webhook_outbox import WebhookOutbox, SyncCheckpoint
from app.services.dentai_webhook import DentAIWebhookService, fingerprint, lock_appointment
from app.services.appointment_metadata import reconcile_metadata


async def manifest(ids, client=None):
    own_client = client is None
    client = client or httpx.AsyncClient(timeout=settings.WEBHOOK_HTTP_TIMEOUT_SECONDS, follow_redirects=False)
    try:
        response = await client.post(settings.DENTAI_API_BASE_URL.rstrip("/") + "/api/v1/integrations/telemedicine/sync/manifest",
            json={"appointment_ids": ids}, headers={"Authorization": "Bearer " + settings.TELEMEDICINE_SERVICE_TOKEN,
                                                  "X-Request-ID": str(uuid.uuid4())})
        if response.status_code != 200:
            raise RuntimeError(f"manifest_http_{response.status_code}")
        body = response.json()
        if not isinstance(body, dict) or not isinstance(body.get("appointments"), dict):
            raise RuntimeError("manifest_invalid")
        return body["appointments"]
    finally:
        if own_client:
            await client.aclose()


async def reconcile_batch(apply=False, name="manual", limit=50, factory=AsyncSessionLocal, client=None, reset=False):
    if not 1 <= limit <= 100:
        raise ValueError("batch must be between 1 and 100")
    service = DentAIWebhookService()
    async with factory() as db:
        checkpoint = await db.get(SyncCheckpoint, name)
        cursor = None if reset or not checkpoint else checkpoint.cursor
        query = select(Appointment.id).order_by(Appointment.id).limit(limit)
        if cursor:
            query = query.where(Appointment.id > cursor)
        ids = list((await db.execute(query)).scalars())
    if not ids:
        if apply:
            async with factory() as db:
                checkpoint = await db.get(SyncCheckpoint, name)
                if checkpoint:
                    checkpoint.cursor = None
                    await db.commit()
        return {"scanned": 0, "differences": 0, "unresolved": [], "more": False}
    remote = await manifest([str(value) for value in ids], client)
    report = {"scanned": len(ids), "differences": 0, "metadata_changes": 0, "unresolved": [], "queued": 0, "busy": 0, "more": len(ids) == limit}
    async with factory() as db:
        # Serialize applying a named checkpoint, and reject competing/stale
        # batches. A preview deliberately doesn't create/change a checkpoint.
        if apply:
            from sqlalchemy.dialects.postgresql import insert
            await db.execute(insert(SyncCheckpoint).values(name=name).on_conflict_do_nothing())
            checkpoint = (await db.execute(select(SyncCheckpoint).where(SyncCheckpoint.name == name).with_for_update())).scalar_one()
            if not reset and checkpoint.cursor != cursor:
                raise RuntimeError("checkpoint_changed; retry batch")
        for appointment_id in ids:
            appointment = await lock_appointment(db, appointment_id)
            if not appointment or not await service.applicable(appointment, db):
                report["unresolved"].append({"appointment_id": str(appointment_id), "code": "identity_not_applicable"})
                continue
            data = await service._build_appointment_data(appointment, db)
            records = list((await db.execute(select(MedicalRecord).where(MedicalRecord.appointment_id == appointment_id,
                MedicalRecord.deleted_at.is_(None), MedicalRecord.doctor_id.is_not(None),
                MedicalRecord.doctor_diagnosis.is_not(None)))).scalars())
            records = [record for record in records if (record.doctor_diagnosis or "").strip()]
            if len(records) > 1:
                report["unresolved"].append({"appointment_id": str(appointment_id), "code": "ambiguous_consultation"})
                continue
            record = records[0] if records and getattr(appointment.status, "value", appointment.status) == "completed" else None
            other = remote.get(str(appointment_id), {})
            if not isinstance(other, dict):
                raise RuntimeError("manifest_invalid")
            if other.get("sequence", 0) > (appointment.sync_sequence or 0):
                report["unresolved"].append({"appointment_id": str(appointment_id), "code": "remote_version_ahead"})
                report["differences"] += 1
                continue
            context_hash = hashlib.sha256(json.dumps(data.get("context_ref"), sort_keys=True, separators=(",", ":")).encode()).hexdigest()
            mismatch = other.get("appointment_hash") != fingerprint(data) or bool(data.get("context_ref") and other.get("context_hash") != context_hash)
            result_mismatch = bool(record and other.get("consultation_hash") != fingerprint(service.consultation_data(appointment, record), True))
            if mismatch or result_mismatch:
                report["differences"] += 1
            context_required = (await db.execute(select(MedicalRecord.id).where(MedicalRecord.appointment_id == appointment_id,
                                MedicalRecord.source == "dentai").limit(1))).first()
            if context_required and not data.get("context_ref") and not other.get("context_present"):
                report["unresolved"].append({"appointment_id": str(appointment_id), "code": "historical_context_requires_reference"})
            outstanding = (await db.execute(select(WebhookOutbox.event_id).where(WebhookOutbox.appointment_id == appointment_id,
                            WebhookOutbox.status.notin_(("delivered", "not_applicable", "superseded"))).limit(1))).first()
            if outstanding:
                report["busy"] += 1
                continue
            changes, metadata_error = await reconcile_metadata(appointment, data, other, db, apply)
            if metadata_error:
                report["unresolved"].append({"appointment_id": str(appointment_id), "code": metadata_error})
                continue
            report["metadata_changes"] += changes
            if changes and not (mismatch or result_mismatch):
                report["differences"] += 1
            if apply and mismatch:
                await service.enqueue("appointment.snapshot", appointment, data, db)
                report["queued"] += 1
            if apply and result_mismatch:
                await service.emit_consultation_completed(appointment, record, db, snapshot=True)
                report["queued"] += 1
        if apply:
            checkpoint.cursor = ids[-1]
            checkpoint.scanned += report["scanned"]
            checkpoint.differences += report["differences"]
            checkpoint.unresolved += len(report["unresolved"])
            await db.commit()
        else:
            await db.rollback()
    return report


async def stats(factory=AsyncSessionLocal):
    async with factory() as db:
        rows = (await db.execute(select(WebhookOutbox.status, func.count(), func.min(WebhookOutbox.created_at),
                                      func.sum(WebhookOutbox.attempts)).group_by(WebhookOutbox.status))).all()
        checkpoints = list((await db.execute(select(SyncCheckpoint))).scalars())
        from app.services.webhook_worker import HEARTBEAT
        heartbeat_age = max(0, datetime.now(timezone.utc).timestamp() - HEARTBEAT.stat().st_mtime) if HEARTBEAT.exists() else None
        return {"outbox": {status: {"count": count, "oldest_at": oldest.isoformat(), "attempts": attempts} for status, count, oldest, attempts in rows},
                "heartbeat_age_seconds": heartbeat_age,
                "checkpoints": [{"name": row.name, "cursor": str(row.cursor) if row.cursor else None, "scanned": row.scanned,
                                 "differences": row.differences, "unresolved": row.unresolved} for row in checkpoints]}


async def retry_event(event_id, factory=AsyncSessionLocal):
    async with factory() as db:
        result = await db.execute(update(WebhookOutbox).where(WebhookOutbox.event_id == event_id,
                                 WebhookOutbox.status == "blocked").values(status="pending", next_attempt_at=datetime.now(timezone.utc), error_code=None))
        await db.commit()
        return result.rowcount == 1


async def repair_appointment(appointment_id, factory=AsyncSessionLocal):
    """Explicit operator repair; never silently drop a failed business event."""
    async with factory() as db:
        appointment = await lock_appointment(db, appointment_id)
        service = DentAIWebhookService()
        if not appointment or not await service.applicable(appointment, db):
            raise ValueError("appointment_not_applicable")
        outstanding = list((await db.execute(select(WebhookOutbox).where(WebhookOutbox.appointment_id == appointment_id,
                           WebhookOutbox.status.notin_(("delivered", "not_applicable", "superseded"))).with_for_update())).scalars())
        if not outstanding or any(event.status != "blocked" for event in outstanding):
            raise ValueError("repair_requires_only_blocked_events; drain or block earlier delivery first")
        records = list((await db.execute(select(MedicalRecord).where(MedicalRecord.appointment_id == appointment_id,
                            MedicalRecord.deleted_at.is_(None), MedicalRecord.doctor_id.is_not(None),
                            MedicalRecord.doctor_diagnosis.is_not(None)))).scalars())
        records = [record for record in records if (record.doctor_diagnosis or "").strip()]
        if len(records) > 1 or (any(event.event_type.startswith("consultation.") for event in outstanding) and not records):
            raise ValueError("consultation_requires_manual_resolution")
        event = await service.enqueue("appointment.snapshot", appointment, await service._build_appointment_data(appointment, db), db)
        event.repair_mode = True
        ids = [event.event_id]
        if records and getattr(appointment.status, "value", appointment.status) == "completed":
            event = await service.emit_consultation_completed(appointment, records[0], db, snapshot=True)
            event.repair_mode = True
            ids.append(event.event_id)
        await db.commit()
        return ids


async def purge_delivered(days, factory=AsyncSessionLocal):
    # Operator-selected policy; receiver receipts must be retained for at least
    # this duration. Pending/blocked/processing payloads are never deleted here.
    if days < 90:
        raise ValueError("minimum retention is 90 days")
    from sqlalchemy import delete
    async with factory() as db:
        result = await db.execute(delete(WebhookOutbox).where(WebhookOutbox.status == "delivered",
            WebhookOutbox.delivered_at < datetime.now(timezone.utc) - timedelta(days=days)))
        await db.commit()
        return result.rowcount


async def main():
    import argparse
    parser = argparse.ArgumentParser(description="Private metadata-only integration operations")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("stats")
    retry = commands.add_parser("retry"); retry.add_argument("event_id")
    repair = commands.add_parser("repair"); repair.add_argument("appointment_id", type=uuid.UUID)
    reconcile = commands.add_parser("reconcile")
    reconcile.add_argument("--apply", action="store_true")
    reconcile.add_argument("--reset", action="store_true")
    reconcile.add_argument("--name", default="manual")
    reconcile.add_argument("--batch", type=int, default=50)
    purge = commands.add_parser("purge-delivered"); purge.add_argument("--days", type=int, required=True)
    args = parser.parse_args()
    if args.command == "stats":
        result = await stats()
    elif args.command == "retry":
        result = {"requeued": await retry_event(args.event_id)}
    elif args.command == "purge-delivered":
        result = {"removed": await purge_delivered(args.days)}
    elif args.command == "repair":
        result = {"queued": await repair_appointment(args.appointment_id)}
    else:
        result = await reconcile_batch(args.apply, args.name, args.batch, reset=args.reset)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    import asyncio
    asyncio.run(main())
