import uuid
from fastapi import HTTPException, status
from sqlalchemy import select, update
from app.models.appointment import Appointment
from app.models.medical_record import MedicalRecord
from app.models.user import UserRole

# Quy tắc chuyển trạng thái hợp lệ
VALID_TRANSITIONS = {
    "pending":   {"confirmed", "cancelled"},
    "confirmed": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}


class AppointmentService:
    def __init__(self, appointment_repo, slot_repo, db):
        self.appointment_repo = appointment_repo
        self.slot_repo = slot_repo
        self.db = db

    async def create_from_time(self, patient_id, target_datetime, reason,
                                chat_session_id=None, twin_id=None, medical_record_id=None):
        """
        Bệnh nhân chỉ gửi ngày giờ — bác sĩ do backend tự ghép.
        Appointment khởi tạo ở trạng thái pending.
        Nếu có medical_record_id (kết quả AI), liên kết với lịch hẹn.
        """
        slot = await self.slot_repo.reserve_and_confirm_by_time(target_datetime, patient_id)
        if not slot:
            await self.db.rollback()
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "Giờ này đã hết chỗ, vui lòng chọn giờ khác."
            )

        appointment = Appointment(
            id=uuid.uuid4(),
            patient_id=patient_id,
            doctor_id=slot.doctor_id,        # bác sĩ được ghép tự động
            slot_id=slot.id,
            twin_id=twin_id,
            chat_session_id=chat_session_id,
            scheduled_at=slot.start_time,
            duration_minutes=int(
                (slot.end_time - slot.start_time).total_seconds() // 60
            ),
            reason=reason,
            # status mặc định = "pending" theo model — KHÔNG tự confirmed
        )
        self.db.add(appointment)

        # Liên kết với hồ sơ bệnh án AI nếu được chỉ định
        if medical_record_id:
            try:
                rec_uuid = uuid.UUID(str(medical_record_id))
                rec_stmt = select(MedicalRecord).where(
                    MedicalRecord.id == rec_uuid,
                    MedicalRecord.patient_id == patient_id,
                    MedicalRecord.deleted_at.is_(None),
                )
                rec_res = await self.db.execute(rec_stmt)
                record = rec_res.scalar_one_or_none()
                if record:
                    record.appointment_id = appointment.id
            except (ValueError, TypeError):
                pass

        await self.db.commit()   # 1 transaction: UPDATE slot + INSERT appointment (+ UPDATE record)
        await self.db.refresh(appointment)
        return appointment

    async def update_status(self, appointment_id, payload, current_user):
        """
        - Bác sĩ CHỈ sửa lịch của chính mình.
        - Lễ tân sửa được MỌI lịch hẹn.
        - Huỷ ở BẤT KỲ trạng thái nào đều nhả slot về AVAILABLE.
        """
        appointment = await self.appointment_repo.get(appointment_id)
        if not appointment:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy lịch hẹn")

        # Kiểm tra quyền
        is_owner_doctor = (
            current_user.role == UserRole.doctor
            and appointment.doctor_id == current_user.id
        )
        is_receptionist = current_user.role == UserRole.receptionist
        if not (is_owner_doctor or is_receptionist):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Bạn không có quyền cập nhật lịch hẹn này"
            )

        current_status = (
            appointment.status.value
            if hasattr(appointment.status, "value")
            else appointment.status
        )

        # Kiểm tra state machine
        allowed = VALID_TRANSITIONS.get(current_status, set())
        if payload.status not in allowed:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f"Không thể chuyển từ '{current_status}' sang '{payload.status}'"
            )

        # Nhả slot khi huỷ (bất kể trạng thái trước đó)
        if payload.status == "cancelled" and appointment.slot_id:
            await self.slot_repo.release(appointment.slot_id)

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
        if payload.cancel_reason:
            appointment.cancel_reason = payload.cancel_reason
        await self.db.commit()
        await self.db.refresh(appointment)
        return appointment
