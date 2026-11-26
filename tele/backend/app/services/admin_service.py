from fastapi import HTTPException, status
from app.core.security import hash_password
from app.models.user import User, UserRole
from app.models.receptionist import Receptionist


class AdminService:
    def __init__(self, doctor_repo, admin_repo, db=None):
        self.doctor_repo = doctor_repo
        self.admin_repo = admin_repo
        self.db = db

    async def approve_doctor(self, admin_id, doctor_id, ip_address: str | None = None):
        doctor = await self.doctor_repo.get_by_id(doctor_id)
        if not doctor:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Doctor not found")
        if doctor.approval_status.value == "approved":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Doctor already approved")

        updated = await self.doctor_repo.update(doctor, {"approval_status": "approved"})
        await self.admin_repo.log_action(
            admin_id,
            action="APPROVE_DOCTOR",
            target_table="doctors",
            target_id=doctor_id,
            description=f"Approved doctor {doctor.full_name}",
            ip_address=ip_address,
        )
        return updated

    async def create_receptionist(self, payload):
        """
        Tạo tài khoản lễ tân: user row (role=receptionist, is_active=True) + receptionist profile.
        Đăng nhập được ngay, không cần duyệt thêm bước nào.
        """
        from app.repositories.user_repository import UserRepository
        user_repo = UserRepository(self.db)

        if await user_repo.get_by_email(payload.email):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Email đã tồn tại")

        user = User(
            email=payload.email,
            hashed_password=hash_password(payload.password),
            role=UserRole.receptionist,
            is_active=True,
        )
        self.db.add(user)
        await self.db.flush()  # cần user.id trước khi tạo profile

        profile = Receptionist(
            receptionist_id=user.id,
            full_name=payload.full_name,
            phone_number=payload.phone_number,
        )
        self.db.add(profile)
        await self.db.commit()
        await self.db.refresh(user)
        await self.db.refresh(profile)

        return {
            "receptionist_id": str(profile.receptionist_id),
            "full_name": profile.full_name,
            "phone_number": profile.phone_number,
            "email": user.email,
        }
