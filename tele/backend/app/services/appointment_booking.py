"""Tạo lịch đã xác nhận theo bác sĩ bệnh nhân chọn, trong một giao dịch."""
import hashlib
import json
import logging
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.access_policy import eligible_doctor_ids, local_auth_allowed, require_allowed_identity
from app.core.booking_policy import BOOKING_MIN_LEAD_MINUTES
from app.models.appointment import Appointment, AppointmentStatus
from app.models.chat_session import ChatSession
from app.models.doctor_digital_twin import DoctorDigitalTwin
from app.models.medical_record import MedicalRecord
from app.models.notification import Notification
from app.models.user import User, UserRole
from app.repositories.booking_request_repository import BookingRequestRepository
from app.repositories.device_token_repository import DeviceTokenRepository
from app.repositories.notification_repository import NotificationRepository
from app.services.dentai_webhook import DentAIWebhookService
from app.services.notification_service import NotificationService
from app.utils.datetime import as_utc_datetime


logger = logging.getLogger(__name__)


class AppointmentBookingService:
    def __init__(self, appointment_repo, slot_repo, db, clock):
        self.appointment_repo, self.slot_repo, self.db = appointment_repo, slot_repo, db
        self.clock = clock

    async def create(self, patient_id, payload, request_key, expected_security_version=None):
        fingerprint = hashlib.sha256(json.dumps(
            payload.model_dump(mode="json"), ensure_ascii=False, sort_keys=True,
            separators=(",", ":"),
        ).encode()).hexdigest()
        notifications = []
        try:
            booking, inserted = await BookingRequestRepository(self.db).claim(patient_id, request_key, fingerprint)
            # Cùng thứ tự với luồng gọi; không giữ User A rồi đợi User B theo thứ tự ngược.
            users = {user.id: user for user in (await self.db.scalars(
                select(User).where(User.id.in_([patient_id, payload.doctor_id])).order_by(User.id)
                .with_for_update().execution_options(populate_existing=True)
            )).all()}
            patient = users.get(patient_id)
            if (patient is None or not patient.is_active or patient.role != UserRole.patient
                    or (expected_security_version is not None and patient.security_version != expected_security_version)):
                raise HTTPException(401, "Tài khoản hoặc phiên đăng nhập không còn hợp lệ.")
            require_allowed_identity(patient)
            if booking.payload_hash != fingerprint:
                raise HTTPException(409, "Khóa đặt lịch đã được dùng với nội dung khác. Vui lòng tạo yêu cầu mới.")
            if not inserted:
                appointment_id = booking.appointment_id
                appointment = await self.appointment_repo.get(appointment_id) if appointment_id else None
                if appointment is None or appointment.patient_id != patient_id:
                    raise HTTPException(409, "Không thể phát lại yêu cầu đặt lịch này. Vui lòng liên hệ lễ tân.")
                # Kết thúc transaction chỉ đọc. Session ứng dụng có expire_on_commit=False;
                # rollback ở đây sẽ expire cả User auth và làm serializer truy cập ORM đồng bộ.
                await self.db.commit()
                return appointment

            _, earliest = self.clock()
            if payload.scheduled_at < earliest:
                raise HTTPException(400, f"Vui lòng đặt lịch trước giờ khám ít nhất {BOOKING_MIN_LEAD_MINUTES} phút.")
            slot = await self.slot_repo.reserve_for_doctor(
                payload.scheduled_at, patient_id, payload.doctor_id, not_before=earliest,
            )
            if slot is None:
                raise HTTPException(409, "Bác sĩ không còn khung giờ này. Vui lòng chọn lại bác sĩ hoặc giờ khám.")
            # Lịch trực có thể vừa được giao dịch khác giữ khóa; tính lại sau khi đợi.
            _, earliest_after_lock = self.clock()
            if as_utc_datetime(slot.start_time) < earliest_after_lock:
                raise HTTPException(400, f"Vui lòng đặt lịch trước giờ khám ít nhất {BOOKING_MIN_LEAD_MINUTES} phút.")

            await self.appointment_repo.require_patient_available(
                patient_id, slot.start_time, slot.end_time,
            )

            twin_id = await self.validate_chat_context(patient_id, payload)
            appointment = Appointment(
                id=uuid4(), patient_id=patient_id, doctor_id=slot.doctor_id, slot_id=slot.id,
                twin_id=twin_id, chat_session_id=payload.chat_session_id,
                scheduled_at=as_utc_datetime(slot.start_time),
                duration_minutes=int((slot.end_time - slot.start_time).total_seconds() // 60),
                reason=payload.reason, status=AppointmentStatus.confirmed,
            )
            self.db.add(appointment)
            await self.attach_ai_context(appointment, payload)
            await self.db.flush()
            await self.db.refresh(appointment)
            await DentAIWebhookService().emit_appointment_created(appointment, self.db)
            notifications = await self.create_notifications(appointment)
            booking.appointment_id = appointment.id
            await self.db.flush()
            # Tải dữ liệu trả về trước commit; lỗi DB ở đây vẫn rollback toàn bộ.
            appointment = await self.appointment_repo.get(appointment.id)
            _, earliest_before_commit = self.clock()
            if appointment.scheduled_at < earliest_before_commit:
                raise HTTPException(400, f"Vui lòng đặt lịch trước giờ khám ít nhất {BOOKING_MIN_LEAD_MINUTES} phút.")
            await self.db.commit()
        except Exception:
            await self.db.rollback()
            raise

        # Kênh phát trực tiếp dùng session riêng; lỗi đọc FCM token không làm
        # session trả kết quả HTTP rơi vào trạng thái transaction bị hỏng.
        sessions = async_sessionmaker(bind=self.db.bind, expire_on_commit=False)
        for notification in notifications:
            try:
                async with sessions() as notification_db:
                    notifier = NotificationService(
                        NotificationRepository(notification_db), DeviceTokenRepository(notification_db),
                    )
                    await notifier.publish(notification)
            except Exception:
                # Thông báo đã lưu bền vững; lỗi WS/FCM không đổi kết quả đặt thành công.
                logger.warning("Lịch đã xác nhận và thông báo đã lưu; chưa phát được thông báo trực tiếp.")
        return appointment

    async def validate_chat_context(self, patient_id, payload):
        twin_id = payload.twin_id
        if payload.chat_session_id:
            session = await self.db.scalar(select(ChatSession).where(
                ChatSession.id == payload.chat_session_id, ChatSession.patient_id == patient_id,
            ).with_for_update().execution_options(populate_existing=True))
            if session is None:
                raise HTTPException(404, "Không tìm thấy phiên tư vấn của bạn.")
            if twin_id is not None and twin_id != session.twin_id:
                raise HTTPException(400, "Bác sĩ AI không khớp với phiên tư vấn đính kèm.")
            twin_id = session.twin_id
        if twin_id:
            twin = await self.db.scalar(select(DoctorDigitalTwin).where(
                DoctorDigitalTwin.id == twin_id, DoctorDigitalTwin.is_active.is_(True),
                DoctorDigitalTwin.doctor_id.in_(eligible_doctor_ids()),
            ))
            if twin is None:
                raise HTTPException(404, "Không tìm thấy bác sĩ AI đang hoạt động.")
        return twin_id

    async def attach_ai_context(self, appointment, payload):
        if not payload.medical_record_id:
            if payload.context_ref:
                raise HTTPException(400, "Vui lòng chọn hồ sơ AI chứa ảnh đính kèm.")
            return
        record = await self.db.scalar(select(MedicalRecord).where(
            MedicalRecord.id == payload.medical_record_id,
            MedicalRecord.patient_id == appointment.patient_id,
            MedicalRecord.deleted_at.is_(None),
        ).with_for_update().execution_options(populate_existing=True))
        if record is None:
            raise HTTPException(404, "Không tìm thấy hồ sơ AI của bạn.")
        from app.services.ai_case_context import require_booking_eligible
        await require_booking_eligible(record, appointment, self.db)
        metadata = record.ai_result_metadata if isinstance(record.ai_result_metadata, dict) else {}
        images = metadata.get("images", [])
        refs = [{"case_ref": image["case_ref"], "image_ref": image["image_ref"]}
                for image in (images if isinstance(images, list) else [])
                if isinstance(image, dict) and isinstance(image.get("case_ref"), str)
                and image["case_ref"].strip() and isinstance(image.get("image_ref"), str)
                and image["image_ref"].strip()]
        if payload.context_ref:
            context = payload.context_ref.model_dump()
            if context not in refs:
                raise HTTPException(400, "Ảnh được chọn không thuộc hồ sơ đính kèm.")
            appointment.sync_context = context
        elif refs:
            appointment.sync_context = refs[0]
        attachable = (record.appointment_id is None and record.doctor_id is None
                      and not record.doctor_diagnosis and not record.prescription
                      and not record.pdf_url and not record.consultation_completed_at)
        if attachable:
            record.appointment_id = appointment.id
        elif not appointment.sync_context:
            raise HTTPException(409, "Hồ sơ đã được sử dụng; vui lòng chọn kết quả AI có tham chiếu ảnh hợp lệ.")

    async def create_notifications(self, appointment):
        conditions = [User.role == UserRole.receptionist, User.is_active.is_(True)]
        if not local_auth_allowed():
            from sqlalchemy import func
            conditions.extend([User.identity_source == "dentai", User.external_user_id.is_not(None),
                               func.length(func.trim(User.external_user_id)) > 0])
        receptionists = set((await self.db.scalars(select(User.id).where(*conditions))).all())
        recipients = {appointment.patient_id, appointment.doctor_id, *receptionists}
        notifications = []
        for recipient_id in sorted(recipients, key=str):
            notification = Notification(
                user_id=recipient_id, title="Lịch tư vấn đã được xác nhận",
                content="Lịch tư vấn đã được đặt thành công với bác sĩ và giờ khám đã chọn.",
                type="APPOINTMENT", data={"appointment_id": str(appointment.id), "status": "confirmed"},
            )
            self.db.add(notification)
            notifications.append(notification)
        return notifications
