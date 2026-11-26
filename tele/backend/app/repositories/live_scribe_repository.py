"""SQL for a single draft table and the approved appointment/time source scope."""

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert

from app.models.appointment import Appointment
from app.models.live_scribe import LiveScribeDraft
from app.models.transcript_segment import TranscriptSegment
from app.models.video_call_log import VideoCallLog


class DraftWriteConflict(Exception):
    pass


class LiveScribeRepository:
    def __init__(self, db):
        self.db = db

    async def appointment(self, appointment_id):
        return await self.db.scalar(select(Appointment).where(Appointment.id == appointment_id))

    async def room(self, appointment_id, room_name):
        rows = (await self.db.scalars(select(VideoCallLog).where(
            VideoCallLog.appointment_id == appointment_id, VideoCallLog.room_id == room_name,
        ).limit(2))).all()
        return rows[0] if len(rows) == 1 else None

    async def get(self, room_name):
        return await self.db.scalar(select(LiveScribeDraft).where(LiveScribeDraft.room_name == room_name))

    async def create(self, *, room_name, appointment_id, session_started_at, snapshot, model, prompt_version):
        await self.db.execute(insert(LiveScribeDraft).values(
            room_name=room_name, appointment_id=appointment_id, session_started_at=session_started_at,
            content=snapshot.model_dump(mode="json"), version=snapshot.version,
            status=snapshot.status, locked_fields=snapshot.locked_fields, processed_cursor=[],
            model=model, prompt_version=prompt_version, final=snapshot.final,
        ).on_conflict_do_nothing(index_elements=["room_name"]))
        await self.db.commit()
        return await self.get(room_name)

    async def save(self, room_name, *, expected_version, snapshot, cursor, model, prompt_version):
        version = await self.db.scalar(update(LiveScribeDraft).where(
            LiveScribeDraft.room_name == room_name, LiveScribeDraft.version == expected_version,
        ).values(content=snapshot.model_dump(mode="json"), version=snapshot.version,
                 locked_fields=list(snapshot.locked_fields), status=snapshot.status,
                 processed_cursor=[str(value) for value in cursor], model=model,
                 prompt_version=prompt_version, final=snapshot.final, updated_at=func.now())
            .returning(LiveScribeDraft.version))
        if version is None:
            raise DraftWriteConflict("draft_version_conflict")
        await self.db.commit()

    async def session_segments(self, appointment_id, session_started_at):
        # The transcript table has no room key. Later/overlapping sessions for
        # this appointment can be included: this is the approved lean-v1 limit.
        return list((await self.db.scalars(select(TranscriptSegment).where(
            TranscriptSegment.appointment_id == appointment_id,
            TranscriptSegment.created_at >= session_started_at,
        ).order_by(TranscriptSegment.created_at, TranscriptSegment.id))).all())
