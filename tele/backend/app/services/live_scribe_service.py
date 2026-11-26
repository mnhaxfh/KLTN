"""Doctor access and process-local ownership of durable live-scribe sessions."""

import asyncio
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
import logging
import math
import time
import threading
from uuid import UUID

from fastapi import HTTPException

from app.models.user import UserRole
from app.repositories.live_scribe_repository import LiveScribeRepository
from app.services.live_scribe.config import ScribeConfig
from app.services.live_scribe.engine import ScribeEngine, ScribeResumeUnavailable, ScribeVersionConflict
from app.services.live_scribe.factory import create_provider
from app.services.live_scribe.llm.base import ProviderError
from app.services.live_scribe.prompts import PROMPT_VERSION
from app.services.live_scribe.schema import ScribeSnapshot, TranscriptSegment

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SessionContext:
    appointment_id: UUID
    room_name: str
    session_started_at: datetime
    closed: bool


def session_context(appointment, room) -> SessionContext:
    boundary = room.started_at or room.created_at
    if boundary is None:
        raise HTTPException(409, "Không xác định được thời điểm bắt đầu phiên gọi.")
    if boundary.tzinfo is None:
        boundary = boundary.replace(tzinfo=timezone.utc)
    return SessionContext(appointment.id, room.room_id, boundary,
                          room.ended_at is not None or room.revoked_at is not None)


@dataclass
class LiveSession:
    context: SessionContext
    persisted_version: int
    engine: ScribeEngine | None = None
    operation_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    persistence_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    storage_error: str | None = None
    touched_at: float = field(default_factory=time.monotonic)


class LiveScribeSessionManager:
    """One process only. Own handoffs, engines/timers and one shared provider.

    Ingest offers only immutable identifiers, never request sessions/ORM rows.
    Every query/write here opens a separate, short-lived database session.
    """

    def __init__(self, session_factory, settings, *, provider=None, repository_factory=LiveScribeRepository,
                 clock=time.monotonic):
        self.session_factory, self.settings = session_factory, settings
        self.config = ScribeConfig.from_settings(settings)
        self.repository_factory = repository_factory
        self._provider = provider
        self._sessions: OrderedDict[str, LiveSession] = OrderedDict()
        self._handoffs: dict[str, asyncio.Task] = {}
        self._dirty: set[str] = set()
        self._catalog_lock = asyncio.Lock()
        self._closing = False
        self.max_sessions = settings.SCRIBE_MAX_SESSIONS
        self.resume_interval_sec = settings.SCRIBE_RESUME_INTERVAL_SEC
        self._clock = clock
        self._resume_times: dict[str, float] = {}

    def offer(self, appointment_id: UUID, room_name: str):
        """Best-effort synchronous enqueue: no DB, provider construction or await."""
        if self._closing:
            return
        if room_name in self._handoffs:
            self._dirty.add(room_name)
            return
        if len(self._handoffs) >= self.max_sessions:
            logger.warning("live_scribe category=handoff_capacity")
            return

        async def handoff():
            try:
                while not self._closing:
                    self._dirty.discard(room_name)
                    try:
                        async with self.session_factory() as db:
                            repo = self.repository_factory(db)
                            appointment = await repo.appointment(appointment_id)
                            room = await repo.room(appointment_id, room_name)
                            if appointment is None or room is None:
                                return
                            if room.doctor_user_id is not None and room.doctor_user_id != appointment.doctor_id:
                                return
                            if room.revoked_at is not None and room.end_reason != "completed":
                                return
                            context = session_context(appointment, room)
                        entry = await self._entry(context)
                        async with entry.operation_lock:
                            await self._synchronize(entry)
                    except Exception:
                        logger.warning("live_scribe category=handoff_failed")
                    if room_name not in self._dirty:
                        return
            finally:
                self._handoffs.pop(room_name, None)
                self._dirty.discard(room_name)

        coroutine = handoff()
        try:
            self._handoffs[room_name] = asyncio.create_task(coroutine)
        except Exception:
            coroutine.close()
            raise

    def _core_segments(self, rows):
        result = []
        for row in rows:
            try:
                result.append(TranscriptSegment(id=row.id, speaker=row.speaker, text=row.text,
                                                start_ts=row.start_ts, end_ts=row.end_ts))
            except ValueError:
                # Base ingest remains unchanged, including legacy unknown roles.
                logger.warning("live_scribe category=source_unusable")
        return result

    async def _entry(self, context: SessionContext) -> LiveSession:
        if self._closing:
            raise HTTPException(503, "Dịch vụ bản nháp đang dừng.")
        entry = self._sessions.get(context.room_name)
        if entry is not None:
            if entry.context.appointment_id != context.appointment_id:
                raise HTTPException(404, "Không tìm thấy phiên bản nháp.")
            entry.touched_at = time.monotonic()
            self._sessions.move_to_end(context.room_name)
            return entry
        async with self._catalog_lock:
            if self._closing:
                raise HTTPException(503, "Dịch vụ bản nháp đang dừng.")
            entry = self._sessions.get(context.room_name)
            if entry is not None:
                return entry
            if len(self._sessions) >= self.max_sessions:
                victim = next((name for name, value in self._sessions.items()
                               if not value.operation_lock.locked() and value.engine.idle
                               and name not in self._handoffs), None)
                if victim is None:
                    raise HTTPException(503, "Dịch vụ bản nháp đang bận. Vui lòng thử lại.")
                await self._sessions.pop(victim).engine.aclose()
            if self._provider is None:
                try:
                    self._provider = create_provider(self.settings)
                except (ProviderError, ValueError):
                    raise HTTPException(503, "Chưa khởi tạo được dịch vụ bản nháp.") from None
                if self._provider is None:
                    raise HTTPException(404, "Tính năng bản nháp chưa bật.")
            async with self.session_factory() as db:
                repo = self.repository_factory(db)
                row = await repo.get(context.room_name)
                if row is None:
                    row = await repo.create(
                        room_name=context.room_name, appointment_id=context.appointment_id,
                        session_started_at=context.session_started_at, snapshot=ScribeSnapshot(),
                        model=self._provider.model, prompt_version=PROMPT_VERSION,
                    )
                if row.appointment_id != context.appointment_id:
                    raise HTTPException(404, "Không tìm thấy phiên bản nháp.")
                snapshot = ScribeSnapshot.model_validate_json(json.dumps(row.content))
                if (snapshot.version != row.version or snapshot.locked_fields != row.locked_fields
                        or snapshot.status != row.status or snapshot.final != row.final):
                    raise ValueError("Invalid stored snapshot metadata")
                boundary = row.session_started_at
                context = SessionContext(context.appointment_id, context.room_name, boundary, context.closed)
                sources = self._core_segments(await repo.session_segments(context.appointment_id, boundary))
                by_id = {str(item.id): item for item in sources}
                prefix = [by_id[value] for value in row.processed_cursor]
                if len(prefix) != snapshot.processed_count or len({item.id for item in prefix}) != len(prefix):
                    raise ValueError("Invalid stored source cursor")
                processed = {item.id for item in prefix}
                sources = prefix + [item for item in sources if item.id not in processed]
            entry = LiveSession(context, row.version)
            entry.engine = ScribeEngine(self._provider, config=self.config,
                                        on_update=lambda snapshot: self._persist(entry, snapshot))
            self._sessions[context.room_name] = entry
            try:
                await entry.engine.restore(snapshot, sources)
            except BaseException:
                self._sessions.pop(context.room_name, None)
                await entry.engine.aclose()
                raise
            return entry

    async def _persist(self, entry: LiveSession, snapshot: ScribeSnapshot):
        async with entry.persistence_lock:
            # Poll recovery can overtake an older notification. Persist the
            # latest complete snapshot; never downgrade a newer durable version.
            snapshot = entry.engine.snapshot
            if snapshot.version <= entry.persisted_version and not entry.storage_error:
                return
            try:
                cursor = [item.id for item in entry.engine.transcript[:snapshot.processed_count]]
                async with self.session_factory() as db:
                    await self.repository_factory(db).save(
                        entry.context.room_name, expected_version=entry.persisted_version,
                        snapshot=snapshot, cursor=cursor, model=self._provider.model,
                        prompt_version=PROMPT_VERSION,
                    )
                entry.persisted_version = snapshot.version
                entry.storage_error = None
            except Exception:
                entry.storage_error = "persistence_unavailable"
                logger.warning("live_scribe category=persistence_failed")

    async def _synchronize(self, entry: LiveSession):
        async with self.session_factory() as db:
            rows = await self.repository_factory(db).session_segments(
                entry.context.appointment_id, entry.context.session_started_at)
            sources = self._core_segments(rows)
        for source in sources:
            await entry.engine.push_segment(source)
        if entry.storage_error:
            await self._persist(entry, entry.engine.snapshot)

    def _response(self, entry: LiveSession):
        snapshot = entry.engine.snapshot
        prefix = entry.engine.transcript[:snapshot.processed_count]
        return {**snapshot.model_dump(), "room_name": entry.context.room_name,
                "provider_active": snapshot.provider_active or self.config.provider,
                "can_resume": snapshot.deferral_limit_reached and not snapshot.final,
                "appointment_id": entry.context.appointment_id,
                "session_started_at": entry.context.session_started_at,
                "model": self._provider.model, "prompt_version": PROMPT_VERSION,
                "processed_cursor": {"count": snapshot.processed_count,
                                     "last_segment_id": prefix[-1].id if prefix else None},
                "storage_error": entry.storage_error}

    async def snapshot(self, context, since_version=None):
        entry = await self._entry(context)
        await entry.engine.refresh_provider_status()
        retrying_storage = entry.storage_error is not None
        if entry.storage_error:
            await self._persist(entry, entry.engine.snapshot)
        if since_version == entry.engine.snapshot.version and entry.storage_error is None and not retrying_storage:
            return {"version": since_version, "unchanged": True}
        return self._response(entry)

    async def patch(self, context, patch):
        entry = await self._entry(context)
        async with entry.operation_lock:
            try:
                if patch.operation == "edit":
                    await entry.engine.apply_doctor_edit(patch.field, patch.value, expected_version=patch.expected_version)
                elif patch.operation == "unlock":
                    await entry.engine.unlock_field(patch.field, expected_version=patch.expected_version)
                else:
                    if entry.engine.snapshot.version != patch.expected_version:
                        raise ScribeVersionConflict("stale_version")
                    now = self._clock()
                    # Keep room throttles across cache eviction, but discard
                    # expired entries without a sweeper or durable quota table.
                    self._resume_times = {room: at for room, at in self._resume_times.items()
                                          if now - at < self.resume_interval_sec}
                    previous = self._resume_times.get(context.room_name)
                    if previous is not None:
                        delay = max(0.0, previous + self.resume_interval_sec - now)
                        raise HTTPException(429, {"error_code": "live_scribe_resume_rate_limited",
                                                  "retry_after_sec": delay},
                                            headers={"Retry-After": str(math.ceil(delay))})
                    await entry.engine.request_resume(expected_version=patch.expected_version)
                    self._resume_times[context.room_name] = self._clock()
            except ScribeVersionConflict:
                raise HTTPException(409, "live_scribe_stale_version") from None
            except ScribeResumeUnavailable:
                raise HTTPException(409, "live_scribe_resume_not_available") from None
            if entry.storage_error:
                raise HTTPException(503, "live_scribe_persistence_unavailable")
        return self._response(entry)

    async def finalize(self, context):
        if not context.closed:
            raise HTTPException(409, "Phiên gọi chưa được xác nhận đã kết thúc.")
        entry = await self._entry(context)
        async with entry.operation_lock:
            await self._synchronize(entry)
            if entry.engine.snapshot.deferral_limit_reached:
                await entry.engine.resume_deferred()
            await entry.engine.request_finalize()
            if entry.storage_error:
                raise HTTPException(503, "live_scribe_persistence_unavailable")
        return self._response(entry)

    async def aclose(self):
        if self._closing:
            return
        self._closing = True
        tasks = list(self._handoffs.values())
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        async with self._catalog_lock:
            for entry in list(self._sessions.values()):
                await entry.engine.aclose()
            if self._provider is not None:
                await self._provider.aclose()
            self._sessions.clear()


class LiveScribeService:
    def __init__(self, repository, manager):
        self.repository, self.manager = repository, manager

    async def authorize(self, appointment_id, room_name, actor):
        appointment = await self.repository.appointment(appointment_id)
        if appointment is None:
            raise HTTPException(404, "Không tìm thấy lịch hẹn.")
        if actor.role != UserRole.doctor or actor.id != appointment.doctor_id or not actor.is_active:
            raise HTTPException(403, "Chỉ bác sĩ phụ trách được xem bản nháp.")
        room = await self.repository.room(appointment_id, room_name)
        if room is None:
            raise HTTPException(404, "Không tìm thấy phiên gọi.")
        if room.doctor_user_id is not None and room.doctor_user_id != actor.id:
            raise HTTPException(403, "Không có quyền truy cập phiên gọi này.")
        return session_context(appointment, room)

    async def get(self, appointment_id, room_name, actor, since_version=None):
        context = await self.authorize(appointment_id, room_name, actor)
        return await self.manager.snapshot(context, since_version)

    async def patch(self, appointment_id, payload, actor):
        context = await self.authorize(appointment_id, payload.room_name, actor)
        return await self.manager.patch(context, payload)

    async def finalize(self, appointment_id, room_name, actor):
        context = await self.authorize(appointment_id, room_name, actor)
        if not context.closed:
            raise HTTPException(409, "Phiên gọi chưa được xác nhận đã kết thúc.")
        return await self.manager.finalize(context)


_manager: LiveScribeSessionManager | None = None
_manager_lock = threading.Lock()


def get_live_scribe_manager():
    from app.core.config import settings
    if not settings.LIVE_SCRIBE_ENABLED:
        return None
    global _manager
    with _manager_lock:
        if _manager is None:
            from app.db.database import AsyncSessionLocal
            _manager = LiveScribeSessionManager(AsyncSessionLocal, settings)
    return _manager


async def close_live_scribe_manager():
    global _manager
    if _manager is not None:
        await _manager.aclose()
        _manager = None
