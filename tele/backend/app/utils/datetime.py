from datetime import datetime, timedelta, timezone


VIETNAM_TZ = timezone(timedelta(hours=7), name="Asia/Ho_Chi_Minh")
UTC = timezone.utc


def as_vietnam_datetime(value: datetime) -> datetime:
    """Return a datetime represented in Vietnam time (UTC+07:00).

    Slot rows are legacy wall-clock values without timezone information, so a
    naive value is interpreted as Vietnam local time rather than UTC.
    """
    if value.tzinfo is None:
        return value.replace(tzinfo=VIETNAM_TZ)
    return value.astimezone(VIETNAM_TZ)


def as_utc_datetime(value: datetime) -> datetime:
    """Return a timezone-aware UTC datetime suitable for timestamptz columns."""
    return as_vietnam_datetime(value).astimezone(UTC)


def as_slot_datetime(value: datetime) -> datetime:
    """Return a naive Vietnam wall-clock value for doctor_time_slots."""
    return as_vietnam_datetime(value).replace(tzinfo=None)
