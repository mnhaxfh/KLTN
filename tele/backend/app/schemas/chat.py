from pydantic import BaseModel, EmailStr
from uuid import UUID
from typing import Literal
# schemas/chat.py — thêm
class ChatSessionSummaryOut(BaseModel):
    id: UUID
    twin_id: UUID
    twin_name: str
    title: str | None
    last_message_preview: str | None
    updated_at: datetime
    class Config:
        from_attributes = True