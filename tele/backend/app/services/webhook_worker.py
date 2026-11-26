"""Lease-based, ordered, at-least-once webhook delivery."""
import asyncio
import hashlib
import json
import logging
import random
import signal
import uuid
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from types import SimpleNamespace

import httpx
from sqlalchemy import select, update, and_, or_, exists
from sqlalchemy.orm import aliased
import app.models
from app.core.config import settings
from app.db.database import AsyncSessionLocal
from app.models.webhook_outbox import WebhookOutbox
from app.services.dentai_webhook import DentAIWebhookService

logger = logging.getLogger(__name__)
HEARTBEAT = Path("/tmp/tele-webhook-worker-heartbeat")
FINAL_STATUSES = ("delivered", "not_applicable", "superseded")


async def claim(factory=AsyncSessionLocal, limit=None, now=None):
    now = now or datetime.now(timezone.utc)
    earlier = aliased(WebhookOutbox)
    head = ~exists(select(earlier.event_id).where(
        earlier.appointment_id == WebhookOutbox.appointment_id,
        earlier.sequence < WebhookOutbox.sequence, earlier.status.notin_(FINAL_STATUSES),
        ~and_(WebhookOutbox.repair_mode.is_(True), earlier.status == "blocked")))
    due = or_(and_(WebhookOutbox.status == "pending", WebhookOutbox.next_attempt_at <= now),
              and_(WebhookOutbox.status == "processing", WebhookOutbox.lease_until <= now))
    async with factory() as db:
        rows = (await db.execute(select(WebhookOutbox).where(head, due)
                .order_by(WebhookOutbox.created_at, WebhookOutbox.sequence)
                .limit(limit or settings.WEBHOOK_BATCH_SIZE).with_for_update(skip_locked=True))).scalars().all()
        jobs = []
        for row in rows:
            row.status = "processing"
            row.attempts += 1
            row.lease_token = uuid.uuid4()
            row.lease_until = now + timedelta(seconds=settings.WEBHOOK_LEASE_SECONDS)
            jobs.append(SimpleNamespace(event_id=row.event_id, raw_body=row.raw_body, payload_hash=row.payload_hash,
                                        appointment_id=row.appointment_id, sequence=row.sequence, repair_mode=row.repair_mode,
                                        lease_token=row.lease_token, attempts=row.attempts))
        await db.commit()
    return jobs


def retry_delay(attempts, retry_after=None):
    base = (5, 15, 30, 60, 300)[min(max(attempts - 1, 0), 4)]
    delay = min(settings.WEBHOOK_RETRY_MAX_SECONDS, base * random.uniform(0.8, 1.2))
    if retry_after:
        try:
            seconds = float(retry_after)
        except ValueError:
            try:
                seconds = (parsedate_to_datetime(retry_after) - datetime.now(timezone.utc)).total_seconds()
            except (ValueError, TypeError, OverflowError):
                seconds = 0
        delay = max(delay, min(settings.WEBHOOK_RETRY_MAX_SECONDS, max(0, seconds)))
    return delay


async def finish(job, status, code=None, http_status=None, delay=0, factory=AsyncSessionLocal):
    now = datetime.now(timezone.utc)
    async with factory() as db:
        result = await db.execute(update(WebhookOutbox).where(
            WebhookOutbox.event_id == job.event_id, WebhookOutbox.status == "processing",
            WebhookOutbox.lease_token == job.lease_token,
        ).values(status=status, error_code=code, last_http_status=http_status,
                 next_attempt_at=now + timedelta(seconds=delay), lease_token=None, lease_until=None,
                 delivered_at=now if status == "delivered" else None))
        if result.rowcount == 1 and status == "delivered" and job.repair_mode:
            # An explicit operator repair supersedes blocked history only AFTER
            # the current source snapshot has a committed receiver ACK.
            await db.execute(update(WebhookOutbox).where(WebhookOutbox.appointment_id == job.appointment_id,
                             WebhookOutbox.sequence < job.sequence, WebhookOutbox.status == "blocked")
                             .values(status="superseded", error_code="replaced_by_snapshot"))
        await db.commit()
        return result.rowcount == 1


async def deliver(job, factory=AsyncSessionLocal, client=None):
    service = DentAIWebhookService()
    raw = job.raw_body.encode("utf-8")
    if hashlib.sha256(raw).hexdigest() != job.payload_hash:
        return await finish(job, "blocked", "payload_corrupt", factory=factory)
    if not service.webhook_secret:
        return await finish(job, "blocked", "missing_secret", factory=factory)
    timestamp = datetime.now(timezone.utc).isoformat()
    headers = {"Content-Type": "application/json", "X-Request-ID": str(uuid.uuid4()),
               "X-Telemedicine-Event-ID": job.event_id, "X-Telemedicine-Timestamp": timestamp,
               "X-Telemedicine-Signature": service.compute_signature(timestamp, raw)}
    own_client = client is None
    client = client or httpx.AsyncClient(timeout=settings.WEBHOOK_HTTP_TIMEOUT_SECONDS, follow_redirects=False)
    try:
        response = await client.post(service.base_url + "/api/v1/integrations/telemedicine/webhooks/events", content=raw, headers=headers)
        code = response.status_code
        if code == 200:
            try:
                body = response.json()
                valid = isinstance(body, dict) and body.get("received") is True and isinstance(body.get("duplicate"), bool)
                valid = valid and body.get("event_id") == job.event_id
            except (ValueError, TypeError):
                valid = False
            status, error = ("delivered", None) if valid else ("pending", "invalid_ack")
            if valid and job.repair_mode and body.get("ignored_stale") is True:
                status, error = "blocked", "repair_source_stale"
        elif code == 429 or code >= 500:
            status, error = "pending", "remote_unavailable" if code >= 500 else "rate_limited"
        else:
            status, error = "blocked", {404: "identity_or_dependency_missing", 409: "reconcile_required",
                                       401: "authentication_failed", 403: "permission_denied", 400: "invalid_event"}.get(code, "unexpected_http")
            if code == 409:
                try:
                    body = response.json()
                    if isinstance(body, dict) and body.get("code") == "consultation_id_conflict":
                        error = "consultation_id_conflict"
                except ValueError:
                    pass
        result = await finish(job, status, error, code, retry_delay(job.attempts, response.headers.get("Retry-After")), factory)
        logger.log(logging.WARNING if status == "blocked" else logging.INFO,
                   "webhook event_id=%s status=%s http_status=%s error_code=%s", job.event_id, status, code, error)
        return result
    except httpx.RequestError:
        return await finish(job, "pending", "network_error", delay=retry_delay(job.attempts), factory=factory)
    finally:
        if own_client:
            await client.aclose()


async def run_webhooks(stopping):
    loop = asyncio.get_running_loop()
    next_reconcile = 0
    while not stopping.is_set():
        HEARTBEAT.touch()
        try:
            # Claim immediately before sending: leases of a whole batch must
            # not expire while previous slow HTTP requests are in progress.
            for _ in range(settings.WEBHOOK_BATCH_SIZE):
                if stopping.is_set():
                    break
                jobs = await claim(limit=1)
                if not jobs:
                    break
                await deliver(jobs[0])
                HEARTBEAT.touch()
            if settings.WEBHOOK_RECONCILE_ENABLED and loop.time() >= next_reconcile:
                from app.services.webhook_reconcile import reconcile_batch
                await reconcile_batch(apply=True, name="scheduled")
                next_reconcile = loop.time() + settings.WEBHOOK_RECONCILE_SECONDS
        except Exception as exc:
            # Do not print exceptions that may embed SQL parameters/raw payload.
            logger.error("webhook worker iteration failed exception_type=%s; leases remain recoverable", type(exc).__name__)
        try:
            await asyncio.wait_for(stopping.wait(), timeout=max(0.2, settings.WEBHOOK_POLL_SECONDS))
        except asyncio.TimeoutError:
            pass


async def run():
    if settings.WEBHOOK_HTTP_TIMEOUT_SECONDS >= settings.WEBHOOK_LEASE_SECONDS:
        raise ValueError("WEBHOOK_LEASE_SECONDS must exceed HTTP timeout")
    if not 1 <= settings.WEBHOOK_BATCH_SIZE <= 100:
        raise ValueError("WEBHOOK_BATCH_SIZE must be between 1 and 100")
    from app.services.appointment_change_expiry import run_expiry
    stopping = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stopping.set)
    # Webhook chậm hoặc dentAI mất kết nối không trì hoãn việc hết hạn.
    tasks = [asyncio.create_task(run_webhooks(stopping)), asyncio.create_task(run_expiry(stopping))]
    try:
        await asyncio.gather(*tasks)
    finally:
        stopping.set()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    asyncio.run(run())
