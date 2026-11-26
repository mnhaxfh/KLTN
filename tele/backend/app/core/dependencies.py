from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import decode_access_token
from app.db.session import get_db
from app.repositories.user_repository import UserRepository
from app.services.auth_service import AuthService
from app.models.user import User, UserRole
from app.models.patient import Patient
from app.services.dentai_client import DentAIClient
from app.core.access_policy import require_allowed_identity, require_eligible_doctor

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_PREFIX}/auth/login"
)


def get_auth_service(db: AsyncSession = Depends(get_db)) -> AuthService:
    return AuthService(UserRepository(db))

def require_role(*roles: UserRole):
    async def checker(current_user = Depends(get_current_user)):
        if current_user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not enough permissions")
        return current_user
    return checker

async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
    request: Request = None,
):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired token",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        payload = decode_access_token(token)
        user_id = payload.get("sub")
        if user_id is None:
            raise credentials_exception
        parsed_user_id = UUID(user_id)
    except Exception as exc:
        raise credentials_exception from exc

    repo = UserRepository(db)
    user = await repo.get_by_id(parsed_user_id)
    if user is None or not user.is_active:
        raise credentials_exception
    require_allowed_identity(user)

    version = getattr(user, "security_version", 0)
    if payload.get("sv", 0) != version:
        raise credentials_exception
    sid = payload.get("sid")
    if settings.unified_sessions_enabled and not sid:
        raise HTTPException(401, "Vui lòng đăng nhập lại một lần để chuyển sang phiên chung.")
    if sid:
        try:
            sid = str(UUID(sid))
        except (TypeError, ValueError):
            raise credentials_exception
        if getattr(user, "identity_source", None) != "dentai":
            raise credentials_exception
        session_state = await DentAIClient().get_session_state(sid, user.external_user_id, version, user.role.value)
        if request is not None:
            request.state.dentai_session = session_state
    if request is not None:
        request.state.login_session_id = sid
    if getattr(user, "identity_source", None) == "dentai":
        state = await DentAIClient().get_account_state(user.external_user_id)
        if not state.active or state.version != version or state.role != user.role.value:
            raise credentials_exception

    if user.role == UserRole.doctor:
        await require_eligible_doctor(db, user.id)

    from app.services.system_audit import remember_actor
    remember_actor(request, user)
    return user


async def get_current_patient(
    current_user: User = Depends(require_role(UserRole.patient)),
    db: AsyncSession = Depends(get_db),
) -> Patient:
    """
    Trả Patient object từ user đang login.
    patient.patient_id == current_user.id (Patient dùng user.id làm PK).
    """
    from app.repositories.patient_repository import PatientRepository
    patient = await PatientRepository(db).get_by_id(current_user.id)
    if patient is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Patient profile not found",
        )
    return patient
