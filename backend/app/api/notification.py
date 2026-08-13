from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.repositories.notification_repository import NotificationRepository
from app.repositories.device_token_repository import DeviceTokenRepository
from app.services.notification_service import NotificationService
from app.schemas.notification import NotificationOut, MarkReadRequest, DeviceTokenIn

router = APIRouter(prefix="/notifications", tags=["Notification"])

def get_notification_service(db: AsyncSession = Depends(get_db)) -> NotificationService:
    return NotificationService(NotificationRepository(db), DeviceTokenRepository(db))

@router.get("", response_model=list[NotificationOut])
async def list_notifications(is_read: bool | None = None, limit: int = 20, offset: int = 0,
                              current_user = Depends(get_current_user),
                              service: NotificationService = Depends(get_notification_service)):
    return await service.list_for_user(current_user.id, is_read, limit, offset)

@router.put("/read")
async def mark_read(payload: MarkReadRequest, current_user = Depends(get_current_user),
                     service: NotificationService = Depends(get_notification_service)):
    count = await service.mark_read(current_user.id, payload.notification_id, payload.mark_all)
    return {"updated_count": count}

@router.post("/device-token", status_code=201)
async def register_device_token(payload: DeviceTokenIn, current_user = Depends(get_current_user),
                                 service: NotificationService = Depends(get_notification_service)):
    return await service.register_device(current_user.id, payload.fcm_token, payload.platform)