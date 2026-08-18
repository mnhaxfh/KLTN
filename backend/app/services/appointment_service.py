from datetime import datetime, timezone, timedelta
from fastapi import HTTPException, status
from app.repositories.appointment_repository import AppointmentRepository

VALID_TRANSITIONS = {
    "pending": {"confirmed", "cancelled"},
    "confirmed": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}

class AppointmentService:
    def __init__(self, repo: AppointmentRepository, chat_repo=None, notification_service=None):
        self.repo = repo
        self.chat_repo = chat_repo
        self.notification_service = notification_service

    async def create(self, patient_id, data: dict):
        chat_session_id = data.get("chat_session_id")
        if not chat_session_id:
            data.pop("chat_session_id", None)
            chat_session_id = None

        scheduled_at = data.get("scheduled_at")
        if scheduled_at:
            if scheduled_at.tzinfo is None:
                scheduled_at = scheduled_at.replace(tzinfo=timezone.utc)
            if scheduled_at < datetime.now(timezone.utc) - timedelta(minutes=5):
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "Thời gian khám phải ở tương lai.")

        twin_id = None
        if chat_session_id and self.chat_repo:
            session = await self.chat_repo.get_session(chat_session_id)
            if not session or session.patient_id != patient_id:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Chat session not found")
            twin_id = session.twin_id

        data.pop("twin_id", None)
        appt = await self.repo.create(patient_id=patient_id, twin_id=twin_id, **data)

        if self.notification_service:
            await self.notification_service.notify(
                appt.doctor_id,
                "Lịch hẹn mới",
                f"Bệnh nhân vừa đặt lịch lúc {appt.scheduled_at}",
                "APPOINTMENT",
                {"appointment_id": str(appt.id)},
            )
        return appt

    async def get_owned(self, appointment_id, current_user):
        appt = await self.repo.get_by_id(appointment_id)
        if not appt:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found")
        if current_user.id not in (appt.patient_id, appt.doctor_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        return appt

    async def update_status(self, appointment_id, current_user, new_status: str, cancel_reason: str | None):
        appt = await self.get_owned(appointment_id, current_user)

        if new_status not in VALID_TRANSITIONS.get(appt.status.value, set()):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Cannot move from {appt.status.value} to {new_status}")

        if new_status in ("confirmed", "completed") and current_user.role.value != "doctor":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only doctor can perform this action")

        updated = await self.repo.update_status(appt, new_status, cancel_reason)

        notify_target = appt.patient_id if current_user.role.value == "doctor" else appt.doctor_id
        if self.notification_service:
            status_labels = {
                "confirmed": "đã được xác nhận",
                "cancelled": "đã bị huỷ",
                "completed": "đã hoàn thành",
            }
            label = status_labels.get(new_status, new_status)
            await self.notification_service.notify(
                notify_target,
                f"Lịch hẹn {label}",
                f"Lịch hẹn của bạn {label}.",
                "APPOINTMENT",
                {"appointment_id": str(appt.id), "status": new_status},
            )
        return updated

    async def delete(self, appointment_id, current_user):
        appt = await self.get_owned(appointment_id, current_user)
        if appt.status.value != "pending":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only pending appointments can be deleted")
        await self.repo.delete(appt)
