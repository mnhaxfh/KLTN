import uuid
from datetime import datetime, timezone
from fastapi import HTTPException, status
from sqlalchemy import select, update
from app.models.medical_record import MedicalRecord
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog
from app.services.dentai_webhook import DentAIWebhookService
from app.core.booking_policy import booking_window
from app.utils.datetime import as_utc_datetime

# Quy tắc chuyển trạng thái hợp lệ (khớp Hợp đồng 12)
VALID_TRANSITIONS = {
    "pending": {"confirmed", "cancelled", "rescheduled"},
    "confirmed": {"completed", "cancelled", "rescheduled", "no_show"},
    "rescheduled": {"confirmed", "cancelled", "rescheduled"},
    "completed": set(),
    "cancelled": set(),
    "no_show": {"rescheduled", "cancelled"},
}


def doctor_change_now():
    return datetime.now(timezone.utc)


class AppointmentService:
    def __init__(self, appointment_repo, slot_repo, db):
        self.appointment_repo = appointment_repo
        self.slot_repo = slot_repo
        self.db = db

    async def get_doctor_options(self, appointment_id, current_user):
        from app.services.appointment_doctor_change import AppointmentDoctorChangeService
        return await AppointmentDoctorChangeService(
            self.appointment_repo, self.slot_repo, self.db, doctor_change_now,
        ).get_options(appointment_id, current_user)

    async def change_doctor(self, appointment_id, payload, current_user):
        from app.services.appointment_doctor_change import AppointmentDoctorChangeService
        return await AppointmentDoctorChangeService(
            self.appointment_repo, self.slot_repo, self.db, doctor_change_now,
        ).change(appointment_id, payload, current_user)

    async def create_from_time(self, patient_id, target_datetime, reason,
                               chat_session_id=None, twin_id=None, medical_record_id=None, context_ref=None,
                               *, doctor_id, idempotency_key, expected_security_version=None):
        """Chọn đúng bác sĩ, xác nhận ngay và lưu nguyên tử để gửi lại không tạo trùng."""
        from pydantic import ValidationError
        from app.schemas.appointment import AppointmentCreate
        from app.services.appointment_booking import AppointmentBookingService
        try:
            payload = AppointmentCreate(
                doctor_id=doctor_id, scheduled_at=target_datetime, reason=reason,
                chat_session_id=chat_session_id, twin_id=twin_id,
                medical_record_id=medical_record_id, context_ref=context_ref,
            )
            request_key = uuid.UUID(str(idempotency_key))
        except (ValidationError, ValueError, TypeError) as exc:
            raise HTTPException(422, "Thông tin đặt lịch không hợp lệ.") from exc
        return await AppointmentBookingService(
            self.appointment_repo, self.slot_repo, self.db, booking_window,
        ).create(patient_id, payload, request_key, expected_security_version)

    async def update_status(self, appointment_id, payload, current_user):
        """
        - Bác sĩ CHỈ sửa lịch của chính mình.
        - Lễ tân sửa được MỌI lịch hẹn.
        - Huỷ ở BẤT KỲ trạng thái nào đều nhả slot về AVAILABLE.
        """
        appointment = await self.appointment_repo.get(appointment_id, for_update=True)
        if not appointment:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy lịch hẹn")

        # Kiểm tra quyền
        is_owner_doctor = (
            current_user.role == UserRole.doctor
            and appointment.doctor_id == current_user.id
        )
        is_receptionist = current_user.role == UserRole.receptionist
        is_owner_patient = (
            current_user.role == UserRole.patient
            and appointment.patient_id == current_user.id
        )
        # Bệnh nhân CHỈ được phép huỷ lịch của chính mình
        if is_owner_patient and payload.status != "cancelled":
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Bệnh nhân chỉ được phép huỷ lịch hẹn"
            )
        if not (is_owner_doctor or is_receptionist or is_owner_patient):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Bạn không có quyền cập nhật lịch hẹn này"
            )

        current_status = (
            appointment.status.value
            if hasattr(appointment.status, "value")
            else appointment.status
        )
        patient_cancel = is_owner_patient and payload.status == "cancelled"
        if patient_cancel and current_status == "cancelled":
            # Khóa lịch đã tuần tự hóa các lượt gửi. Mất ACK/gửi đồng thời
            # cùng nội dung chỉ đọc kết quả đã lưu, không phát sinh lần hủy mới.
            if (appointment.cancellation_source == "patient"
                    and appointment.cancelled_by_id == current_user.id
                    and appointment.cancel_reason == payload.cancel_reason):
                return appointment
            raise HTTPException(409, "Lịch đã được hủy với nội dung khác. Vui lòng tải lại kết quả.")
        if is_owner_doctor and payload.status in {"cancelled", "rescheduled"}:
            raise HTTPException(403, "Bác sĩ cần gửi yêu cầu điều chỉnh để lễ tân xử lý.")
        if is_receptionist and current_status == "confirmed" and payload.status in {"cancelled", "rescheduled"}:
            raise HTTPException(409, "Lịch đã xác nhận phải dùng phương án có quyết định bệnh nhân hoặc chức năng hủy do cơ sở.")
        if is_owner_patient and current_status == "no_show":
            raise HTTPException(409, "Lịch đã được ghi nhận vắng mặt. Vui lòng liên hệ lễ tân để xử lý hoặc đặt lịch mới.")

        if current_user.role == UserRole.doctor and current_status in {"pending", "rescheduled"}:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Lịch hẹn phải được lễ tân xác nhận trước khi bàn giao cho bác sĩ",
            )

        # Kiểm tra state machine
        allowed = VALID_TRANSITIONS.get(current_status, set())
        if payload.status not in allowed:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f"Không thể chuyển từ '{current_status}' sang '{payload.status}'"
            )

        from app.services.appointment_attendance import time_policy, prepare_no_show
        if payload.status == "confirmed" and time_policy(appointment)["overdue_unconfirmed"]:
            raise HTTPException(409, "Lịch hẹn đã quá giờ. Vui lòng đổi sang khung giờ mới trước khi xác nhận.")
        if payload.status == "no_show":
            await prepare_no_show(appointment, current_user, payload.no_show_reason, self.db)

        if is_owner_patient:
            # Join and cancellation lock the same appointment first. Keep the
            # booking intact after a call starts, including while its doctor
            # is finishing the record after the room has closed.
            started_call = await self.db.scalar(
                select(VideoCallLog.id).where(
                    VideoCallLog.appointment_id == appointment.id,
                    VideoCallLog.started_at.is_not(None),
                ).limit(1)
            )
            if started_call is not None:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    "Phiên tư vấn đã bắt đầu. Vui lòng liên hệ lễ tân để xử lý lịch hẹn.",
                )

        # Đổi lịch nguyên tử: giữ slot mới trước, sau đó mới nhả slot cũ.
        if payload.status == "rescheduled":
            if as_utc_datetime(payload.scheduled_at) == as_utc_datetime(appointment.scheduled_at):
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    "Giờ khám mới phải khác giờ hiện tại. Vui lòng dùng chức năng đổi bác sĩ nếu cần giữ nguyên giờ.",
                )
            # Đặt mới cũng khóa User: hai lịch khác nhau của cùng bệnh nhân
            # không được kiểm tra giờ trống rồi cùng ghi vào một khoảng giờ.
            await self.db.execute(select(User.id).where(
                User.id == appointment.patient_id,
            ).with_for_update(of=User))
            new_slot = await self.slot_repo.reserve_and_confirm_by_time(
                payload.scheduled_at, appointment.patient_id
            )
            if not new_slot:
                await self.db.rollback()
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    "Khung giờ mới đã hết chỗ, vui lòng chọn giờ khác.",
                )
            try:
                await self.appointment_repo.require_patient_available(
                    appointment.patient_id, new_slot.start_time, new_slot.end_time,
                    exclude_id=appointment.id,
                )
            except HTTPException:
                await self.db.rollback()
                raise
            old_slot_id = appointment.slot_id
            appointment.slot_id = new_slot.id
            appointment.doctor_id = new_slot.doctor_id
            appointment.scheduled_at = as_utc_datetime(new_slot.start_time)
            appointment.schedule_revision += 1
            appointment.duration_minutes = int(
                (new_slot.end_time - new_slot.start_time).total_seconds() // 60
            )
            if old_slot_id:
                await self.slot_repo.release(old_slot_id, commit=False)

        # Nhả slot khi huỷ (bất kể trạng thái trước đó)
        if payload.status == "cancelled" and appointment.slot_id:
            await self.slot_repo.release(appointment.slot_id, commit=False)

        # Gỡ appointment_id khỏi record dentAI nếu bác sĩ chưa khám
        # Điều kiện: source='dentai' + doctor_id IS NULL (chưa có bác sĩ xác nhận kết quả)
        # Commit chung bên dưới — 1 transaction duy nhất
        if payload.status == "cancelled":
            await self.db.execute(
                update(MedicalRecord)
                .where(
                    MedicalRecord.appointment_id == appointment_id,
                    MedicalRecord.doctor_id.is_(None),
                    MedicalRecord.source == "dentai",
                )
                .values(appointment_id=None)
            )

        appointment.status = payload.status
        if payload.status == "cancelled":
            appointment.cancellation_source = "patient" if is_owner_patient else "provider"
            appointment.cancelled_by_id = current_user.id
        from app.services.appointment_change_lifecycle import close_change_requests
        await close_change_requests(self.db, appointment.id, current_user.id)
        if payload.cancel_reason:
            appointment.cancel_reason = payload.cancel_reason
        no_show_notifications = []
        if payload.status == "no_show":
            from app.models.notification import Notification
            for recipient in {appointment.patient_id, appointment.doctor_id}:
                notification = Notification(user_id=recipient,
                    title="Lịch tư vấn được ghi nhận vắng mặt",
                    content="Bệnh nhân không tham gia lịch đã xác nhận. Vui lòng liên hệ lễ tân nếu cần hỗ trợ.",
                    type="APPOINTMENT", data={"appointment_id": str(appointment.id), "status": "no_show"})
                self.db.add(notification)
                no_show_notifications.append(notification)
        cancel_notifications = []
        try:
            await self.db.flush()
            await self.db.refresh(appointment)
            if patient_cancel:
                from app.services.appointment_change_notifications import stage_notifications
                cancel_notifications = await stage_notifications(
                    self.db, appointment, appointment.doctor_id, "cancelled")
                # Hộp thư Tele đã được lưu trong cùng giao dịch. dentAI chỉ
                # nhận trạng thái, không tạo thêm thông báo projection trùng.
                await DentAIWebhookService().emit_appointment_updated(
                    appointment, self.db, notification_source="tele")
            else:
                await DentAIWebhookService().emit_appointment_updated(appointment, self.db)
            await self.db.commit()
        except Exception:
            await self.db.rollback()
            raise
        await self.db.refresh(appointment)
        await self.db.refresh(appointment, attribute_names=["doctor", "patient", "medical_records"])

        if patient_cancel:
            from app.services.appointment_change_notifications import publish_notifications
            await publish_notifications(self.db, cancel_notifications)
            return appointment

        # Thông báo để các màn hình tự cập nhật theo đúng luồng nghiệp vụ.
        from app.repositories.notification_repository import NotificationRepository
        from app.repositories.device_token_repository import DeviceTokenRepository
        from app.services.notification_service import NotificationService

        notifier = NotificationService(
            NotificationRepository(self.db), DeviceTokenRepository(self.db)
        )
        if no_show_notifications:
            import logging
            for notification in no_show_notifications:
                try:
                    await notifier.publish(notification)
                except Exception:
                    # DB/outbox đã commit; không trả 500 khiến người dùng gửi lại.
                    logging.getLogger(__name__).warning("Thông báo vắng mặt đã lưu; chưa phát được realtime.")
            return appointment
        labels = {
            "confirmed": "đã được xác nhận",
            "cancelled": "đã bị huỷ",
            "rescheduled": "đã được đổi giờ",
            "completed": "đã hoàn thành",
            "no_show": "được ghi nhận vắng mặt",
        }
        message = f"Lịch hẹn {labels.get(payload.status, 'đã được cập nhật')}."
        await notifier.notify(
            appointment.patient_id,
            "Cập nhật lịch tư vấn",
            message,
            "APPOINTMENT",
            {"appointment_id": str(appointment.id), "status": payload.status},
        )
        if payload.status == "confirmed":
            await notifier.notify(
                appointment.doctor_id,
                "Bạn có lịch tư vấn mới",
                f"Lịch với {appointment.patient_name or 'bệnh nhân'} đã được lễ tân xác nhận.",
                "APPOINTMENT",
                {"appointment_id": str(appointment.id), "status": payload.status},
            )
        return appointment
