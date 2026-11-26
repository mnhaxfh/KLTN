from sqlalchemy import select, update, func
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.notification import Notification

class NotificationRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create(self, user_id, title: str, content: str | None, type_: str | None, data: dict | None) -> Notification:
        notif = Notification(user_id=user_id, title=title, content=content, type=type_, data=data)
        self.db.add(notif)
        await self.db.commit()
        await self.db.refresh(notif)
        return notif

    async def list_for_user(self, user_id, is_read: bool | None, limit: int, offset: int) -> list[Notification]:
        query = select(Notification).where(Notification.user_id == user_id)
        if is_read is not None:
            query = query.where(Notification.is_read == is_read)
        query = query.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit).offset(offset)
        result = await self.db.execute(query)
        return result.scalars().all()

    async def unread_count(self, user_id):
        return await self.db.scalar(select(func.count()).select_from(Notification).where(
            Notification.user_id == user_id, Notification.is_read.is_(False)))

    async def get_by_id(self, notification_id, user_id) -> Notification | None:
        result = await self.db.execute(
            select(Notification).where(Notification.id == notification_id, Notification.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def mark_read(self, notification_id, user_id) -> int:
        result = await self.db.execute(
            update(Notification)
            .where(Notification.id == notification_id, Notification.user_id == user_id, Notification.is_read.is_(False))
            .values(is_read=True)
        )
        await self.db.commit()
        return result.rowcount

    async def mark_all_read(self, user_id) -> int:
        result = await self.db.execute(
            update(Notification).where(Notification.user_id == user_id, Notification.is_read == False).values(is_read=True)
        )
        await self.db.commit()
        return result.rowcount
