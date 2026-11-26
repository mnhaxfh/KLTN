"""Chính sách danh tính và điều kiện bác sĩ dùng chung cho Tele."""
from fastapi import HTTPException
from sqlalchemy import func, select

from app.core.config import settings
from app.models.doctor import ApprovalStatus, Doctor
from app.models.user import User, UserRole


def local_auth_allowed() -> bool:
    # Mặc định đóng; production không được mở chỉ bằng một cờ cấu hình.
    return settings.TELE_LOCAL_AUTH_ENABLED and settings.APP_ENV.strip().lower() in {
        "development", "test",
    }


def require_local_auth() -> None:
    if not local_auth_allowed():
        raise HTTPException(403, "Vui lòng đăng nhập từ dentAI để sử dụng Tele.")


def require_allowed_identity(user) -> None:
    if local_auth_allowed():
        return
    external_id = getattr(user, "external_user_id", None)
    if (getattr(user, "identity_source", None) != "dentai"
            or not isinstance(external_id, str) or not external_id.strip()):
        raise HTTPException(401, "Vui lòng đăng nhập lại từ dentAI.")


def doctor_eligibility_conditions():
    conditions = [
        User.is_active.is_(True),
        User.role == UserRole.doctor,
        Doctor.approval_status == ApprovalStatus.approved,
    ]
    if not local_auth_allowed():
        conditions.extend([
            User.identity_source == "dentai",
            User.external_user_id.is_not(None),
            func.length(func.trim(User.external_user_id)) > 0,
        ])
    return conditions


def eligible_doctor_ids():
    return select(Doctor.doctor_id).join(User, User.id == Doctor.doctor_id).where(
        *doctor_eligibility_conditions(),
    )


async def require_eligible_doctor(db, doctor_id, *, for_update=False):
    if for_update:
        # Cùng thứ tự với đặt lịch/thu hồi tài khoản: User -> Doctor -> Schedule/Slot.
        # Đợi cập nhật khóa/role đang chạy rồi kiểm tra lại trước khi ghi ngày trực.
        await db.scalar(select(User.id).where(User.id == doctor_id).with_for_update(of=User))
        await db.scalar(select(Doctor.doctor_id).where(Doctor.doctor_id == doctor_id)
                        .with_for_update(of=Doctor, read=True))
    eligible_id = await db.scalar(eligible_doctor_ids().where(Doctor.doctor_id == doctor_id))
    if eligible_id is None:
        if for_update:
            await db.rollback()
        raise HTTPException(403, "Bác sĩ chưa được duyệt hoặc không đủ điều kiện quản lý lịch.")
    return eligible_id
