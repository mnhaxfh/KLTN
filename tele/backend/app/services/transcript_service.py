import re
import uuid
import logging
from fastapi import HTTPException, status
from app.utils.llama_client import generate_treatment_record

# Accept recorded legacy rooms and rooms with a per-session nonce.
ROOM_NAME_PATTERN = re.compile(r"^appointment-([0-9a-fA-F-]{36})(?:-session-[0-9a-f]{32})?$")
logger = logging.getLogger(__name__)


class TranscriptService:
    def __init__(self, transcript_repo, appointment_repo):
        self.transcript_repo = transcript_repo
        self.appointment_repo = appointment_repo

    def _parse_appointment_id(self, room_name: str) -> uuid.UUID:
        match = ROOM_NAME_PATTERN.match(room_name)
        if not match:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"room_name không hợp lệ: {room_name}")
        try:
            return uuid.UUID(match.group(1))
        except ValueError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"room_name chứa UUID không hợp lệ: {room_name}")

    async def _get_authorized_appointment(self, appointment_id, current_user):
        from app.models.user import UserRole
        appt = await self.appointment_repo.get_by_id(appointment_id)
        if not appt:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found")
        if not (current_user.role == UserRole.patient and current_user.id == appt.patient_id
                or current_user.role == UserRole.doctor and current_user.id == appt.doctor_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        return appt

    async def ingest_segment(self, payload):
        """Gọi bởi agent worker (đã xác thực bằng internal secret ở tầng route,
        không có current_user vì đây là service-to-service, không phải request người dùng)."""
        appointment_id = self._parse_appointment_id(payload.room_name)
        # Validate the recorded room, including legacy sessions, instead of trusting a name.
        from sqlalchemy import select
        from app.models.video_call_log import VideoCallLog
        log = await self.transcript_repo.db.scalar(select(VideoCallLog).where(
            VideoCallLog.room_id == payload.room_name, VideoCallLog.appointment_id == appointment_id))
        if log is None or (log.revoked_at is not None and log.end_reason != "completed"):
            raise HTTPException(403, "Phiên cuộc gọi không còn nhận transcript.")
        segment = await self.transcript_repo.create(
            appointment_id=appointment_id, speaker=payload.speaker, text=payload.text,
            start_ts=payload.start_ts, end_ts=payload.end_ts,
        )
        # The unchanged repository commit/refresh above must succeed first.
        # No scribe transaction, inference or backoff is awaited by ingest.
        try:
            from app.core.config import settings
            if settings.LIVE_SCRIBE_ENABLED:
                from app.services.live_scribe_service import get_live_scribe_manager
                get_live_scribe_manager().offer(appointment_id, payload.room_name)
        except Exception:
            try:
                logger.warning("live_scribe category=handoff_failed")
            except Exception:
                # Even a broken log handler cannot fail committed ingest.
                pass
        return segment

    async def get_transcript(self, appointment_id, current_user):
        await self._get_authorized_appointment(appointment_id, current_user)
        return await self.transcript_repo.list_by_appointment(appointment_id)

    async def ingest_gap(self, payload):
        from sqlalchemy import select
        from sqlalchemy.dialects.postgresql import insert
        from app.models.video_call_log import VideoCallLog
        from app.models.transcript_gap import TranscriptGap
        appointment_id = self._parse_appointment_id(payload.room_name)
        db = self.transcript_repo.db
        # Khóa cùng room trước insert/update để retry và thu hồi có thứ tự rõ ràng.
        room = await db.scalar(select(VideoCallLog).where(
            VideoCallLog.room_id == payload.room_name,
            VideoCallLog.appointment_id == appointment_id).with_for_update())
        if room is None or (room.revoked_at is not None and room.end_reason != "completed"):
            raise HTTPException(403, "Phiên cuộc gọi không còn nhận transcript.")
        values = payload.model_dump(exclude={"room_name"})
        values["call_id"] = room.id
        await db.execute(insert(TranscriptGap).values(**values).on_conflict_do_nothing())
        row = await db.scalar(select(TranscriptGap).where(TranscriptGap.event_id == payload.event_id).with_for_update())
        if (row.call_id != room.id or row.worker_id != payload.worker_id
                or row.publication_id != payload.publication_id or row.speaker != payload.speaker
                or row.start_ts != payload.start_ts):
            raise HTTPException(409, "Sự kiện không thuộc nguồn âm thanh hiện tại.")
        if payload.version == row.version and any(getattr(row, key) != value for key, value in values.items()):
            raise HTTPException(409, "Phiên bản sự kiện đã có nội dung khác.")
        if payload.version > row.version:
            if any(getattr(payload, key) < getattr(row, key) for key in
                   ("end_ts", "dropped_duration_ms", "dropped_frames", "gap_count")):
                raise HTTPException(409, "Bộ đếm gián đoạn không được giảm.")
            if row.recovered and not payload.recovered and payload.gap_count == row.gap_count:
                raise HTTPException(409, "Đợt gián đoạn đã được kết thúc.")
            for key, value in values.items():
                setattr(row, key, value)
        await db.commit()

    async def get_view(self, appointment_id, current_user, room_name=None):
        from sqlalchemy import select
        from app.models.video_call_log import VideoCallLog
        from app.models.transcript_gap import TranscriptGap
        appointment = await self._get_authorized_appointment(appointment_id, current_user)
        query = select(TranscriptGap).join(VideoCallLog, VideoCallLog.id == TranscriptGap.call_id).where(
            VideoCallLog.appointment_id == appointment_id)
        if room_name is not None:
            if self._parse_appointment_id(room_name) != uuid.UUID(str(appointment_id)):
                raise HTTPException(403, "Phòng không thuộc lịch hẹn.")
            room_id = await self.transcript_repo.db.scalar(select(VideoCallLog.id).where(
                VideoCallLog.room_id == room_name, VideoCallLog.appointment_id == appointment_id))
            if room_id is None:
                raise HTTPException(404, "Chưa xác minh được phiên gọi.")
            query = query.where(VideoCallLog.room_id == room_name)
        gaps = (await self.transcript_repo.db.scalars(query.order_by(TranscriptGap.start_ts))).all()
        segments = await self.transcript_repo.list_by_appointment(appointment_id)
        # Recheck sau I/O: lịch hẹn có thể vừa đổi bác sĩ trong lúc chờ.
        await self.transcript_repo.db.refresh(appointment)
        await self._get_authorized_appointment(appointment_id, current_user)
        return {"appointment_id": appointment_id, "room_name": room_name, "segments": segments, "gaps": gaps}

    async def summarize(self, appointment_id, current_user, base_model: str):
        appt = await self._get_authorized_appointment(appointment_id, current_user)
        if current_user.id != appt.doctor_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Chỉ bác sĩ mới được tạo phiếu điều trị")

        segments = await self.transcript_repo.list_by_appointment(appointment_id)
        if not segments:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Chưa có transcript nào cho cuộc gọi này")

        transcript_text = "\n".join(f"[{s.speaker}] {s.text}" for s in segments)
        record = await generate_treatment_record(transcript_text, base_model)
        record["raw_transcript"] = transcript_text
        return record
