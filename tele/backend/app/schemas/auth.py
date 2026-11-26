from pydantic import BaseModel, EmailStr
from uuid import UUID
from typing import Literal

class UserRegister(BaseModel):
    email: EmailStr
    password: str
    role: Literal["patient", "doctor"]
    full_name: str

class UserOut(BaseModel):
    id: UUID
    # Dùng str thay EmailStr vì SSO tạo email tổng hợp dạng @dentai.local
    # (internal domain, không phải email thật) — EmailStr v2 từ chối .local TLD
    email: str
    role: str
    full_name: str | None = None
    display_email: str | None = None  # Email hồ sơ dentAI, tách khỏi email định danh nội bộ Tele.
    profile_observed_at: str | None = None
    approval_status: str | None = None  # "pending" | "approved" | "rejected" — chỉ có với role=doctor

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
