"""Chỉ cho phép một đích nội bộ cụ thể, không nhận URL/chủ tài khoản từ client."""
import re

FOCUSED_APPOINTMENT = re.compile(r"/appointments\?appointment_id=[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
CHANGE_ACTIONS = {"change_requested", "change_received", "change_request_rejected", "change_request_withdrawn",
    "change_superseded", "change_proposed", "change_withdrawn", "change_rejected", "change_expired",
    "change_unavailable", "doctor_changed", "rescheduled", "cancelled"}


def focused_appointment_path(value):
    return value if isinstance(value, str) and FOCUSED_APPOINTMENT.fullmatch(value) else None


def notification_target(type_, data, role):
    if type_ != "APPOINTMENT":
        return ""
    if role == "admin":
        return "/receptionist/schedules"
    if isinstance(data, dict) and isinstance(data.get("action"), str) and data["action"] in CHANGE_ACTIONS:
        target = focused_appointment_path("/appointments?appointment_id=" + str(data.get("appointment_id", "")))
        if target:
            return target
    return "/appointments"
