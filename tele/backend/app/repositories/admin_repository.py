from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.admin_audit_log import AdminAuditLog

class AdminRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def log_action(self, admin_id, action: str, target_table: str | None = None,
                          target_id=None, description: str | None = None, ip_address: str | None = None):
        log = AdminAuditLog(
            admin_id=admin_id, action=action, target_table=target_table,
            target_id=target_id, description=description, ip_address=ip_address,
        )
        self.db.add(log)
        await self.db.commit()
        await self.db.refresh(log)
        return log

    async def list_logs(self, limit: int = 50) -> list[AdminAuditLog]:
        result = await self.db.execute(
            select(AdminAuditLog).order_by(AdminAuditLog.created_at.desc()).limit(limit)
        )
        return result.scalars().all()