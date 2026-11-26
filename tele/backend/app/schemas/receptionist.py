from pydantic import BaseModel, EmailStr


class ReceptionistCreate(BaseModel):
    email: EmailStr
    password: str
    full_name: str
    phone_number: str | None = None


class ReceptionistOut(BaseModel):
    receptionist_id: str
    full_name: str
    phone_number: str | None
    email: str

    class Config:
        from_attributes = True
