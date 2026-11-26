from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.video_call_log import VideoCallLog, VideoCallStatus
from app.models.appointment import Appointment

class VideoCallRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def has_unfinished_prior_revision(self, appointment_id, revision: int) -> bool:
        # Kể cả đã đánh dấu revoked: cần chờ đóng phòng LiveKit thành công.
        return await self.db.scalar(select(VideoCallLog.id).where(
            VideoCallLog.appointment_id == appointment_id,
            VideoCallLog.schedule_revision != revision,
            VideoCallLog.ended_at.is_(None),
        ).limit(1)) is not None

    async def get_ongoing(self, appointment_id) -> VideoCallLog | None:
        result = await self.db.execute(
            select(VideoCallLog).join(Appointment).where(
                VideoCallLog.appointment_id == appointment_id,
                VideoCallLog.schedule_revision == Appointment.schedule_revision,
                VideoCallLog.started_at.is_not(None),
                VideoCallLog.ended_at.is_(None),
                VideoCallLog.revoked_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def get_latest(self, appointment_id) -> VideoCallLog | None:
        result = await self.db.execute(
            select(VideoCallLog).join(Appointment)
            .where(VideoCallLog.appointment_id == appointment_id,
                   VideoCallLog.schedule_revision == Appointment.schedule_revision)
            .order_by(VideoCallLog.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def create(self, appointment_id, room_id: str, started_at, *, commit=True, **versions) -> VideoCallLog:
        log = VideoCallLog(appointment_id=appointment_id, room_id=room_id, started_at=started_at, **versions)
        self.db.add(log)
        if commit:
            await self.db.commit()
            await self.db.refresh(log)
        else:
            # /video/join giữ App→Users tới khi kiểm tra và cấp token xong.
            await self.db.flush()
        return log

    async def finish_expired(self, log: VideoCallLog, ended_at):
        # Keep the participant locks until the replacement session is committed.
        # Natural expiry still permits queued transcripts from the completed call.
        log.revoked_at = ended_at
        log.end_reason = "completed"
        log.ended_at = ended_at
        log.status = VideoCallStatus.completed
        log.duration_seconds = max(0, int((ended_at - log.started_at).total_seconds()))
        await self.db.flush()

    async def end_call(self, log: VideoCallLog, status: str, ended_at) -> VideoCallLog:
        log.status = status
        log.ended_at = ended_at
        log.duration_seconds = int((ended_at - log.started_at).total_seconds())
        await self.db.commit()
        await self.db.refresh(log)
        return log
