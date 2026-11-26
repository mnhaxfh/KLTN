"""Khóa gửi lại yêu cầu đặt lịch, lưu cùng giao dịch tạo lịch hẹn."""
from sqlalchemy import Column, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from app.db.database import Base


class AppointmentBookingRequest(Base):
    __tablename__ = "appointment_booking_requests"

    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.patient_id"), primary_key=True)
    request_key = Column(UUID(as_uuid=True), primary_key=True)
    payload_hash = Column(String(64), nullable=False)
    # Chỉ NULL trong giao dịch đang tạo. Lỗi/crash trước commit sẽ rollback cả hàng này.
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
