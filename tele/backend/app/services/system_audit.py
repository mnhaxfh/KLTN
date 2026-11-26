"""Chỉ ghi nghiệp vụ Tele; tuyệt đối không đọc body/query/token."""
import logging
from uuid import UUID
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker

from app.core.config import settings
from app.models.system_audit_log import SystemAuditLog

logger = logging.getLogger(__name__)

# Dependency get_db có thể còn giữ kết nối khi middleware ghi log. Pool riêng
# tránh các request giữ hết pool nghiệp vụ rồi cùng chờ thêm kết nối ghi nhật ký.
_audit_engine = create_async_engine(settings.DATABASE_URL, pool_size=2, max_overflow=3, pool_timeout=2,
                                    connect_args={"timeout": 3, "command_timeout": 3})
AsyncSessionLocal = async_sessionmaker(_audit_engine, expire_on_commit=False)


async def close_audit_store():
    await _audit_engine.dispose()

# Mã này mô tả hành động HTTP. Cấp token vào phòng không xác nhận RTC đã kết nối.
EVENTS = {
    ("GET", "/appointments/{appointment_id}/clinical-context"): ("business", "record_context_view", "Xem ngữ cảnh bệnh án"),
    ("GET", "/media/appointments/{appointment_id}/assets/{asset_id}"): ("business", "record_asset_view", "Xem ảnh gắn với lịch khám"),
    ("GET", "/medical-records/by-patient/{patient_id}"): ("business", "patient_records_view", "Xem lịch sử bệnh án bệnh nhân"),
    ("GET", "/media/medical-records/{record_id}/images/{image_index}"): ("business", "record_image_view", "Xem ảnh bệnh án"),
    ("GET", "/media/medical-records/{record_id}/dentai-images/{image_index}"): ("business", "record_dentai_image_view", "Xem ảnh bệnh án dentAI"),
    ("POST", "/appointment-change-requests/{request_id}/proposals"): ("business", "appointment_change_propose", "Gửi phương án điều chỉnh lịch khám"),
    ("POST", "/appointment-change-proposals/{proposal_id}/withdraw"): ("business", "appointment_change_proposal_withdraw", "Thu hồi phương án điều chỉnh"),
    ("POST", "/appointment-change-proposals/{proposal_id}/decision"): ("business", "appointment_change_decide", "Phản hồi phương án điều chỉnh"),
    ("POST", "/appointment-change-proposals/{proposal_id}/phone-decision"): ("business", "appointment_change_phone_decide", "Ghi nhận quyết định qua điện thoại"),
    ("POST", "/appointments/{appointment_id}/provider-cancel"): ("business", "appointment_provider_cancel", "Hủy lịch do cơ sở không thể tiếp nhận"),
    ("POST", "/appointments/{appointment_id}/change-requests"): ("business", "appointment_change_request_create", "Gửi yêu cầu điều chỉnh lịch khám"),
    ("POST", "/appointment-change-requests/{request_id}/receive"): ("business", "appointment_change_request_receive", "Tiếp nhận yêu cầu điều chỉnh lịch khám"),
    ("POST", "/appointment-change-requests/{request_id}/withdraw"): ("business", "appointment_change_request_withdraw", "Rút yêu cầu điều chỉnh lịch khám"),
    ("POST", "/appointment-change-requests/{request_id}/reject"): ("business", "appointment_change_request_reject", "Từ chối yêu cầu điều chỉnh lịch khám"),
    ("POST", "/appointments"): ("business", "appointment_create", "Đặt lịch khám"),
    ("PUT", "/appointments/{appointment_id}/status"): ("business", "appointment_update", "Cập nhật trạng thái hoặc đổi lịch khám"),
    ("PUT", "/appointments/{appointment_id}/doctor"): ("business", "appointment_doctor_change", "Đổi bác sĩ phụ trách lịch khám"),
    ("POST", "/doctor/diagnose"): ("business", "consultation_complete", "Lưu kết quả tư vấn"),
    ("POST", "/video/join"): ("business", "call_join", "Yêu cầu vào phòng gọi"),
    ("POST", "/video/end"): ("business", "call_end", "Kết thúc phòng gọi"),
    ("POST", "/schedule/workdays"): ("business", "schedule_create", "Đăng ký ngày trực"),
    ("DELETE", "/schedule/workdays/{schedule_id}"): ("business", "schedule_delete", "Xoá ngày trực"),
    ("PUT", "/schedule/workdays/bulk-month"): ("business", "schedule_bulk_update", "Nhập hoặc cập nhật lịch trực tháng"),
    ("PUT", "/schedule/slots/{slot_id}/block"): ("business", "slot_block", "Khoá khung giờ khám"),
    ("PUT", "/schedule/slots/{slot_id}/unblock"): ("business", "slot_unblock", "Mở khung giờ khám"),
    ("PUT", "/medical-records/{record_id}"): ("business", "record_update", "Cập nhật bệnh án"),
    ("POST", "/medical-records/{record_id}/upload-pdf"): ("business", "record_pdf_upload", "Tải PDF bệnh án lên"),
    ("GET", "/media/medical-records/{record_id}/pdf"): ("business", "record_pdf_download", "Tải PDF bệnh án về"),
    ("GET", "/medical-records/{record_id}"): ("business", "record_view", "Xem bệnh án"),
    ("POST", "/calls/{appointment_id}/summarize"): ("business", "call_summarize", "Tóm tắt cuộc tư vấn"),
}
ACTION_LABELS = {v[1]: v[2] for v in EVENTS.values()}
BUSINESS_ACTIONS = frozenset(ACTION_LABELS)
CATEGORY_LABELS = {"business": "Nghiệp vụ", "error": "Lỗi nghiệp vụ"}
RESULT_COUNTS = frozenset({"year", "month", "days_requested", "added_count", "removed_count", "failed_count", "record_count"})


def remember_actor(request, user):
    if request is not None and user is not None:
        external_id = getattr(user, "external_user_id", None)
        request.state.audit_actor = {
            "actor_id": user.id,
            "actor_label": external_id or getattr(user, "email", str(user.id)),
            "external_user_id": external_id,
        }


def remember_result(request, *, target_id=None, **counts):
    """Caller chỉ truyền UUID và số đếm, không truyền request body hay lỗi chi tiết."""
    if request is not None:
        if target_id is not None:
            request.state.audit_target_id = target_id
        request.state.audit_result = counts


def safe_result_detail(values):
    if not isinstance(values, dict):
        return {}
    return {key: value for key, value in values.items()
            if key in RESULT_COUNTS and type(value) is int and 0 <= value <= 1000000}


def outcome_for(status_code, detail):
    if status_code is None:
        return "Bản ghi cũ", "secondary"
    if status_code >= 400:
        return "Thất bại", "danger"
    if detail.get("failed_count", 0):
        if detail.get("added_count", 0) + detail.get("removed_count", 0):
            return "Thành công một phần", "warning"
        return "Thất bại", "danger"
    return "Thành công", "success"


def audit_values(request, status_code):
    from app.core.config import settings
    matched = request.scope.get("route")
    route = getattr(matched, "path", "")
    relative = route.removeprefix(settings.API_V1_PREFIX).rstrip("/")
    event = EVENTS.get((request.method, relative))
    if not event:
        return None
    actor = getattr(request.state, "audit_actor", {})
    target = getattr(request.state, "audit_target_id", None)
    if target is None:
        target = next((request.path_params[k] for k in ("appointment_id", "record_id", "patient_id", "schedule_id", "slot_id", "doctor_id") if k in request.path_params), None)
    # Chỉ lưu UUID hợp lệ, không lưu path do người dùng nhập hay dữ liệu lâm sàng.
    try:
        target = str(UUID(str(target))) if target is not None else None
    except (ValueError, TypeError):
        target = None
    detail = safe_result_detail(getattr(request.state, "audit_result", {}))
    failed = status_code >= 500 or detail.get("failed_count", 0) > 0
    return dict(actor_id=actor.get("actor_id"), actor_label=actor.get("actor_label", "anonymous"),
                external_user_id=actor.get("external_user_id"), category="error" if failed else event[0],
                action=event[1], target_id=target, method=request.method, route=settings.API_V1_PREFIX + relative,
                status_code=status_code, result_detail=detail)


async def record_request(request, status_code):
    values = None
    try:
        values = audit_values(request, status_code)
        if values is None:
            return
        async with AsyncSessionLocal() as db:
            db.add(SystemAuditLog(**values))
            await db.commit()
    except Exception:
        # Thao tác nghiệp vụ có thể đã commit. Không trả 500 khiến người dùng gửi lại.
        logger.exception("Không lưu được nhật ký Tele: action=%s status=%s", values["action"] if values else "unknown", status_code)
