from pydantic import BaseModel, model_validator, Field, field_validator
from datetime import datetime

class NotificationOut(BaseModel):
    id: str
    title: str
    content: str | None
    type: str | None
    data: dict | None
    is_read: bool
    created_at: datetime
    source: str = "tele"
    link: str = ""
    target: str = ""
    kind: str | None = None
    level: str | None = None

    @field_validator("id", mode="before")
    @classmethod
    def stringify_id(cls, value):
        return str(value)

    class Config:
        from_attributes = True

class MarkReadRequest(BaseModel):
    notification_id: str | None = Field(default=None, min_length=1, max_length=64)
    mark_all: bool = False

    @model_validator(mode="after")
    def require_one(self):
        if not self.notification_id and not self.mark_all:
            raise ValueError("Provide notification_id or mark_all=true")
        return self

class DeviceTokenIn(BaseModel):
    fcm_token: str
    platform: str | None = None


class NotificationInbox(BaseModel):
    results: list[NotificationOut]
    unread_count: int = Field(ge=0)
    sync_pending: bool = False
