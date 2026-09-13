import re
import uuid
from fastapi import HTTPException, status
from app.utils.llama_client import generate_treatment_record

# room_name do VideoService sinh ra theo đúng quy ước: f"appointment-{appointment.id}"
ROOM_NAME_PATTERN = re.compile(r"^appointment-(.+)$")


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
        appt = await self.appointment_repo.get_by_id(appointment_id)
        if not appt:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found")
        if current_user.id not in (appt.patient_id, appt.doctor_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        return appt

    async def ingest_segment(self, payload):
        """Gọi bởi agent worker (đã xác thực bằng internal secret ở tầng route,
        không có current_user vì đây là service-to-service, không phải request người dùng)."""
        appointment_id = self._parse_appointment_id(payload.room_name)
        return await self.transcript_repo.create(
            appointment_id=appointment_id, speaker=payload.speaker, text=payload.text,
            start_ts=payload.start_ts, end_ts=payload.end_ts,
        )

    async def get_transcript(self, appointment_id, current_user):
        await self._get_authorized_appointment(appointment_id, current_user)
        return await self.transcript_repo.list_by_appointment(appointment_id)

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
