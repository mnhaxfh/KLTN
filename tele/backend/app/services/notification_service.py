from app.websocket.manager import manager
from app.utils.firebase_client import send_push

class NotificationService:
    def __init__(self, notif_repo, device_repo):
        self.notif_repo = notif_repo
        self.device_repo = device_repo

    async def notify(self, user_id, title: str, content: str | None, type_: str | None, data: dict | None = None):
        """Hàm DUY NHẤT các service khác gọi để báo cho 1 user — lưu DB, đẩy WS, đẩy push."""
        notif = await self.notif_repo.create(user_id, title, content, type_, data)
        return await self.publish(notif)

    async def publish(self, notif):
        """Phát thông báo đã lưu; dùng cho nghiệp vụ commit thông báo cùng giao dịch."""
        user_id, title, content, type_, data = notif.user_id, notif.title, notif.content, notif.type, notif.data
        await manager.send_to_user(str(user_id), {
            "event": "notification",
            "id": str(notif.id), "title": title, "content": content, "type": type_, "data": data,
        })

        fcm_token = await self.device_repo.get_token_for_user(user_id)
        if fcm_token:
            await send_push(fcm_token, title, content or "", data)

        return notif

    async def list_for_user(self, user_id, is_read: bool | None, limit: int, offset: int):
        return await self.notif_repo.list_for_user(user_id, is_read, limit, offset)

    async def mark_read(self, user_id, notification_id, mark_all: bool):
        if mark_all:
            count = await self.notif_repo.mark_all_read(user_id)
        else:
            notif = await self.notif_repo.get_by_id(notification_id, user_id)
            if not notif:
                from fastapi import HTTPException, status
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Notification not found")
            count = await self.notif_repo.mark_read(notification_id, user_id)
        return count

    async def register_device(self, user_id, fcm_token: str, platform: str | None):
        return await self.device_repo.upsert(user_id, fcm_token, platform)
