"""Dữ liệu lịch trống được phép trả cho bệnh nhân; không chứa chủ sở hữu slot."""
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from app.models.doctor_time_slot import SlotStatus


class BookingDateOut(BaseModel):
    date: date
    has_available_slot: bool


class BookingDoctorProfileOut(BaseModel):
    doctor_id: UUID
    full_name: str
    specialty: str | None


class BookingDoctorOut(BookingDoctorProfileOut):
    available_slot_count: int
    can_book: bool


class BookingSlotOut(BaseModel):
    start_time: datetime
    end_time: datetime
    status: SlotStatus
    can_book: bool
    unavailable_reason: Literal["past", "too_soon", "booked", "reserved", "blocked"] | None


class DoctorBookingSlotsOut(BaseModel):
    doctor_id: UUID
    target_date: date
    server_time: datetime
    earliest_booking_at: datetime
    slots: list[BookingSlotOut]
