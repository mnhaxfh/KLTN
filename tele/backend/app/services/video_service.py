from datetime import timedelta
import asyncio
import logging
import uuid
from fastapi import HTTPException, status
from sqlalchemy import select
from app.models.user import User
from app.services import appointment_attendance
from app.services.account_state import check_linked_user
from app.utils.datetime import as_utc_datetime
from app.utils.livekit_client import ensure_room, generate_token, room_exists

logger = logging.getLogger(__name__)

class VideoService:
    def __init__(self, appointment_repo, video_repo):
        self.appointment_repo = appointment_repo
        self.video_repo = video_repo

    async def _get_authorized_appointment(self, appointment_id, current_user, *, for_update=False):
        appt = await self.appointment_repo.get_by_id(appointment_id, for_update=for_update)
        if not appt:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found")
        if current_user.id not in (appt.patient_id, appt.doctor_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        expected_role = "doctor" if current_user.id == appt.doctor_id else "patient"
        if current_user.role.value != expected_role:
            raise HTTPException(403, "Vai trò tài khoản không còn phù hợp với lịch hẹn.")
        if (
            current_user.id == appt.doctor_id
            and appt.status.value in {"pending", "rescheduled"}
        ):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Appointment has not been confirmed by the receptionist",
            )
        return appt

    async def get_room_status(self, appointment_id, current_user):
        appt = await self._get_authorized_appointment(appointment_id, current_user, for_update=True)
        log = await self.video_repo.get_ongoing(appointment_id)
        viewer_role = current_user.role.value
        doctor_opened = await self._doctor_has_opened(appt, log, viewer_role)
        policy = appointment_attendance.time_policy(appt, ongoing=log, viewer_role=viewer_role,
                                                     doctor_opened=doctor_opened)
        observed = False
        if log and not log.patient_joined_at and not policy["join_too_early"]:
            await appointment_attendance.observe_patient(log, self.video_repo.db)
            observed = True
        latest = log or await self.video_repo.get_latest(appointment_id)
        room_name = latest.room_id if latest else None
        if log:
            call_state = "ongoing"
        else:
            call_state = "ended" if latest else "not_started"
        policy = appointment_attendance.time_policy(appt, ongoing=log, viewer_role=viewer_role,
                                                     doctor_opened=doctor_opened)
        result = {
            "room_name": room_name,
            "call_state": call_state,
            "started_at": log.started_at if log else None,
            "ended_at": latest.ended_at if latest else None,
            "end_reason": latest.end_reason if latest else None,
            "can_join": policy["can_join"],
            "join_block_reason": policy["join_block_reason"],
            "join_opens_at": policy["join_opens_at"],
            "join_too_early": policy["join_too_early"],
            "server_time": policy["server_time"],
            "attendance_deadline": policy["attendance_deadline"],
            "schedule_revision": appt.schedule_revision,
        }
        from app.core.medical_record_access import history_call_query
        history_call = await self.video_repo.db.scalar(history_call_query(appt.doctor_id, appt.patient_id, appt.id))
        result["history_access_call_id"] = str(history_call.id) if history_call and viewer_role == "doctor" else None
        if observed:
            # Lưu bằng chứng sau khi tính policy, còn giữ khóa appointment.
            await self.video_repo.db.commit()
        return result

    async def _doctor_has_opened(self, appt, log, viewer_role):
        if (not appointment_attendance.current_session(appt, log)
                or not appointment_attendance.time_policy(appt, viewer_role=viewer_role)["join_too_early"]):
            return False
        opened = await appointment_attendance.doctor_opened_sessions([log], self.video_repo.db)
        if log.id in opened:
            return True
        # Webhook trễ: chỉ xác minh hiện diện trực tiếp, không ghi thêm vào DB.
        return await appointment_attendance.observe_doctor(log)

    async def _require_joinable(self, appt, log=None, *, viewer_role="patient", doctor_opened=False):
        policy = appointment_attendance.time_policy(appt, ongoing=log, viewer_role=viewer_role,
                                                     doctor_opened=doctor_opened)
        if policy["join_too_early"]:
            raise HTTPException(409, policy["join_block_reason"])
        if policy["is_overdue"] and log and not log.patient_joined_at:
            await appointment_attendance.observe_patient(log, self.video_repo.db)
            policy = appointment_attendance.time_policy(appt, ongoing=log, viewer_role=viewer_role,
                                                         doctor_opened=doctor_opened)
        if not policy["can_join"]:
            raise HTTPException(409, policy["join_block_reason"])
        return policy

    async def join(self, appointment_id, current_user, *, login_session_id=None):
        actor_id, actor_version = current_user.id, current_user.security_version
        # Serialize room creation against patient cancellation and assignment.
        appt = await self._get_authorized_appointment(appointment_id, current_user, for_update=True)
        if appt.status.value != "confirmed":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Appointment is not confirmed")
        viewer_role = current_user.role.value
        if await self.video_repo.has_unfinished_prior_revision(appointment_id, appt.schedule_revision):
            raise HTTPException(409, "Phiên cuộc gọi cũ đang được thu hồi; vui lòng thử lại.")

        log = await self.video_repo.get_ongoing(appointment_id)
        doctor_opened = await self._doctor_has_opened(appt, log, viewer_role)
        await self._require_joinable(appt, log, viewer_role=viewer_role, doctor_opened=doctor_opened)

        # Lock both participants in a stable order against concurrent account sync.
        participants = list((await self.video_repo.db.scalars(select(User).where(
            User.id.in_([appt.doctor_id, appt.patient_id])).order_by(User.id).with_for_update()
            .execution_options(populate_existing=True))).all())
        if len(participants) != 2:
            raise HTTPException(403, "Tài khoản tham gia cuộc gọi không hợp lệ.")
        for participant in participants:
            if participant.id == actor_id and participant.security_version != actor_version:
                raise HTTPException(401, "Phiên đăng nhập đã bị thu hồi.")
            await check_linked_user(participant)
            expected_role = "doctor" if participant.id == appt.doctor_id else "patient"
            if participant.role.value != expected_role:
                raise HTTPException(403, "Vai trò người tham gia không còn phù hợp với lịch hẹn.")
        versions = {user.id: user.security_version for user in participants}
        log = await self.video_repo.get_ongoing(appointment_id)
        if log:
            if (log.doctor_user_id != appt.doctor_id or log.patient_user_id != appt.patient_id
                    or log.schedule_revision != appt.schedule_revision
                    or log.doctor_security_version != versions[appt.doctor_id]
                    or log.patient_security_version != versions[appt.patient_id]):
                raise HTTPException(409, "Phiên cuộc gọi cũ đang được thu hồi; vui lòng thử lại.")
        # Chờ User lock/đối soát tài khoản cũng có thể đi qua một mốc thời gian.
        await self._require_joinable(appt, log, viewer_role=viewer_role, doctor_opened=doctor_opened)
        if log:
            try:
                exists = await asyncio.wait_for(room_exists(log.room_id), timeout=3)
            except Exception as exc:
                raise HTTPException(503, "Chưa xác minh được phòng gọi với LiveKit; vui lòng thử lại.") from exc
            if not exists:
                await self.video_repo.finish_expired(log, as_utc_datetime(appointment_attendance.call_join_now()))
                log = None
                if appointment_attendance.time_policy(appt)["is_overdue"]:
                    # Lưu việc phòng đã hết hạn, tránh giao diện tiếp tục mời vào phòng cũ.
                    await self.video_repo.db.commit()
                    raise HTTPException(409, "Phiên gọi đã kết thúc và lịch hẹn đã quá giờ. Vui lòng liên hệ lễ tân.")
                expired_policy = appointment_attendance.time_policy(appt, viewer_role=viewer_role)
                if expired_policy["join_too_early"]:
                    # Lưu việc phiên bác sĩ mở đã hết hạn để GET không mời
                    # bệnh nhân trở lại dựa trên bằng chứng của phòng vừa mất.
                    await self.video_repo.db.commit()
                    raise HTTPException(409, expired_policy["join_block_reason"])
        if not log:
            if appointment_attendance.time_policy(appt)["is_overdue"]:
                raise HTTPException(409, "Phiên gọi đã kết thúc và lịch hẹn đã quá giờ. Vui lòng liên hệ lễ tân.")
            await self._require_joinable(appt, viewer_role=viewer_role)
            room_name = f"appointment-{appt.id}-session-{uuid.uuid4().hex}"
            try:
                await asyncio.wait_for(ensure_room(room_name), timeout=5)
            except Exception as exc:
                # Lỗi SDK có thể chứa dữ liệu request hoặc thông tin xác thực.
                logger.warning("livekit category=room_provisioning_failed error_type=%s", type(exc).__name__)
                raise HTTPException(
                    status_code=503,
                    detail="Không thể tạo phòng LiveKit; vui lòng thử lại."
                ) from exc
            await self._require_joinable(appt, viewer_role=viewer_role)
            log = await self.video_repo.create(appointment_id, room_name,
                started_at=as_utc_datetime(appointment_attendance.call_join_now()), commit=False,
                schedule_revision=appt.schedule_revision,
                patient_token_issued=actor_id == appt.patient_id,
                doctor_user_id=appt.doctor_id, patient_user_id=appt.patient_id,
                doctor_security_version=versions[appt.doctor_id], patient_security_version=versions[appt.patient_id])
        else:
            if actor_id == appt.patient_id:
                # Lưu khi còn giữ khóa lịch hẹn, trước khi trả JWT cho trình duyệt.
                log.patient_token_issued = True
        room_name = log.room_id

        # Giữ App→Users qua tạo phòng và kiểm tra cuối; không dùng assignment/
        # revision cũ sau một commit đã nhả khóa trong lúc chờ đối soát bên ngoài.
        for participant in participants:
            await check_linked_user(participant)

        policy = await self._require_joinable(appt, log, viewer_role=viewer_role, doctor_opened=doctor_opened)
        role = "doctor" if actor_id == appt.doctor_id else "patient"
        from app.core.config import settings
        if settings.unified_sessions_enabled and not login_session_id:
            raise HTTPException(401, "Cuộc gọi cần phiên chung hợp lệ.")
        if login_session_id:
            from app.services.dentai_client import DentAIClient
            await DentAIClient().get_session_state(str(login_session_id), current_user.external_user_id,
                                                  actor_version, current_user.role.value)
            field = f"{role}_login_session_id"
            bound = getattr(log, field)
            if bound and str(bound) != str(login_session_id):
                raise HTTPException(409, "Cuộc gọi đang mở ở phiên trình duyệt khác. Kết thúc phiên đó trước khi vào lại.")
            setattr(log, field, uuid.UUID(str(login_session_id)))
        identity = f"{role}:{actor_id}"
        ttl = timedelta(minutes=2)
        if not log.patient_joined_at:
            remaining = policy["attendance_deadline"] - policy["server_time"]
            if remaining.total_seconds() < 1:
                raise HTTPException(409, "Lịch hẹn đã hết thời gian tham gia. Vui lòng liên hệ lễ tân.")
            # Token đã cấp cũng không được dùng để bắt đầu phiên mới sau hạn.
            ttl = min(ttl, remaining)
        token = generate_token(room_name, identity, current_user.email, ttl=ttl)
        # Lưu log/cờ cấp token trước phản hồi, sau mọi kiểm tra còn giữ khóa.
        await self.video_repo.db.commit()
        return {"room_name": room_name, "livekit_url": settings_livekit_url(), "token": token}

    async def end(self, appointment_id, current_user):
        await self._get_authorized_appointment(appointment_id, current_user)
        log = await self.video_repo.get_ongoing(appointment_id)
        if not log:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "No ongoing call for this appointment")

        # Ghi bằng chứng tham gia trước khi xóa phòng, kể cả phiên ngắn.
        from app.services.appointment_attendance import observe_patient
        await observe_patient(log, self.video_repo.db)
        await self.video_repo.db.commit()

        from app.services.account_state import revoke_room
        await revoke_room(log.id, "completed")
        await self.video_repo.db.refresh(log)
        updated = log
        return {
            "room_name": updated.room_id, "status": updated.status.value,
            "started_at": updated.started_at, "ended_at": updated.ended_at,
            "duration_seconds": updated.duration_seconds,
        }


def settings_livekit_url() -> str:
    from app.core.config import settings
    return settings.LIVEKIT_PUBLIC_URL
