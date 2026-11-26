import logging
from uuid import uuid5

from fastapi import HTTPException, status

from app.models.notification import Notification

logger = logging.getLogger(__name__)


class DoctorService:
    def __init__(self, appointment_repo, patient_repo, record_repo, notification_service=None):
        self.appointment_repo = appointment_repo
        self.patient_repo = patient_repo
        self.record_repo = record_repo
        self.notification_service = notification_service

    async def get_dashboard(self, doctor_id):
        return await self.appointment_repo.get_doctor_dashboard_stats(doctor_id)

    async def get_patient_detail(self, doctor_id, patient_id):
        has_relation = await self.appointment_repo.has_clinical_relationship(doctor_id, patient_id)
        if not has_relation:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "No appointment history with this patient")
        patient = await self.patient_repo.get_by_id(patient_id)
        if not patient:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Patient not found")
        records = await self.record_repo.list_readable_by_doctor(doctor_id, patient_id)
        history = await self.appointment_repo.list_between(doctor_id, patient_id)
        completed = await self.appointment_repo.list_doctor_completed_appointments(doctor_id, patient_id)
        return patient, records, history, completed

    async def diagnose(self, doctor_id, appointment_id, diagnosis: str, prescription: str | None):
        if not diagnosis.strip():
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Diagnosis must not be empty")
        appt = await self.appointment_repo.get_by_id(appointment_id, for_update=True)
        if not appt or appt.doctor_id != doctor_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        if appt.status.value not in ("confirmed", "completed"):
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "Lịch hẹn phải được lễ tân xác nhận trước khi bác sĩ chẩn đoán",
            )

        record = await self.record_repo.get_by_appointment_id(appointment_id)

        if record:
            await self.record_repo.db.refresh(record, with_for_update=True)

        # Repository giữ đơn thuốc cũ khi request bỏ trường này (None).
        effective_prescription = record.prescription if record and prescription is None else prescription
        # Gửi lại sau mất phản hồi không phát thêm webhook/thông báo cho cùng kết quả đã chốt.
        if (record and appt.status.value == "completed" and record.doctor_id == doctor_id
                and record.doctor_diagnosis == diagnosis and record.prescription == effective_prescription):
            return record

        if record:
            record = await self.record_repo.update(record, {"doctor_diagnosis": diagnosis, "prescription": prescription, "doctor_id": doctor_id}, commit=False)
        else:
            record = await self.record_repo.create(
                patient_id=appt.patient_id, doctor_id=doctor_id, appointment_id=appointment_id,
                chat_session_id=appt.chat_session_id,
                doctor_diagnosis=diagnosis, prescription=prescription, commit=False,
            )

        from datetime import datetime, timezone
        from app.models.appointment import AppointmentStatus
        db = self.record_repo.db
        appt.status = AppointmentStatus.completed
        from app.services.appointment_change_lifecycle import close_change_requests
        await close_change_requests(db, appt.id, doctor_id)
        record.consultation_completed_at = record.consultation_completed_at or datetime.now(timezone.utc)
        record.consultation_updated_at = datetime.now(timezone.utc)
        await db.flush()
        await db.refresh(appt)

        # Bắn webhook sang dentAI thông báo kết quả khám
        from app.services.dentai_webhook import DentAIWebhookService
        webhook_service = DentAIWebhookService()
        await webhook_service.emit_appointment_updated(appt, db)
        await webhook_service.emit_consultation_completed(appt, record, db)

        # Hộp thư phải được lưu cùng kết luận/outbox; không để commit kết quả rồi
        # mới ghi thông báo, vì retry có thể đã nhận ra kết quả không đổi.
        notification = None
        if self.notification_service:
            version = record.consultation_updated_at.isoformat()
            notification = Notification(
                id=uuid5(record.id, f"consultation-result:{version}:{appt.patient_id}"),
                user_id=appt.patient_id,
                title="Kết quả chẩn đoán đã sẵn sàng",
                content=diagnosis[:100],
                type="APPOINTMENT",
                data={"appointment_id": str(appt.id), "record_id": str(record.id), "result_version": version},
            )
            db.add(notification)
        await db.commit()

        if notification is not None:
            try:
                await self.notification_service.publish(notification)
            except Exception:
                # Đã commit: hộp thư vẫn có dữ liệu khi WS/push mất kết nối.
                # Không ghi nội dung lâm sàng hoặc lỗi dịch vụ ngoài vào log.
                logger.warning("Đã lưu kết quả và thông báo; chưa phát được trực tiếp, hộp thư vẫn tải lại được.")
        return record
