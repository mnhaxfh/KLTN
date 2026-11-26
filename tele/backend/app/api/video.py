from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.video_call_repository import VideoCallRepository
from app.services.video_service import VideoService

router = APIRouter(prefix="/video", tags=["Video Call"])

class JoinRequest(BaseModel):
    appointment_id: str

def get_video_service(db: AsyncSession = Depends(get_db)) -> VideoService:
    return VideoService(AppointmentRepository(db), VideoCallRepository(db))

@router.get("/room/{appointment_id}")
async def room_status(appointment_id: str, current_user = Depends(get_current_user),
                       service: VideoService = Depends(get_video_service)):
    return await service.get_room_status(appointment_id, current_user)

@router.post("/join")
async def join_call(payload: JoinRequest, current_user = Depends(get_current_user),
                     service: VideoService = Depends(get_video_service), request: Request = None):
    if request is not None:
        request.state.audit_target_id = payload.appointment_id
    return await service.join(payload.appointment_id, current_user,
                               login_session_id=getattr(request.state, "login_session_id", None) if request else None)

@router.post("/end")
async def end_call(payload: JoinRequest, current_user = Depends(get_current_user),
                    service: VideoService = Depends(get_video_service), request: Request = None):
    if request is not None:
        request.state.audit_target_id = payload.appointment_id
    return await service.end(payload.appointment_id, current_user)
