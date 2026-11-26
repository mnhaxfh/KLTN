from fastapi import APIRouter, Depends, HTTPException, Query, Response
from uuid import UUID
from types import SimpleNamespace
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.repositories.notification_repository import NotificationRepository
from app.repositories.device_token_repository import DeviceTokenRepository
from app.services.notification_service import NotificationService
from app.schemas.notification import NotificationOut, NotificationInbox, MarkReadRequest, DeviceTokenIn
from app.services.dentai_client import DentAIClient

router = APIRouter(prefix="/notifications", tags=["Notification"])

def get_notification_service(db: AsyncSession = Depends(get_db)) -> NotificationService:
    return NotificationService(NotificationRepository(db), DeviceTokenRepository(db))


def shared_item(item):
    return {"id": str(item["id"]) if item["source"] == "tele" else "dentai:" + str(item["id"]),
        "title": item["title"], "content": item["message"], "type": item.get("type") if item["source"] == "tele" else "DENTAI",
        "data": item.get("data"), "is_read": item["is_read"], "created_at": item["created_at"],
        "source": item["source"], "link": item["link"], "target": item.get("target", ""),
        "kind": item.get("kind"), "level": item.get("level")}


async def inbox_for(user, service, is_read=None, limit=20, offset=0):
    if user.identity_source == "dentai":
        subject = SimpleNamespace(external_user_id=user.external_user_id, security_version=user.security_version, role=user.role)
        # Web sẽ gọi lại endpoint Tele gốc. Nhả connection trước I/O để các
        # request đồng thời không chiếm hết pool rồi chờ chính backend này.
        await service.notif_repo.db.rollback()
        result = await DentAIClient().shared_notifications(subject, "list", limit=limit, offset=offset, is_read=is_read)
        try:
            return NotificationInbox(results=[shared_item(item) for item in result["results"]],
                unread_count=result["unread_count"], sync_pending=result.get("sync_pending", False))
        except (KeyError, TypeError, ValueError) as exc:
            raise HTTPException(502, "Dữ liệu hộp thư chung không hợp lệ.") from exc
    rows = await service.list_for_user(user.id, is_read, limit, offset)
    return NotificationInbox(results=[NotificationOut.model_validate(row) for row in rows],
                             unread_count=await service.notif_repo.unread_count(user.id))


@router.get("/inbox", response_model=NotificationInbox)
async def notification_inbox(response: Response, limit: int = Query(20, ge=1, le=50),
                              current_user=Depends(get_current_user), service=Depends(get_notification_service)):
    response.headers["Cache-Control"] = "no-store"
    return await inbox_for(current_user, service, limit=limit)

@router.get("", response_model=list[NotificationOut])
async def list_notifications(response: Response, is_read: bool | None = None, limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=1000),
                              current_user = Depends(get_current_user),
                              service: NotificationService = Depends(get_notification_service)):
    response.headers["Cache-Control"] = "no-store"
    return (await inbox_for(current_user, service, is_read, limit, offset)).results

@router.put("/read")
async def mark_read(payload: MarkReadRequest, response: Response, current_user = Depends(get_current_user),
                     service: NotificationService = Depends(get_notification_service)):
    response.headers["Cache-Control"] = "no-store"
    if current_user.identity_source == "dentai":
        subject = SimpleNamespace(external_user_id=current_user.external_user_id,
                                  security_version=current_user.security_version, role=current_user.role)
        await service.notif_repo.db.rollback()
        value = payload.notification_id or ""
        # Client cũ gửi UUID trần; chỉ ánh xạ đến nguồn Tele, không cho truy cập chéo.
        if not payload.mark_all and not value.startswith(("tele:", "dentai:")):
            try:
                value = "tele:" + str(UUID(value))
            except ValueError as exc:
                raise HTTPException(422, "Mã thông báo không hợp lệ.") from exc
        if value.startswith("dentai:"):
            value = value[7:]
        result = await DentAIClient().shared_notifications(subject,
            "read_all" if payload.mark_all else "read", **({} if payload.mark_all else {"notification_id": value}))
        count = result.get("updated_count")
        if not isinstance(count, int) or isinstance(count, bool) or count < 0:
            raise HTTPException(502, "Dữ liệu hộp thư chung không hợp lệ.")
        return {"updated_count": count}
    try:
        uid = UUID(payload.notification_id) if payload.notification_id else None
    except ValueError as exc:
        raise HTTPException(422, "Mã thông báo không hợp lệ.") from exc
    count = await service.mark_read(current_user.id, uid, payload.mark_all)
    return {"updated_count": count}

@router.post("/device-token", status_code=201)
async def register_device_token(payload: DeviceTokenIn, current_user = Depends(get_current_user),
                                 service: NotificationService = Depends(get_notification_service)):
    return await service.register_device(current_user.id, payload.fcm_token, payload.platform)
