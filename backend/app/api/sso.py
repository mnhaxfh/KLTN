"""
SSO Bridge — Tele BE nhận bridge token từ dentAI, verify bằng shared secret,
auto-create patient nếu email chưa tồn tại, trả Tele JWT.

Endpoint: POST /api/v1/auth/sso/verify
"""
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from jose import JWTError, jwt
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import create_access_token, hash_password
from app.db.session import get_db
from app.models.user import User, UserRole
from app.models.patient import Patient
from app.repositories.user_repository import UserRepository
from app.repositories.patient_repository import PatientRepository
from app.schemas.auth import Token, UserOut

router = APIRouter(prefix="/auth", tags=["SSO"])


class SSOVerifyRequest(BaseModel):
    bridge_token: str


class SSOVerifyResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


@router.post("/sso/verify", response_model=SSOVerifyResponse)
async def sso_verify(payload: SSOVerifyRequest, db: AsyncSession = Depends(get_db)):
    """
    Nhận bridge_token do dentAI BE ký bằng BRIDGE_SECRET chung.
    Payload bridge token: { email, full_name, phone, source, exp }
    - Nếu email đã tồn tại trong Tele → đăng nhập ngay.
    - Nếu chưa có → auto-create patient account (is_active=True, password random).
    """
    # ── 1. Verify bridge token ────────────────────────────────────────────────
    try:
        claims = jwt.decode(
            payload.bridge_token,
            settings.BRIDGE_SECRET,
            algorithms=["HS256"],
        )
    except JWTError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Bridge token không hợp lệ hoặc đã hết hạn: {e}",
        )

    # Kiểm tra source để chắc chắn token đến từ dentAI (không phải hệ thống khác dùng cùng secret)
    if claims.get("source") != "dentai":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Bridge token không đến từ dentAI",
        )

    email: str = claims.get("email", "").strip().lower()
    full_name: str = claims.get("full_name", "") or ""
    phone: str = claims.get("phone", "") or ""

    if not email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Token thiếu email")

    # ── 2. Tìm hoặc tạo user ──────────────────────────────────────────────────
    user_repo = UserRepository(db)
    patient_repo = PatientRepository(db)

    user = await user_repo.get_by_email(email)

    if user is None:
        # Auto-create: tạo User(role=patient) + Patient profile trong 1 transaction
        user = User(
            id=uuid.uuid4(),
            email=email,
            hashed_password=hash_password(str(uuid.uuid4())),  # password random, user không biết
            role=UserRole.patient,
            is_active=True,
        )
        db.add(user)
        await db.flush()  # cần user.id trước khi tạo Patient

        patient = Patient(
            patient_id=user.id,
            full_name=full_name or email.split("@")[0],
            phone_number=phone or None,
        )
        db.add(patient)
        await db.commit()
        await db.refresh(user)
        await db.refresh(patient)
    else:
        # User đã tồn tại — kiểm tra active
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Tài khoản đã bị vô hiệu hoá",
            )
        # Lấy patient profile để trả full_name
        patient = await patient_repo.get_by_id(user.id)

    # ── 3. Tạo Tele JWT ───────────────────────────────────────────────────────
    tele_token = create_access_token(str(user.id), user.role.value)

    return SSOVerifyResponse(
        access_token=tele_token,
        user=UserOut(
            id=user.id,
            email=user.email,
            role=user.role.value,
            full_name=patient.full_name if patient else full_name,
        ),
    )
