from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.models.user import UserRole
from app.repositories.doctor_repository import DoctorRepository
from app.repositories.admin_repository import AdminRepository
from app.services.admin_service import AdminService
from app.schemas.doctor import DoctorAdminOut
from app.schemas.receptionist import ReceptionistCreate

router = APIRouter(prefix="/admin", tags=["Admin"])


def get_admin_service(db: AsyncSession = Depends(get_db)) -> AdminService:
    return AdminService(DoctorRepository(db), AdminRepository(db), db)


@router.put("/doctors/{doctor_id}/approve")
async def approve_doctor(
    doctor_id,
    current_user=Depends(require_role(UserRole.admin, UserRole.super_admin)),
    service: AdminService = Depends(get_admin_service),
):
    return await service.approve_doctor(current_user.id, doctor_id)


# Receptionist được xem danh sách bác sĩ; doctor/patient bị chặn
@router.get("/doctors", response_model=list[DoctorAdminOut])
async def list_doctors(
    approval_status: str | None = None,
    current_user=Depends(
        require_role(UserRole.admin, UserRole.super_admin, UserRole.receptionist)
    ),
    service: AdminService = Depends(get_admin_service),
):
    return await service.doctor_repo.list_all(approval_status)


# Chỉ admin/super_admin tạo tài khoản lễ tân
@router.post("/receptionists", status_code=201)
async def create_receptionist(
    payload: ReceptionistCreate,
    current_user=Depends(require_role(UserRole.admin, UserRole.super_admin)),
    service: AdminService = Depends(get_admin_service),
):
    return await service.create_receptionist(payload)
