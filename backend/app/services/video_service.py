from datetime import datetime, timezone
from fastapi import HTTPException, status
from app.utils.livekit_client import ensure_room, generate_token, close_room

class VideoService:
    def __init__(self, appointment_repo, video_repo):
        self.appointment_repo = appointment_repo
        self.video_repo = video_repo

    async def _get_authorized_appointment(self, appointment_id, current_user):
        appt = await self.appointment_repo.get_by_id(appointment_id)
        if not appt:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found")
        if current_user.id not in (appt.patient_id, appt.doctor_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        return appt

    async def get_room_status(self, appointment_id, current_user):
        appt = await self._get_authorized_appointment(appointment_id, current_user)
        room_name = f"appointment-{appt.id}"
        log = await self.video_repo.get_ongoing(appointment_id)
        if log:
            call_state = "ongoing"
        else:
            latest = await self.video_repo.get_latest(appointment_id)
            call_state = "ended" if latest else "not_started"
        return {
            "room_name": room_name,
            "call_state": call_state,
            "started_at": log.started_at if log else None,
            "ended_at": None,
        }

    async def join(self, appointment_id, current_user):
        appt = await self._get_authorized_appointment(appointment_id, current_user)
        if appt.status.value != "confirmed":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Appointment is not confirmed")

        room_name = f"appointment-{appt.id}"
        log = await self.video_repo.get_ongoing(appointment_id)
        if not log:
            await ensure_room(room_name)
            log = await self.video_repo.create(appointment_id, room_name, started_at=datetime.now(timezone.utc))

        role = "doctor" if current_user.id == appt.doctor_id else "patient"
        identity = f"{role}:{current_user.id}"
        token = generate_token(room_name, identity, current_user.email)
        return {"room_name": room_name, "livekit_url": settings_livekit_url(), "token": token}

    async def end(self, appointment_id, current_user):
        await self._get_authorized_appointment(appointment_id, current_user)
        log = await self.video_repo.get_ongoing(appointment_id)
        if not log:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "No ongoing call for this appointment")

        updated = await self.video_repo.end_call(log, status="completed", ended_at=datetime.now(timezone.utc))
        await close_room(log.room_id)
        return {
            "room_name": updated.room_id, "status": updated.status.value,
            "started_at": updated.started_at, "ended_at": updated.ended_at,
            "duration_seconds": updated.duration_seconds,
        }


def settings_livekit_url() -> str:
    from app.core.config import settings
    return settings.LIVEKIT_URL