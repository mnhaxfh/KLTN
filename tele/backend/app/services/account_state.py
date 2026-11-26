"""Authoritative dentAI account updates and durable connection/call revocation."""
import asyncio
import logging
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert

from app.db.database import AsyncSessionLocal
from app.models.account_state import DentAIAccountState
from app.models.appointment import Appointment
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog, VideoCallStatus
from app.services.dentai_client import DentAIClient
from app.utils.livekit_client import close_room
from app.websocket.manager import manager

logger = logging.getLogger(__name__)


async def apply_snapshot(snapshot, db):
    values = dict(external_user_id=snapshot.external_user_id, version=snapshot.version,
                  active=snapshot.active, role=snapshot.role, enforcement_status="pending",
                  revoke_before_version=snapshot.version, updated_at=datetime.now(timezone.utc))
    await db.execute(insert(DentAIAccountState).values(**values).on_conflict_do_nothing())
    state = await db.scalar(select(DentAIAccountState).where(
        DentAIAccountState.external_user_id == snapshot.external_user_id).with_for_update())
    if snapshot.version < state.version:
        result = state.enforcement_status
        await db.rollback()
        return result
    if snapshot.version == state.version and (snapshot.active != state.active or snapshot.role != state.role):
        await db.rollback()
        raise HTTPException(409, "Phiên bản trạng thái tài khoản không nhất quán.")
    if snapshot.version > state.version:
        state.version = snapshot.version
        state.active = snapshot.active
        state.role = snapshot.role
        state.revoke_before_version = max(state.revoke_before_version, snapshot.version)
        state.enforcement_status = "pending"
        state.updated_at = datetime.now(timezone.utc)
    user = await db.scalar(select(User).where(User.identity_source == "dentai",
        User.external_user_id == snapshot.external_user_id).with_for_update().execution_options(populate_existing=True))
    if user is not None:
        if user.security_version > state.version:
            await db.rollback()
            return "pending"
        user.security_version = state.version
        user.is_active = state.active
        if state.role in {r.value for r in UserRole}:
            user.role = UserRole(state.role)
    await db.commit()
    return state.enforcement_status


async def revoke_room(log_id, reason="account_revoked"):
    async with AsyncSessionLocal() as db:
        log = await db.get(VideoCallLog, log_id)
        if log is None or log.ended_at is not None:
            return
        if log.revoked_at is None:
            log.revoked_at = datetime.now(timezone.utc)
            log.end_reason = reason
        # Retry từ monitor/outbox phải giữ nguyên lý do thu hồi đã lưu.
        if not log.end_reason:
            log.end_reason = reason
        reason = log.end_reason
        room_name = log.room_id
        await db.commit()  # Persist before the external call; retry after a crash.
        try:
            await asyncio.wait_for(close_room(room_name), timeout=3)
        except Exception as exc:
            if getattr(exc, "code", None) != "not_found":
                raise
        log.ended_at = datetime.now(timezone.utc)
        log.status = VideoCallStatus.completed if reason == "completed" else VideoCallStatus.rejected
        log.duration_seconds = max(0, int((log.ended_at - log.started_at).total_seconds())) if log.started_at else 0
        await db.commit()


async def enforce_snapshot(external_id):
    async with AsyncSessionLocal() as db:
        state = await db.get(DentAIAccountState, external_id)
        user = await db.scalar(select(User).where(User.identity_source == "dentai", User.external_user_id == external_id))
        if state is None:
            return "pending"
        version = state.version
        if user is not None:
            from app.core.security import decode_access_token
            for ws in list(manager.active_connections.get(str(user.id), [])):
                try:
                    token = decode_access_token(manager.tokens.get(ws, ""))
                    valid = state.active and token.get("sv", 0) == version
                except Exception:
                    valid = False
                if not valid:
                    try:
                        await ws.close(code=4401, reason="Tài khoản bị khóa hoặc phiên đã bị thu hồi.")
                    except Exception:
                        pass
                    finally:
                        manager.disconnect(str(user.id), ws)
            conditions = or_(
                (VideoCallLog.doctor_user_id == user.id) & (VideoCallLog.doctor_security_version < state.revoke_before_version),
                (VideoCallLog.patient_user_id == user.id) & (VideoCallLog.patient_security_version < state.revoke_before_version),
                VideoCallLog.revoked_at.is_not(None),
                VideoCallLog.doctor_user_id.is_(None), VideoCallLog.patient_user_id.is_(None),
            )
            if not state.active:
                conditions = or_(conditions, VideoCallLog.doctor_user_id == user.id, VideoCallLog.patient_user_id == user.id)
            logs = list((await db.scalars(select(VideoCallLog.id).where(
                or_(VideoCallLog.doctor_user_id == user.id, VideoCallLog.patient_user_id == user.id,
                    VideoCallLog.doctor_user_id.is_(None), VideoCallLog.patient_user_id.is_(None)),
                VideoCallLog.ended_at.is_(None), conditions))).all())
            try:
                for log_id in logs:
                    await revoke_room(log_id)
            except Exception:
                logger.warning("Account call revocation pending; LiveKit action will be retried.")
                return "pending"
        # Only acknowledge the version we actually enforced.
        await db.refresh(state)
        if state.version == version:
            state.enforcement_status = "complete"
            await db.commit()
            return "complete"
        return "pending"


async def check_linked_user(user):
    from app.core.access_policy import require_allowed_identity
    require_allowed_identity(user)
    if not user.is_active:
        raise HTTPException(401, "Tài khoản đã bị khóa.")
    if user.identity_source == "dentai":
        state = await DentAIClient().get_account_state(user.external_user_id)
        if not state.active or state.version != user.security_version or state.role != user.role.value:
            raise HTTPException(401, "Phiên đăng nhập đã bị thu hồi.")


async def _monitor_user(external_id):
    try:
        snapshot = await DentAIClient().get_account_state(external_id)
        async with AsyncSessionLocal() as db:
            await apply_snapshot(snapshot, db)
        await enforce_snapshot(external_id)
    except HTTPException as exc:
        # Authority unavailable: fail closed for active media, without changing account state.
        async with AsyncSessionLocal() as db:
            user = await db.scalar(select(User).where(User.identity_source == "dentai", User.external_user_id == external_id))
            if user is not None:
                await manager.close_user(str(user.id), code=1013 if exc.status_code >= 500 else 4401)
                logs = (await db.scalars(select(VideoCallLog.id).where(
                    or_(VideoCallLog.doctor_user_id == user.id, VideoCallLog.patient_user_id == user.id,
                        VideoCallLog.doctor_user_id.is_(None), VideoCallLog.patient_user_id.is_(None)),
                    VideoCallLog.ended_at.is_(None)))).all()
                for log_id in logs:
                    await revoke_room(log_id, "account_verification_unavailable")


async def account_monitor_tick():
    from app.core.dependencies import get_current_user
    from app.core.access_policy import require_allowed_identity
    # Runs in every process so no WebSocket is stranded in another worker.
    async def check_socket(ws, token):
        try:
            async with AsyncSessionLocal() as db:
                await get_current_user(token, db)
        except HTTPException as exc:
            try:
                temporary = exc.status_code >= 500
                await ws.close(code=1013 if temporary else 4401,
                    reason="Dịch vụ tạm chưa sẵn sàng." if temporary else "Phiên đăng nhập đã bị thu hồi.")
            except Exception:
                pass
            finally:
                for uid, sockets in list(manager.active_connections.items()):
                    if ws in sockets:
                        manager.disconnect(uid, ws)
    await asyncio.gather(*(check_socket(ws, token) for ws, token in list(manager.tokens.items())))
    from app.services.browser_sessions import check_call_sessions
    async with AsyncSessionLocal() as db:
        linked_calls = (await db.scalars(select(VideoCallLog).where(VideoCallLog.ended_at.is_(None),
                                                                   VideoCallLog.revoked_at.is_(None)))).all()
        ids = {uid for log in linked_calls for uid in (log.doctor_user_id, log.patient_user_id) if uid is not None}
        participants = {user.id: user for user in (await db.scalars(select(User).where(User.id.in_(ids)))).all()} if ids else {}
        for log in linked_calls:
            reason = await check_call_sessions(log, participants)
            if reason:
                await revoke_room(log.id, reason)
    async with AsyncSessionLocal() as db:
        external_ids = set((await db.scalars(select(DentAIAccountState.external_user_id).where(
            DentAIAccountState.enforcement_status != "complete"))).all())
        rows = (await db.execute(select(VideoCallLog.id, VideoCallLog.patient_user_id,
            VideoCallLog.doctor_user_id, Appointment.patient_id, Appointment.doctor_id,
            VideoCallLog.schedule_revision.label("call_revision"), Appointment.schedule_revision.label("current_revision"))
            .select_from(VideoCallLog).join(Appointment).where(VideoCallLog.ended_at.is_(None)))).all()
        revoked_logs = list((await db.execute(select(VideoCallLog.id, VideoCallLog.end_reason).where(
            VideoCallLog.ended_at.is_(None), VideoCallLog.revoked_at.is_not(None)))).all())
        ids = {uid for row in rows for uid in (row.patient_user_id, row.doctor_user_id) if uid is not None}
        disallowed_ids = set(ids)
        if ids:
            participants = (await db.scalars(select(User).where(User.id.in_(ids)))).all()
            for participant in participants:
                try:
                    require_allowed_identity(participant)
                except HTTPException:
                    continue
                disallowed_ids.discard(participant.id)
                if participant.identity_source == "dentai" and participant.external_user_id:
                    external_ids.add(participant.external_user_id)
    # End the original room if its appointment was reassigned. Never infer a
    # legacy room's participants from the current appointment.
    for row in rows:
        reason = None
        if row.patient_user_id is None or row.doctor_user_id is None:
            reason = "participant_snapshot_missing"
        elif (row.patient_user_id != row.patient_id or row.doctor_user_id != row.doctor_id
              or row.call_revision != row.current_revision):
            reason = "appointment_changed"
        elif row.patient_user_id in disallowed_ids or row.doctor_user_id in disallowed_ids:
            # JWT/phòng được cấp trước khi tắt auth local cũng phải bị thu hồi.
            reason = "participant_identity_not_allowed"
        if reason:
            try:
                await revoke_room(row.id, reason)
            except Exception:
                logger.warning("Participant/appointment call revocation pending; will retry.")
    await asyncio.gather(*(_monitor_user(external_id) for external_id in external_ids))
    for log_id, reason in revoked_logs:
        await revoke_room(log_id, reason or "account_revoked")


async def account_monitor():
    while True:
        try:
            await account_monitor_tick()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Account monitor failed; retrying next cycle.")
        await asyncio.sleep(2)
