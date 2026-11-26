from fastapi import HTTPException, status
from app.core.security import hash_password, verify_password, create_access_token
from app.repositories.user_repository import UserRepository
from app.repositories.patient_repository import PatientRepository
from app.repositories.doctor_repository import DoctorRepository
from app.models.user import UserRole
from app.core.access_policy import require_local_auth, require_eligible_doctor

class AuthService:
    def __init__(self, db, user_repo: UserRepository, patient_repo: PatientRepository, doctor_repo: DoctorRepository):
        self.db = db
        self.user_repo = user_repo
        self.patient_repo = patient_repo
        self.doctor_repo = doctor_repo

    async def register(self, email: str, password: str, role: str, full_name: str):
        require_local_auth()
        if await self.user_repo.get_by_email(email):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Email already registered")

        user = self.user_repo.new(
            email=email,
            hashed_password=hash_password(password),
            role=UserRole(role),
        )
        await self.db.flush()  # để có user.id mà chưa commit hẳn

        if role == "patient":
            profile = self.patient_repo.new(patient_id=user.id, full_name=full_name)
        else:
            profile = self.doctor_repo.new(doctor_id=user.id, full_name=full_name)

        await self.db.commit()   # commit CẢ HAI cùng lúc — atomic
        await self.db.refresh(user)
        await self.db.refresh(profile)
        return user, profile

    async def login(self, email: str, password: str) -> str:
        require_local_auth()
        user = await self.user_repo.get_by_email(email)
        # Tài khoản dentAI phải xác thực lại tại nguồn qua SSO. Hash Tele cũ
        # không được cấp JWT phiên bản mới sau khi mật khẩu dentAI đã đổi/reset.
        if (not user or getattr(user, "identity_source", "local") == "dentai"
                or not verify_password(password, user.hashed_password)):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid credentials")
        if not user.is_active:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Account disabled")
        from app.services.account_state import check_linked_user
        await check_linked_user(user)
        if user.role == UserRole.doctor:
            await require_eligible_doctor(self.db, user.id)
        return create_access_token(str(user.id), user.role.value, user.security_version)
