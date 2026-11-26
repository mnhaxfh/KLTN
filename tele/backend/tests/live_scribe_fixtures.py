"""In-memory repositories and fake providers for S2 tests only."""

import asyncio
from contextlib import asynccontextmanager
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

from app.models.user import UserRole
from app.repositories.live_scribe_repository import DraftWriteConflict
from tests import test_live_scribe_core as core


class MemoryStore:
    def __init__(self):
        self.doctor = SimpleNamespace(id=uuid4(), role=UserRole.doctor, is_active=True, security_version=1, identity_source=None)
        self.patient = SimpleNamespace(id=uuid4(), role=UserRole.patient, is_active=True)
        self.appointment = SimpleNamespace(id=uuid4(), doctor_id=self.doctor.id, patient_id=self.patient.id, status="confirmed")
        self.start = datetime.now(timezone.utc) - timedelta(minutes=1)
        self.room = SimpleNamespace(room_id=f"appointment-{self.appointment.id}-session-{uuid4().hex}",
                                    appointment_id=self.appointment.id, doctor_user_id=self.doctor.id,
                                    started_at=self.start, created_at=self.start, ended_at=None,
                                    revoked_at=None, end_reason=None)
        self.rooms = [self.room]
        self.drafts = {}
        self.sources = []
        self.fail_create = False
        self.fail_save = False
        self.sessions_opened = 0
        self.saves = 0

    @asynccontextmanager
    async def sessions(self):
        self.sessions_opened += 1
        yield object()

    def repositories(self, db=None):
        return MemoryRepository(self)

    def add_source(self, text="Tôi đau răng", speaker="patient", *, created_at=None, source_id=None):
        row = SimpleNamespace(id=source_id or uuid4(), appointment_id=self.appointment.id,
                              text=text, speaker=speaker, start_ts=float(len(self.sources)),
                              end_ts=float(len(self.sources) + 1), created_at=created_at or datetime.now(timezone.utc))
        self.sources.append(row)
        return row


class MemoryRepository:
    def __init__(self, store):
        self.store = store

    async def appointment(self, appointment_id):
        return self.store.appointment if self.store.appointment.id == appointment_id else None

    async def room(self, appointment_id, room_name):
        rows = [row for row in self.store.rooms if row.appointment_id == appointment_id and row.room_id == room_name]
        return rows[0] if len(rows) == 1 else None

    async def get(self, room_name):
        return deepcopy(self.store.drafts.get(room_name))

    async def create(self, **values):
        if self.store.fail_create:
            raise RuntimeError("SYNTHETIC_PRIVATE_TEXT")
        snapshot = values.pop("snapshot")
        row = SimpleNamespace(**values, version=snapshot.version, content=snapshot.model_dump(mode="json"),
                              locked_fields=list(snapshot.locked_fields), processed_cursor=[],
                              status=snapshot.status, final=snapshot.final)
        self.store.drafts.setdefault(row.room_name, row)
        return await self.get(row.room_name)

    async def save(self, room_name, *, expected_version, snapshot, cursor, model, prompt_version):
        if self.store.fail_save:
            raise RuntimeError("SYNTHETIC_PRIVATE_TEXT")
        row = self.store.drafts[room_name]
        if row.version != expected_version:
            raise DraftWriteConflict("draft_version_conflict")
        row.version = snapshot.version
        row.content = snapshot.model_dump(mode="json")
        row.locked_fields = list(snapshot.locked_fields)
        row.processed_cursor = [str(value) for value in cursor]
        row.model, row.prompt_version = model, prompt_version
        row.status, row.final = snapshot.status, snapshot.final
        self.store.saves += 1

    async def session_segments(self, appointment_id, session_started_at):
        return sorted([row for row in self.store.sources if row.appointment_id == appointment_id
                       and row.created_at >= session_started_at], key=lambda row: (row.created_at, str(row.id)))


def settings(**changes):
    return core.settings(**{**dict(LIVE_SCRIBE_ENABLED=True, SCRIBE_DEBOUNCE_SEC=60,
                                  SCRIBE_MIN_INTERVAL_SEC=0, SCRIBE_LLM_RPM_BUDGET=100,
                                  SCRIBE_MAX_SESSIONS=128, SCRIBE_RESUME_INTERVAL_SEC=30.0), **changes})


async def finish_handoffs(manager):
    if manager._handoffs:
        await asyncio.wait_for(asyncio.gather(*list(manager._handoffs.values())), timeout=2)
