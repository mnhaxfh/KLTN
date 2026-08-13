from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.device_token import DeviceToken

class DeviceTokenRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def upsert(self, user_id, fcm_token: str, platform: str | None) -> DeviceToken:
        result = await self.db.execute(select(DeviceToken).where(DeviceToken.fcm_token == fcm_token))
        existing = result.scalar_one_or_none()
        if existing:
            existing.user_id = user_id  # thiết bị đổi tài khoản đăng nhập
            existing.platform = platform
        else:
            existing = DeviceToken(user_id=user_id, fcm_token=fcm_token, platform=platform)
            self.db.add(existing)
        await self.db.commit()
        await self.db.refresh(existing)
        return existing

    async def get_token_for_user(self, user_id) -> str | None:
        result = await self.db.execute(select(DeviceToken.fcm_token).where(DeviceToken.user_id == user_id))
        return result.scalar_one_or_none()