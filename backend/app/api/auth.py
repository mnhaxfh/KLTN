from fastapi import APIRouter, Depends
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.auth import UserRegister, UserOut, Token
from app.repositories.user_repository import UserRepository
from app.repositories.patient_repository import PatientRepository
from app.repositories.doctor_repository import DoctorRepository
from app.services.auth_service import AuthService
from app.core.dependencies import get_current_user
from app.models.user import User

router = APIRouter(prefix="/auth", tags=["Authentication"])

def get_auth_service(db: AsyncSession = Depends(get_db)) -> AuthService:
    return AuthService(db, UserRepository(db), PatientRepository(db), DoctorRepository(db))


@router.post("/register", response_model=UserOut, status_code=201)
async def register(payload: UserRegister, service: AuthService = Depends(get_auth_service)):
    user, profile = await service.register(payload.email, payload.password, payload.role, payload.full_name)
    approval_status = getattr(profile, "approval_status", None)
    return UserOut(
        id=user.id,
        email=user.email,
        role=user.role.value,
        full_name=profile.full_name,
        approval_status=approval_status.value if approval_status else None,
    )


@router.post("/login", response_model=Token)
async def login(form: OAuth2PasswordRequestForm = Depends(), service: AuthService = Depends(get_auth_service)):
    token = await service.login(form.username, form.password)
    return Token(access_token=token)


@router.get("/me", response_model=UserOut)
async def me(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Trả về thông tin user hiện tại kèm approval_status nếu là doctor."""
    full_name: str | None = None
    approval_status: str | None = None

    if current_user.role.value == "patient":
        repo = PatientRepository(db)
        profile = await repo.get_by_id(current_user.id)
        if profile:
            full_name = profile.full_name
    elif current_user.role.value == "doctor":
        repo = DoctorRepository(db)
        profile = await repo.get_by_id(current_user.id)
        if profile:
            full_name = profile.full_name
            approval_status = profile.approval_status.value if profile.approval_status else None

    return UserOut(
        id=current_user.id,
        email=current_user.email,
        role=current_user.role.value,
        full_name=full_name,
        approval_status=approval_status,
    )
