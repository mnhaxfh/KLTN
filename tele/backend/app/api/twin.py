from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.models.user import UserRole
from app.repositories.twin_repository import TwinRepository
from app.repositories.doctor_repository import DoctorRepository
from app.services.twin_service import TwinService
from app.schemas.twin import TwinCreate, TwinUpdate, TwinPrivateOut, TwinPublicOut

router = APIRouter(tags=["Digital Twin"])

def get_twin_service(db: AsyncSession = Depends(get_db)) -> TwinService:
    return TwinService(TwinRepository(db), DoctorRepository(db))

@router.post("/doctors/me/twin", response_model=TwinPrivateOut, status_code=201)
async def create_twin(payload: TwinCreate, current_user = Depends(require_role(UserRole.doctor)),
                       service: TwinService = Depends(get_twin_service)):
    return await service.create(current_user.id, payload.model_dump())

@router.get("/doctors/me/twin", response_model=TwinPrivateOut)
async def get_my_twin(current_user = Depends(require_role(UserRole.doctor)),
                       service: TwinService = Depends(get_twin_service)):
    return await service.get_own(current_user.id)

@router.put("/doctors/me/twin", response_model=TwinPrivateOut)
async def update_my_twin(payload: TwinUpdate, current_user = Depends(require_role(UserRole.doctor)),
                          service: TwinService = Depends(get_twin_service)):
    return await service.update_own(current_user.id, payload.model_dump(exclude_unset=True))

@router.get("/twins", response_model=list[TwinPublicOut])
async def list_twins(specialty: str | None = None, service: TwinService = Depends(get_twin_service)):
    return await service.list_public(specialty)