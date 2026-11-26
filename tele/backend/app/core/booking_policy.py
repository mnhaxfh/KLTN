"""Quy tắc đọc lịch trống cho luồng đặt lịch chọn bác sĩ."""
from datetime import datetime, timedelta, timezone

from app.models.doctor_time_slot import SlotStatus
from app.utils.datetime import as_utc_datetime


BOOKING_MIN_LEAD_MINUTES = 5


def booking_window() -> tuple[datetime, datetime]:
    now = datetime.now(timezone.utc)
    return now, now + timedelta(minutes=BOOKING_MIN_LEAD_MINUTES)


def slot_unavailable_reason(
    status: str, start_time: datetime, *, now: datetime, earliest_booking_at: datetime,
) -> str | None:
    # Trạng thái lưu trong DB luôn được ưu tiên; không tự nhả slot RESERVED.
    if status == SlotStatus.booked:
        return "booked"
    if status == SlotStatus.reserved:
        return "reserved"
    if status == SlotStatus.blocked:
        return "blocked"
    start = as_utc_datetime(start_time)
    if start < now:
        return "past"
    if start < earliest_booking_at:
        return "too_soon"
    return None
