from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.video_call_log import VideoCallLog

class VideoCallRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_ongoing(self, appointment_id) -> VideoCallLog | None:
        result = await self.db.execute(
            select(VideoCallLog).where(
                VideoCallLog.appointment_id == appointment_id,
                VideoCallLog.started_at.is_not(None),
                VideoCallLog.ended_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def get_latest(self, appointment_id) -> VideoCallLog | None:
        result = await self.db.execute(
            select(VideoCallLog)
            .where(VideoCallLog.appointment_id == appointment_id)
            .order_by(VideoCallLog.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def create(self, appointment_id, room_id: str, started_at) -> VideoCallLog:
        log = VideoCallLog(appointment_id=appointment_id, room_id=room_id, started_at=started_at)
        self.db.add(log)
        await self.db.commit()
        await self.db.refresh(log)
        return log

    async def end_call(self, log: VideoCallLog, status: str, ended_at) -> VideoCallLog:
        log.status = status
        log.ended_at = ended_at
        log.duration_seconds = int((ended_at - log.started_at).total_seconds())
        await self.db.commit()
        await self.db.refresh(log)
        return log