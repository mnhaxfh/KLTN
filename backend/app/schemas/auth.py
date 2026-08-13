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
    email: EmailStr
    role: str
    full_name: str | None = None
    approval_status: str | None = None  # "pending" | "approved" | "rejected" — chỉ có với role=doctor

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"