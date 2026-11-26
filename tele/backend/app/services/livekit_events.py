"""Nhận sự kiện đã xác thực, chống trùng và lưu bằng chứng đúng phiên gọi."""
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.models.appointment import Appointment
from app.models.livekit_event import LiveKitEvent
from app.models.video_call_log import VideoCallLog, VideoCallStatus

EVENTS = frozenset({"participant_joined", "participant_left", "participant_connection_aborted",
                    "track_published", "track_unpublished", "room_started", "room_finished"})
ATTENDANCE_EVENTS = frozenset({"participant_joined", "track_published"})


async def receive_event(event, payload_hash, db):
    if event.event not in EVENTS:
        return {"status": "ignored"}
    if not (0 < len(event.id) <= 128 and 0 < len(event.room.name) <= 255
            and len(event.participant.identity) <= 255 and event.created_at > 0):
        raise HTTPException(400, "Sự kiện LiveKit thiếu hoặc sai định danh/thời điểm.")
    try:
        occurred_at = datetime.fromtimestamp(event.created_at, timezone.utc)
    except (ValueError, OverflowError, OSError) as exc:
        raise HTTPException(400, "Thời điểm sự kiện LiveKit không hợp lệ.") from exc
    # Room được tạo trước log nhưng JWT chỉ trả sau khi log đã commit.
    reference = (await db.execute(select(VideoCallLog.id, VideoCallLog.appointment_id).where(
        VideoCallLog.room_id == event.room.name))).one_or_none()
    if reference is None:
        return {"status": "ignored"}
    # Cùng thứ tự khóa với join/ghi vắng/đổi lịch, tránh deadlock và ghi đè trạng thái.
    await db.execute(select(Appointment.id).where(Appointment.id == reference.appointment_id).with_for_update())
    log = await db.scalar(select(VideoCallLog).where(VideoCallLog.id == reference.id).with_for_update()
                          .execution_options(populate_existing=True))
    inserted = await db.scalar(insert(LiveKitEvent).values(
        event_id=event.id, payload_hash=payload_hash, event_type=event.event, call_log_id=log.id,
        participant_identity=event.participant.identity or None, occurred_at=occurred_at,
    ).on_conflict_do_nothing(index_elements=[LiveKitEvent.event_id]).returning(LiveKitEvent.event_id))
    if inserted is None:
        receipt = await db.get(LiveKitEvent, event.id)
        if receipt.payload_hash != payload_hash:
            raise HTTPException(409, "ID sự kiện LiveKit đã tồn tại với nội dung khác.")
        await db.commit()
        return {"status": "duplicate"}
    if (event.event in ATTENDANCE_EVENTS and log.patient_user_id is not None
            and event.participant.identity == f"patient:{log.patient_user_id}"):
        # Ghi cả sự kiện muộn của phòng đã đóng/lịch đã đổi; không chuyển trạng thái lịch.
        log.patient_joined_at = min(log.patient_joined_at, occurred_at) if log.patient_joined_at else occurred_at
        log.patient_token_issued = True
    if event.event == "room_finished" and log.ended_at is None:
        # Phòng đã kết thúc thật: thu quyền theo đúng room_id, kể cả webhook
        # đến muộn của revision cũ. Không hoàn tất lịch hẹn/kết luận thay bác sĩ.
        # Giữ lý do khóa/hủy đã ghi trước đó; reconnect/participant_left không
        # đi qua nhánh này. Kẹp thời điểm vì timestamp webhook chỉ có độ chính xác giây.
        ended_at = max(occurred_at, log.started_at) if log.started_at else occurred_at
        log.ended_at = ended_at
        log.revoked_at = log.revoked_at or ended_at
        log.end_reason = log.end_reason or "completed"
        log.status = VideoCallStatus.completed if log.end_reason == "completed" else VideoCallStatus.rejected
        log.duration_seconds = max(0, int((ended_at - log.started_at).total_seconds())) if log.started_at else 0
    await db.commit()  # ACK chỉ sau khi biên nhận và bằng chứng cùng được lưu.
    return {"status": "accepted"}
