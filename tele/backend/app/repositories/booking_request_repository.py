"""Giành khóa yêu cầu bằng unique PostgreSQL; không commit bên trong repository."""
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.models.appointment_booking_request import AppointmentBookingRequest


class BookingRequestRepository:
    def __init__(self, db):
        self.db = db

    async def claim(self, patient_id, request_key, payload_hash):
        inserted = await self.db.scalar(
            insert(AppointmentBookingRequest)
            .values(patient_id=patient_id, request_key=request_key, payload_hash=payload_hash)
            .on_conflict_do_nothing(index_elements=["patient_id", "request_key"])
            .returning(AppointmentBookingRequest.request_key)
        )
        # ON CONFLICT đợi transaction cùng khóa hoàn tất; đọc sau đó lấy kết quả đã commit.
        row = await self.db.scalar(select(AppointmentBookingRequest).where(
            AppointmentBookingRequest.patient_id == patient_id,
            AppointmentBookingRequest.request_key == request_key,
        ).with_for_update().execution_options(populate_existing=True))
        return row, inserted is not None
