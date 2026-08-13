import asyncio
import logging
import os
import firebase_admin
from firebase_admin import credentials, messaging
from app.core.config import settings

logger = logging.getLogger(__name__)
_app = None

def init_firebase():
    global _app
    if _app is not None:
        return
    path = settings.FIREBASE_CREDENTIALS_PATH
    if not os.path.exists(path):
        logger.warning(f"Firebase credentials not found at {path} — push notifications disabled")
        return
    try:
        cred = credentials.Certificate(path)
        _app = firebase_admin.initialize_app(cred)
        logger.info("Firebase initialized successfully")
    except Exception as e:
        logger.warning(f"Firebase init failed: {e} — push notifications disabled")

def _send_sync(fcm_token: str, title: str, body: str, data: dict | None):
    message = messaging.Message(
        notification=messaging.Notification(title=title, body=body),
        data={k: str(v) for k, v in (data or {}).items()},
        token=fcm_token,
    )
    return messaging.send(message)

async def send_push(fcm_token: str, title: str, body: str, data: dict | None = None) -> bool:
    try:
        await asyncio.to_thread(_send_sync, fcm_token, title, body, data)
        return True
    except Exception:
        # Token hết hạn/không hợp lệ — không nên làm fail cả request gốc (vd đặt lịch thành công
        # nhưng push lỗi thì appointment vẫn phải tạo được). Log lại và trả False.
        return False