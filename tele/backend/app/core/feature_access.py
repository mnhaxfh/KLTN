from fastapi import HTTPException

from app.core.config import settings


def require_legacy_ai_enabled():
    if not settings.TELE_LEGACY_AI_ENABLED:
        raise HTTPException(403, "Legacy Tele AI is disabled")


def require_local_admin_enabled():
    if not settings.TELE_LOCAL_ADMIN_ENABLED:
        raise HTTPException(403, "Tele local administration is disabled; use dentAI")
