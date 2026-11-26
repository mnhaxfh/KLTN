from fastapi import APIRouter, Depends, Request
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
from app.core.access_policy import require_local_auth
from app.services.display_profile import load_user_out

router = APIRouter(prefix="/auth", tags=["Authentication"])

def get_auth_service(db: AsyncSession = Depends(get_db)) -> AuthService:
    return AuthService(db, UserRepository(db), PatientRepository(db), DoctorRepository(db))


@router.post("/register", response_model=UserOut, status_code=201,
             dependencies=[Depends(require_local_auth)])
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


@router.post("/login", response_model=Token, dependencies=[Depends(require_local_auth)])
async def login(form: OAuth2PasswordRequestForm = Depends(), service: AuthService = Depends(get_auth_service)):
    token = await service.login(form.username, form.password)
    return Token(access_token=token)


@router.get("/me", response_model=UserOut)
async def me(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    request: Request = None,
):
    """Hồ sơ đúng chủ thể từ lần xác minh phiên hiện tại, không gọi dentAI lần nữa."""
    display = getattr(request.state, "dentai_session", None) if request else None
    return await load_user_out(current_user, db, display=display)
