"""Quy tắc giờ hẹn dùng chung cho API danh sách, tham gia và xác nhận vắng."""
import asyncio
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from app.core.config import settings
from app.utils.datetime import as_utc_datetime, as_vietnam_datetime
from app.utils.livekit_client import room_participants, close_room


def clinical_result_condition():
    from sqlalchemy import func, or_
    from app.models.medical_record import MedicalRecord
    return or_(MedicalRecord.consultation_completed_at.is_not(None),
               func.length(func.trim(MedicalRecord.doctor_diagnosis)) > 0,
               func.length(func.trim(MedicalRecord.prescription)) > 0)


CALL_JOIN_LEAD_MINUTES = 10


def call_join_now():
    """Đồng hồ chung cho cửa sổ tham gia ở danh sách và các API cuộc gọi."""
    return datetime.now(timezone.utc)


def current_session(appointment, ongoing):
    return bool(ongoing
                and getattr(ongoing, "schedule_revision", 0) == getattr(appointment, "schedule_revision", 0)
                and getattr(ongoing, "patient_user_id", None) == getattr(appointment, "patient_id", None)
                and getattr(ongoing, "doctor_user_id", None) == getattr(appointment, "doctor_id", None)
                and getattr(ongoing, "ended_at", None) is None
                and getattr(ongoing, "revoked_at", None) is None)


async def doctor_opened_sessions(logs, db):
    """Đọc biên nhận LiveKit có sẵn; không thêm cột hoặc ghi bằng chứng giả."""
    from sqlalchemy import select
    from app.models.livekit_event import LiveKitEvent
    from app.services.livekit_events import ATTENDANCE_EVENTS

    expected = {log.id: f"doctor:{log.doctor_user_id}" for log in logs if log.doctor_user_id is not None}
    if not expected:
        return set()
    events = (await db.execute(select(LiveKitEvent.call_log_id, LiveKitEvent.participant_identity).where(
        LiveKitEvent.call_log_id.in_(expected), LiveKitEvent.event_type.in_(ATTENDANCE_EVENTS),
        LiveKitEvent.participant_identity.in_(set(expected.values())),
    ).distinct())).all()
    return {log_id for log_id, identity in events if identity == expected.get(log_id)}


def time_policy(appointment, *, ongoing=None, now=None, viewer_role="patient", doctor_opened=False):
    now = as_utc_datetime(now if now is not None else call_join_now())
    start = as_utc_datetime(appointment.scheduled_at)
    opens_at = start - timedelta(minutes=CALL_JOIN_LEAD_MINUTES)
    end = start + timedelta(minutes=appointment.duration_minutes or 30)
    deadline = end + timedelta(minutes=settings.APPOINTMENT_GRACE_MINUTES)
    state = getattr(appointment.status, "value", appointment.status)
    overdue = now >= deadline
    valid_session = current_session(appointment, ongoing)
    doctor_opened = valid_session and doctor_opened
    too_early = state == "confirmed" and now < opens_at and viewer_role != "doctor" and not doctor_opened
    attended = valid_session and bool(ongoing.patient_joined_at)
    can_join = state == "confirmed" and not too_early and (not overdue or attended)
    reason = None if can_join else (
        "Bạn có thể tham gia từ 10 phút trước giờ khám hoặc khi bác sĩ đã vào mở phòng. "
        f"Phòng gọi mở lúc {as_vietnam_datetime(opens_at):%H:%M ngày %d/%m/%Y} (GMT+7)."
        if too_early else
        "Lịch hẹn đã quá thời gian tham gia. Vui lòng liên hệ lễ tân để xử lý hoặc đặt lịch mới."
        if state == "confirmed" else "Lịch hẹn không ở trạng thái cho phép tham gia cuộc gọi."
    )
    return dict(scheduled_end_at=as_vietnam_datetime(end),
                attendance_deadline=as_vietnam_datetime(deadline), server_time=as_vietnam_datetime(now),
                join_opens_at=as_vietnam_datetime(opens_at), join_too_early=too_early,
                is_overdue=state == "confirmed" and overdue,
                overdue_unconfirmed=state in {"pending", "rescheduled"} and overdue,
                can_join=can_join, join_block_reason=reason,
                can_mark_no_show=state == "confirmed" and overdue and not attended)


async def observe_doctor(log):
    """Chỉ mở sớm từ identity bác sĩ do LiveKit xác nhận, không từ JWT đã cấp."""
    try:
        identities = await asyncio.wait_for(room_participants(log.room_id), timeout=3)
    except Exception as exc:
        raise HTTPException(503, "Chưa kiểm tra được bác sĩ trong phòng LiveKit. Vui lòng thử lại.") from exc
    return bool(log.doctor_user_id and f"doctor:{log.doctor_user_id}" in identities)


async def observe_patient(log, db):
    """Không tin thời điểm cấp token hoặc thông báo từ trình duyệt là đã tham gia."""
    if log.patient_joined_at:
        return True
    try:
        identities = await asyncio.wait_for(room_participants(log.room_id), timeout=3)
    except Exception as exc:
        raise HTTPException(503, "Chưa kiểm tra được người tham gia LiveKit. Vui lòng thử lại.") from exc
    if log.patient_user_id and f"patient:{log.patient_user_id}" in identities:
        log.patient_joined_at = datetime.now(timezone.utc)
        await db.flush()
        return True
    return False


async def prepare_no_show(appointment, actor, reason, db):
    from sqlalchemy import select
    from app.models.video_call_log import VideoCallLog, VideoCallStatus
    from app.models.medical_record import MedicalRecord

    now = datetime.now(timezone.utc)
    if not time_policy(appointment, now=now)["can_mark_no_show"]:
        raise HTTPException(409, "Chưa hết thời gian cho phép tham gia lịch hẹn.")
    if not (reason or "").strip():
        raise HTTPException(422, "Vui lòng nhập lý do ghi nhận vắng mặt.")
    has_result = await db.scalar(select(MedicalRecord.id).where(
        MedicalRecord.appointment_id == appointment.id, MedicalRecord.deleted_at.is_(None),
        clinical_result_condition(),
    ).limit(1))
    if has_result:
        raise HTTPException(409, "Lịch hẹn đã có nội dung khám của bác sĩ, không thể đánh dấu vắng mặt.")
    attended = await db.scalar(select(VideoCallLog.id).where(
        VideoCallLog.appointment_id == appointment.id, VideoCallLog.patient_joined_at.is_not(None),
        VideoCallLog.schedule_revision == appointment.schedule_revision,
    ).limit(1))
    if attended:
        raise HTTPException(409, "Bệnh nhân đã tham gia phiên tư vấn. Không thể ghi nhận vắng mặt.")
    logs = list((await db.scalars(select(VideoCallLog).where(
        VideoCallLog.appointment_id == appointment.id,
        VideoCallLog.schedule_revision == appointment.schedule_revision,
    ).with_for_update())).all())
    for log in logs:
        if log.ended_at is None and await observe_patient(log, db):
            # Bằng chứng từ LiveKit là dữ kiện đã xảy ra, kể cả thao tác ghi vắng bị từ chối.
            # Tại đây chưa thay đổi status/history/notification/outbox của lịch hẹn.
            await db.commit()
            raise HTTPException(409, "Bệnh nhân đã tham gia phiên tư vấn. Vui lòng kiểm tra lại lịch hẹn.")
    if any(log.patient_token_issued is not False for log in logs):
        # Phòng trống không chứng minh chưa từng tham gia; webhook có thể trễ/mất.
        raise HTTPException(409, "Chưa đủ dữ liệu xác minh lịch sử tham gia cuộc gọi. Tạm thời không thể ghi nhận vắng mặt. Vui lòng thử lại sau hoặc liên hệ lễ tân để đối soát.")
    # Cùng khóa appointment với /video/join: không phát token mới trong lúc xử lý.
    # Đóng phòng chờ trước khi commit; lỗi LiveKit không được báo thành công.
    for log in logs:
        if log.ended_at is not None:
            continue
        try:
            await asyncio.wait_for(close_room(log.room_id), timeout=3)
        except Exception as exc:
            if getattr(exc, "code", None) != "not_found":
                raise HTTPException(503, "Chưa đóng được phòng chờ LiveKit. Vui lòng thử lại.") from exc
        log.revoked_at = log.revoked_at or now
        log.ended_at = now
        log.end_reason = "appointment_no_show"
        log.status = VideoCallStatus.missed
        log.duration_seconds = max(0, int((now - log.started_at).total_seconds())) if log.started_at else 0
    appointment.no_show_history = [*(appointment.no_show_history or []), dict(
        at=now.isoformat(), scheduled_at=appointment.scheduled_at.isoformat(),
        actor_id=str(actor.id), actor_role=actor.role.value, reason=reason.strip(),
        schedule_revision=appointment.schedule_revision)]
