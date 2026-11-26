"""Hạn xác nhận cho ĐC-02; tạo yêu cầu không đồng nghĩa áp dụng phương án."""
from datetime import timedelta

from app.utils.datetime import as_utc_datetime


def proposal_confirmation_deadline(original_start, proposed_start):
    original, proposed = as_utc_datetime(original_start), as_utc_datetime(proposed_start)
    if proposed == original:
        return original - timedelta(minutes=30)
    return min(original, proposed) - timedelta(minutes=60)
