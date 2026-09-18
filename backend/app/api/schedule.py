from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel
from datetime import date

from app.db.session import get_db
from app.core.dependencies import require_role, get_current_user
from app.models.user import UserRole
from app.repositories.doctor_schedule_repository import DoctorScheduleRepository
from app.repositories.slot_repository import SlotRepository
from app.services.schedule_service import ScheduleService

router = APIRouter(prefix="/schedule", tags=["Schedule"])


def get_schedule_service(db: AsyncSession = Depends(get_db)) -> ScheduleService:
    return ScheduleService(
        schedule_repo=DoctorScheduleRepository(db),
        slot_repo=SlotRepository(db),
        db=db,
    )


# ─── Bác sĩ tự đăng ký / huỷ ngày làm việc ───────────────────────────────────

class WorkdayIn(BaseModel):
    work_date: date


@router.post("/workdays", status_code=201)
async def register_workday(
    payload: WorkdayIn,
    current_user=Depends(require_role(UserRole.doctor)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Đăng ký 1 ngày làm việc — chỉ chặn ngày quá khứ, không giới hạn số bác sĩ/ngày."""
    schedule = await service.register_workday(current_user.id, payload.work_date)
    return {"id": str(schedule.id), "work_date": schedule.work_date}


@router.delete("/workdays/{schedule_id}", status_code=204)
async def unregister_workday(
    schedule_id: str,
    current_user=Depends(require_role(UserRole.doctor)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Huỷ đăng ký ngày làm — lỗi 409 nếu đã có bệnh nhân đặt slot trong ngày đó."""
    await service.unregister_workday(schedule_id, current_user.id)


class BulkMonthIn(BaseModel):
    year: int
    month: int
    work_days: list[int]        # danh sách ngày trong tháng muốn làm việc, vd [1,3,5,8,10]
    doctor_id: str | None = None  # chỉ receptionist dùng; doctor bỏ trống (dùng current_user.id)


@router.put("/workdays/bulk-month")
async def bulk_set_month(
    payload: BulkMonthIn,
    current_user=Depends(require_role(UserRole.doctor, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """
    Đặt lịch cả tháng: mỗi ngày xử lý độc lập — 1 ngày lỗi không ảnh hưởng ngày khác.
    - Doctor: tự đặt lịch của mình (doctor_id bỏ trống).
    - Receptionist: bắt buộc truyền doctor_id để đặt cho bác sĩ cụ thể.
    Trả về {added, removed, failed}.
    """
    from uuid import UUID
    from fastapi import HTTPException

    if current_user.role == UserRole.receptionist:
        if not payload.doctor_id:
            raise HTTPException(400, "Receptionist phải truyền doctor_id")
        target_doctor_id = UUID(payload.doctor_id)
    else:
        target_doctor_id = current_user.id

    return await service.bulk_set_month(
        target_doctor_id, payload.year, payload.month, payload.work_days
    )


@router.get("/workdays")
async def list_workdays(
    from_date: date,
    to_date: date,
    doctor_id: str | None = None,
    current_user=Depends(require_role(UserRole.doctor, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    from uuid import UUID
    from fastapi import HTTPException
    if current_user.role == UserRole.receptionist:
        if not doctor_id:
            raise HTTPException(400, "Receptionist phải truyền doctor_id")
        target_id = UUID(doctor_id)
    else:
        target_id = current_user.id
    return await service.list_workdays(target_id, from_date, to_date)


# ─── Bệnh nhân xem slot trống ─────────────────────────────────────────────────

@router.get("/available-dates")
async def available_dates(
    from_date: date,
    to_date: date,
    current_user=Depends(require_role(UserRole.patient)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Trả về danh sách ngày + has_available_slot để FE tô màu lịch tháng."""
    return await service.get_available_dates_any_doctor(from_date, to_date)


@router.get("/available-times")
async def available_times(
    target_date: date,
    current_user=Depends(require_role(UserRole.patient)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Trả về các mốc giờ còn trống trong ngày kèm số bác sĩ rảnh."""
    return await service.get_available_times(target_date)


# ─── Xem slot của 1 ngày (bác sĩ xem slot của mình) ──────────────────────────

@router.get("/slots")
async def list_slots_for_day(
    target_date: date,
    current_user=Depends(require_role(UserRole.doctor, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Trả về tất cả slot của bác sĩ trong 1 ngày kèm status — để bác sĩ block/unblock từng slot."""
    from uuid import UUID
    doctor_id = current_user.id
    return await service.slot_repo.list_slots_for_day(doctor_id, target_date)


# ─── Block / Unblock slot ─────────────────────────────────────────────────────

@router.put("/slots/{slot_id}/block")
async def block_slot(
    slot_id: str,
    current_user=Depends(require_role(UserRole.doctor, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """
    Lễ tân block bất kỳ ca nào; bác sĩ chỉ block ca của chính mình.
    Trả 409 nếu slot đang BOOKED.
    """
    is_doctor = current_user.role == UserRole.doctor
    result = await service.slot_repo.set_blocked(
        slot_id=slot_id,
        doctor_id=current_user.id,
        is_doctor_self=is_doctor,
        blocked=True,
    )
    if result is None:
        from fastapi import HTTPException
        raise HTTPException(
            409,
            "Không thể block: slot đang BOOKED hoặc bạn không có quyền với slot này"
        )
    return {"status": "blocked", "slot_id": slot_id}


@router.put("/slots/{slot_id}/unblock")
async def unblock_slot(
    slot_id: str,
    current_user=Depends(require_role(UserRole.doctor, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Gỡ block slot."""
    is_doctor = current_user.role == UserRole.doctor
    result = await service.slot_repo.set_blocked(
        slot_id=slot_id,
        doctor_id=current_user.id,
        is_doctor_self=is_doctor,
        blocked=False,
    )
    if result is None:
        from fastapi import HTTPException
        raise HTTPException(
            409,
            "Không thể unblock: slot không đang ở trạng thái BLOCKED hoặc bạn không có quyền"
        )
    return {"status": "unblocked", "slot_id": slot_id}
