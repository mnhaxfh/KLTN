from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.account_state import verify_account_signature
from app.db.session import get_db
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.services.patient_contact import apply_patient_contact

router = APIRouter(prefix="/integrations/dentai", tags=["Patient contact"])


class PatientContactInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    external_user_id: str = Field(min_length=1, max_length=80, pattern=r"^dentai_user_[a-zA-Z0-9_-]+$")
    version: int = Field(ge=1, strict=True)
    phone_number: str | None = Field(max_length=20)


@router.post("/patient-contact", dependencies=[Depends(verify_account_signature)])
async def sync_patient_contact(payload: PatientContactInput, db: AsyncSession = Depends(get_db)):
    user = await db.scalar(select(User).where(User.identity_source == "dentai",
        User.external_user_id == payload.external_user_id).with_for_update().execution_options(populate_existing=True))
    if user is None:
        raise HTTPException(404, "Bệnh nhân chưa có hồ sơ Tele; thử lại sau khi SSO.")
    if user.role != UserRole.patient:
        raise HTTPException(409, "Tài khoản liên kết không còn là bệnh nhân.")
    patient = await db.scalar(select(Patient).where(Patient.patient_id == user.id)
        .with_for_update().execution_options(populate_existing=True))
    if patient is None:
        raise HTTPException(404, "Chưa có hồ sơ bệnh nhân Tele.")
    apply_patient_contact(patient, payload.phone_number, payload.version)
    await db.commit()
    return {"accepted": True, "version": patient.dentai_phone_version}
