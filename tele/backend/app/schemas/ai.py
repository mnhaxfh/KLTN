from pydantic import BaseModel, model_validator
from datetime import datetime
from uuid import UUID
from typing import Any
from app.schemas.media import authenticated_attachment_url, protect_analyzed_images


class ChatSessionCreate(BaseModel):
    twin_id: UUID


class ChatSessionOut(BaseModel):
    id: UUID
    twin_id: UUID | None
    title: str | None
    llm_model_used: str | None
    status: str
    started_at: datetime
    ended_at: datetime | None

    class Config:
        from_attributes = True


class ChatMessageIn(BaseModel):
    session_id: UUID
    content: str


class MessageAttachmentOut(BaseModel):
    id: UUID
    message_id: UUID
    file_url: str
    file_type: str
    file_size: int | None

    class Config:
        from_attributes = True

    @model_validator(mode="after")
    def use_authenticated_url(self):
        self.file_url = authenticated_attachment_url(self.id)
        return self


class ChatMessageOut(BaseModel):
    id: UUID  # THÊM id để React key và attach file
    role: str
    content: str
    read_at: datetime | None
    created_at: datetime
    attachments: list[MessageAttachmentOut] = []

    class Config:
        from_attributes = True


class ChatHistoryOut(BaseModel):
    session_id: UUID
    messages: list[ChatMessageOut]


class MedicalRecordOut(BaseModel):
    id: UUID
    patient_id: UUID
    doctor_id: UUID
    twin_id: UUID | None
    chat_session_id: UUID | None
    ai_diagnosis_text: str | None
    ai_result_metadata: dict[str, Any] | None
    created_at: datetime

    class Config:
        from_attributes = True

    @model_validator(mode="after")
    def use_authenticated_image_urls(self):
        self.ai_result_metadata = protect_analyzed_images(self.id, self.ai_result_metadata)
        return self
