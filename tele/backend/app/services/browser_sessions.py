"""Theo dõi phiên gốc của đúng người tham gia; chỉ media thật tính hoạt động."""
import asyncio
import time

from fastapi import HTTPException

from app.core.config import settings
from app.services.dentai_client import DentAIClient
from app.utils.livekit_client import room_participants

_last_call_touch: dict[str, float] = {}


async def check_call_sessions(log, participants):
    """Trả reason khi phải thu hồi; không suy diễn phiên của tài khoản khác."""
    linked = [getattr(log, f"{role}_login_session_id", None) for role in ("doctor", "patient")]
    if not settings.unified_sessions_enabled and not any(linked):
        return None
    try:
        identities = await asyncio.wait_for(room_participants(log.room_id), timeout=3)
    except Exception:
        return "session_verification_unavailable"
    client = DentAIClient()
    for role, sid in zip(("doctor", "patient"), linked):
        user_id = getattr(log, f"{role}_user_id")
        identity = f"{role}:{user_id}"
        if not sid:
            if settings.unified_sessions_enabled and identity in identities:
                return "login_session_missing"
            continue
        user = participants.get(user_id)
        if user is None or user.identity_source != "dentai":
            return "login_session_revoked"
        try:
            await client.get_session_state(str(sid), user.external_user_id, user.security_version, role)
            now = time.monotonic()
            if (settings.unified_sessions_enabled and identity in identities
                    and now - _last_call_touch.get(str(sid), float('-inf')) >= 30):
                await client.touch_call_session(str(sid), user.external_user_id, user.security_version, role)
                _last_call_touch[str(sid)] = now
        except HTTPException as exc:
            return "session_verification_unavailable" if exc.status_code >= 500 else "login_session_revoked"
    # Chỉ giữ cache tần suất; không dùng cache thay kiểm tra quyền/thu hồi.
    cutoff = time.monotonic() - 120
    for sid, timestamp in list(_last_call_touch.items()):
        if timestamp < cutoff:
            _last_call_touch.pop(sid, None)
    return None
