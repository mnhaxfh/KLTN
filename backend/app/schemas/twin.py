# app/schemas/twin.py
from pydantic import BaseModel
from uuid import UUID

class TwinCreate(BaseModel):
    twin_name: str
    system_prompt: str | None = None
    vision_analysis_style: str | None = None
    communication_style: dict | None = None
    voice_clone_id: str | None = None
    avatar_config: dict | None = None

class TwinUpdate(TwinCreate):
    is_active: bool | None = None

class TwinPrivateOut(BaseModel):
    """Trả cho chính bác sĩ sở hữu — đầy đủ field kể cả nội bộ."""
    id: UUID
    twin_name: str
    base_model: str
    lora_adapter_path: str | None
    system_prompt: str | None
    rag_collection_name: str | None
    communication_style: dict | None
    voice_clone_id: str | None
    avatar_config: dict | None
    is_active: bool

    class Config:
        from_attributes = True

class TwinPublicOut(BaseModel):
    """Trả cho bệnh nhân — KHÔNG có system_prompt/lora_adapter_path/rag_collection_name."""
    id: UUID
    doctor_id: UUID
    twin_name: str
    doctor_full_name: str
    specialty: str
    rating: float
    avatar_config: dict | None

    class Config:
        from_attributes = True