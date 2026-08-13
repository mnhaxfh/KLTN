from fastapi import FastAPI
from app.middleware.logging import LoggingMiddleware
from app.core.config import settings
from app.api.auth import router as auth_router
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
from app.utils.firebase_client import init_firebase

app = FastAPI(title=settings.APP_NAME)
app.add_middleware(LoggingMiddleware)

app.include_router(auth_router)
app.include_router(patient_router)
app.include_router(ai_router)
app.include_router(twin_router)
app.include_router(appointment.router, prefix=settings.API_V1_PREFIX)
app.include_router(doctor_router)
app.include_router(admin_router)
app.include_router(ws_router)
app.include_router(notif_ws_router)
app.include_router(medical_record.router, prefix=settings.API_V1_PREFIX)
app.include_router(video.router, prefix=settings.API_V1_PREFIX)
app.include_router(notification.router, prefix=settings.API_V1_PREFIX)

from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:5174"],  # 2 app dev server
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
async def startup():
    init_firebase()


@app.get("/")
async def root():
    return {"message": "Backend Running"}
