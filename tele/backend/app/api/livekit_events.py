"""Endpoint nội bộ do LiveKit gọi; không dùng JWT đăng nhập người dùng."""
import hashlib

from fastapi import APIRouter, Depends, HTTPException, Request
from google.protobuf.json_format import ParseError
from livekit.api import TokenVerifier, WebhookReceiver
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import get_db
from app.services.livekit_events import receive_event

router = APIRouter(prefix="/video", tags=["LiveKit events"])
MAX_BODY_BYTES = 256 * 1024


@router.post("/livekit-webhook")
async def livekit_webhook(request: Request, db: AsyncSession = Depends(get_db)):
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() not in {
        "application/webhook+json", "application/json",
    }:
        raise HTTPException(415, "Webhook LiveKit phải gửi JSON.")
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BODY_BYTES:
            raise HTTPException(413, "Webhook LiveKit vượt giới hạn kích thước.")
        chunks.append(chunk)
    raw = b"".join(chunks)
    try:
        body = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise HTTPException(400, "Webhook LiveKit phải dùng UTF-8.") from exc
    authorization = request.headers.get("authorization", "")
    if authorization.startswith("Bearer "):
        authorization = authorization[7:]
    try:
        event = WebhookReceiver(TokenVerifier(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)).receive(body, authorization)
    except ParseError as exc:
        raise HTTPException(400, "Nội dung webhook LiveKit không hợp lệ.") from exc
    except Exception as exc:
        raise HTTPException(401, "Chữ ký webhook LiveKit không hợp lệ.") from exc
    return await receive_event(event, hashlib.sha256(raw).hexdigest(), db)
