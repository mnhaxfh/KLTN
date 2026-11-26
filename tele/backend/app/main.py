from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.middleware.logging import LoggingMiddleware
from app.core.config import settings
from app.api.auth import router as auth_router
from app.api.browser_sessions import router as browser_sessions_router
from app.api.patient import router as patient_router
from app.api.ai import router as ai_router
from app.api.twin import router as twin_router
from app.api import appointment
from app.api.doctor import router as doctor_router
from app.api.admin import router as admin_router
from app.websocket.appointment_socket import router as ws_router
from app.websocket.notification_socket import router as notif_ws_router
from app.api import medical_record
from app.api import video
from app.api import notification
from app.api import transcript
from app.api.live_scribe import router as live_scribe_router
from app.api.schedule import router as schedule_router
from app.api.sso import router as sso_router
from app.api.media import router as media_router
from app.utils.firebase_client import init_firebase
import os
import asyncio
from contextlib import suppress
from app.api.account_state import router as account_state_router
from app.api.patient_contact import router as patient_contact_router
from app.api.appointment_email import router as appointment_email_router
from app.api.notification_bridge import router as notification_bridge_router
from app.api.system_audit import router as system_audit_router
from app.api.livekit_events import router as livekit_events_router
from app.api.appointment_change import router as appointment_change_router
from app.api.appointment_change_proposal import router as appointment_change_proposal_router
from app.services.account_state import account_monitor

app = FastAPI(title=settings.APP_NAME)

# CORS origins đọc từ env var — dễ cấu hình cho từng môi trường mà không cần build lại image.
# Giá trị là danh sách phân cách bởi dấu phẩy, ví dụ:
#   CORS_ORIGINS=http://localhost:5173,http://192.168.1.100:5173
_default_origins = "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174"
_cors_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", _default_origins).split(",") if o.strip()]

# Đặt CORSMiddleware lên đầu trước khi include routers để xử lý đúng Preflight OPTIONS
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(LoggingMiddleware)

# Mount TOÀN BỘ HTTP routers dưới prefix /api/v1
app.include_router(auth_router, prefix=settings.API_V1_PREFIX)
app.include_router(browser_sessions_router, prefix=settings.API_V1_PREFIX)
app.include_router(patient_router, prefix=settings.API_V1_PREFIX)
app.include_router(ai_router, prefix=settings.API_V1_PREFIX)
app.include_router(twin_router, prefix=settings.API_V1_PREFIX)
app.include_router(appointment.router, prefix=settings.API_V1_PREFIX)
app.include_router(doctor_router, prefix=settings.API_V1_PREFIX)
app.include_router(admin_router, prefix=settings.API_V1_PREFIX)
app.include_router(medical_record.router, prefix=settings.API_V1_PREFIX)
app.include_router(video.router, prefix=settings.API_V1_PREFIX)
app.include_router(notification.router, prefix=settings.API_V1_PREFIX)
app.include_router(transcript.router, prefix=settings.API_V1_PREFIX)
app.include_router(live_scribe_router, prefix=settings.API_V1_PREFIX)
app.include_router(schedule_router, prefix=settings.API_V1_PREFIX)
app.include_router(sso_router, prefix=settings.API_V1_PREFIX)
app.include_router(media_router, prefix=settings.API_V1_PREFIX)
app.include_router(account_state_router, prefix=settings.API_V1_PREFIX)
app.include_router(patient_contact_router, prefix=settings.API_V1_PREFIX)
app.include_router(appointment_email_router, prefix=settings.API_V1_PREFIX)
app.include_router(notification_bridge_router, prefix=settings.API_V1_PREFIX)
app.include_router(system_audit_router, prefix=settings.API_V1_PREFIX)
app.include_router(livekit_events_router, prefix=settings.API_V1_PREFIX)
app.include_router(appointment_change_router, prefix=settings.API_V1_PREFIX)
app.include_router(appointment_change_proposal_router, prefix=settings.API_V1_PREFIX)
# WebSocket routes (không có prefix HTTP)
app.include_router(ws_router)
app.include_router(notif_ws_router)

@app.on_event("startup")
async def startup():
    if settings.LIVE_SCRIBE_ENABLED:
        from app.services.live_scribe_service import get_live_scribe_manager
        app.state.live_scribe_manager = get_live_scribe_manager()
    init_firebase()
    app.state.account_monitor = asyncio.create_task(account_monitor())


@app.on_event("shutdown")
async def shutdown():
    from app.services.live_scribe_service import close_live_scribe_manager
    await close_live_scribe_manager()
    app.state.account_monitor.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.account_monitor
    from app.services.system_audit import close_audit_store
    await close_audit_store()


@app.get("/")
async def root():
    return {"message": "Backend Running"}
