from pydantic import BaseModel, model_validator
from datetime import datetime
from uuid import UUID

class NotificationOut(BaseModel):
    id: UUID
    title: str
    content: str | None
    type: str | None
    data: dict | None
    is_read: bool
    created_at: datetime

    class Config:
        from_attributes = True

class MarkReadRequest(BaseModel):
    notification_id: UUID | None = None
    mark_all: bool = False

    @model_validator(mode="after")
    def require_one(self):
        if not self.notification_id and not self.mark_all:
            raise ValueError("Provide notification_id or mark_all=true")
        return self

class DeviceTokenIn(BaseModel):
    fcm_token: str
    platform: str | None = None