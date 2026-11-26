"""Hồ sơ hiển thị dùng chung; email định danh Tele không phải email dentAI."""
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.receptionist import Receptionist
from app.models.user import User
from app.repositories.doctor_repository import DoctorRepository
from app.repositories.patient_repository import PatientRepository
from app.schemas.auth import UserOut
from app.services.dentai_client import BrowserSessionState, SsoSessionSubject


def user_out(user: User, *, display: BrowserSessionState | SsoSessionSubject | None = None,
             full_name: str | None = None, approval_status: str | None = None) -> UserOut:
    name = (display.display_name or "").strip() if display else None
    return UserOut(
        id=user.id, email=user.email, role=user.role.value,
        full_name=name or full_name,
        display_email=display.display_email if display else None,
        profile_observed_at=display.profile_observed_at if display else None,
        approval_status=approval_status,
    )


async def load_user_out(user: User, db: AsyncSession, *, display: BrowserSessionState | None = None) -> UserOut:
    profile = None
    if user.role.value == "patient":
        profile = await PatientRepository(db).get_by_id(user.id)
    elif user.role.value == "doctor":
        profile = await DoctorRepository(db).get_by_id(user.id)
    elif user.role.value == "receptionist":
        profile = await db.get(Receptionist, user.id)
    approval = getattr(profile, "approval_status", None) if user.role.value == "doctor" else None
    return user_out(user, display=display, full_name=profile.full_name if profile else None,
                    approval_status=approval.value if approval else None)
