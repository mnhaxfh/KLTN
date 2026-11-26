from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.core.feature_access import require_local_admin_enabled
from app.models.user import UserRole
from app.repositories.doctor_repository import DoctorRepository
from app.repositories.admin_repository import AdminRepository
from app.services.admin_service import AdminService
from app.schemas.doctor import DoctorAdminOut
from app.schemas.receptionist import ReceptionistCreate
from app.services.doctor_directory import doctor_directory_outputs

router = APIRouter(prefix="/admin", tags=["Admin"])


def get_admin_service(db: AsyncSession = Depends(get_db)) -> AdminService:
    return AdminService(DoctorRepository(db), AdminRepository(db), db)


@router.put("/doctors/{doctor_id}/approve", dependencies=[Depends(require_local_admin_enabled)])
async def approve_doctor(
    doctor_id,
    current_user=Depends(require_role(UserRole.admin, UserRole.super_admin)),
    service: AdminService = Depends(get_admin_service),
):
    return await service.approve_doctor(current_user.id, doctor_id)


# Receptionist được xem danh sách bác sĩ; doctor/patient bị chặn
@router.get("/doctors", response_model=list[DoctorAdminOut])
async def list_doctors(
    response: Response,
    approval_status: str | None = None,
    for_scheduling: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user=Depends(
        require_role(UserRole.admin, UserRole.super_admin, UserRole.receptionist)
    ),
    service: AdminService = Depends(get_admin_service),
):
    response.headers["Cache-Control"] = "no-store"
    if for_scheduling:
        if current_user.role == UserRole.super_admin or (
            current_user.role == UserRole.admin and current_user.identity_source != "dentai"
        ):
            raise HTTPException(403, "Chỉ quản trị viên dentAI hoặc lễ tân được phân công lịch trực.")
        doctors = await service.doctor_repo.list_for_scheduling(approval_status)
    else:
        doctors = await service.doctor_repo.list_all(approval_status)
    return await doctor_directory_outputs(doctors, db)


# Chỉ admin/super_admin tạo tài khoản lễ tân
@router.post("/receptionists", status_code=201, dependencies=[Depends(require_local_admin_enabled)])
async def create_receptionist(
    payload: ReceptionistCreate,
    current_user=Depends(require_role(UserRole.admin, UserRole.super_admin)),
    service: AdminService = Depends(get_admin_service),
):
    return await service.create_receptionist(payload)
