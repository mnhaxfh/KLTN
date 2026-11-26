from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.transcript_segment import TranscriptSegment


class TranscriptRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create(self, appointment_id, speaker: str, text: str,
                     start_ts: float, end_ts: float) -> TranscriptSegment:
        segment = TranscriptSegment(
            appointment_id=appointment_id, speaker=speaker, text=text,
            start_ts=start_ts, end_ts=end_ts,
        )
        self.db.add(segment)
        await self.db.commit()
        await self.db.refresh(segment)
        return segment

    async def list_by_appointment(self, appointment_id) -> list[TranscriptSegment]:
        result = await self.db.execute(
            select(TranscriptSegment)
            .where(TranscriptSegment.appointment_id == appointment_id)
            .order_by(TranscriptSegment.start_ts)
        )
        return result.scalars().all()
