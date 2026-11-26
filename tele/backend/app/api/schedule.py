from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel, Field
from datetime import date
from uuid import UUID

from app.db.session import get_db
from app.core.dependencies import require_role, get_current_user
from app.models.user import UserRole
from app.models.doctor import Doctor
from app.repositories.doctor_schedule_repository import DoctorScheduleRepository
from app.repositories.slot_repository import SlotRepository
from app.services.schedule_service import ScheduleService
from app.services.system_audit import remember_result
from app.core.access_policy import eligible_doctor_ids
from app.schemas.schedule import (
    BookingDateOut, BookingDoctorOut, BookingDoctorProfileOut, DoctorBookingSlotsOut,
)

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
    request: Request = None,
):
    """Đăng ký ngày làm cho bác sĩ đủ điều kiện; không nhận ngày quá khứ."""
    schedule = await service.register_workday(current_user.id, payload.work_date)
    remember_result(request, target_id=schedule.id)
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
    year: int = Field(ge=1, le=9999)
    month: int = Field(ge=1, le=12)
    work_days: list[int]        # danh sách ngày trong tháng muốn làm việc, vd [1,3,5,8,10]
    doctor_id: UUID | None = None  # admin/lễ tân chọn bác sĩ; doctor dùng current_user.id


async def schedule_actor(
    current_user=Depends(require_role(UserRole.doctor, UserRole.receptionist, UserRole.admin)),
):
    # Chỉ mở quản lý lịch cho admin được xác thực từ dentAI.
    if current_user.role == UserRole.admin and current_user.identity_source != "dentai":
        raise HTTPException(403, "Chỉ quản trị viên dentAI được quản lý lịch trực.")
    return current_user


async def target_doctor_id(current_user, doctor_id: UUID | None, db: AsyncSession) -> UUID:
    if current_user.role == UserRole.doctor:
        doctor_id = current_user.id
    if doctor_id is None:
        raise HTTPException(400, "Vui lòng chọn bác sĩ cần quản lý lịch.")
    doctor = await db.scalar(eligible_doctor_ids().where(Doctor.doctor_id == doctor_id))
    if doctor is None:
        raise HTTPException(404, "Không tìm thấy bác sĩ đang hoạt động và đã được duyệt.")
    return doctor


@router.put("/workdays/bulk-month")
async def bulk_set_month(
    payload: BulkMonthIn,
    current_user=Depends(schedule_actor),
    service: ScheduleService = Depends(get_schedule_service),
    request: Request = None,
):
    """
    Đặt lịch cả tháng: mỗi ngày xử lý độc lập — 1 ngày lỗi không ảnh hưởng ngày khác.
    - Doctor: tự đặt lịch của mình (doctor_id bỏ trống).
    - Admin dentAI / lễ tân: bắt buộc truyền doctor_id để đặt cho bác sĩ cụ thể.
    Trả về {added, removed, failed}.
    """
    target_id = await target_doctor_id(current_user, payload.doctor_id, service.db)
    remember_result(request, target_id=target_id, year=payload.year, month=payload.month,
                    days_requested=len(set(payload.work_days)))

    result = await service.bulk_set_month(
        target_id, payload.year, payload.month, payload.work_days
    )
    remember_result(request, target_id=target_id, year=payload.year, month=payload.month,
                    days_requested=len(set(payload.work_days)), added_count=len(result["added"]),
                    removed_count=len(result["removed"]), failed_count=len(result["failed"]))
    return result


@router.get("/workdays")
async def list_workdays(
    from_date: date,
    to_date: date,
    doctor_id: UUID | None = None,
    current_user=Depends(schedule_actor),
    service: ScheduleService = Depends(get_schedule_service),
):
    target_id = await target_doctor_id(current_user, doctor_id, service.db)
    return await service.list_workdays(target_id, from_date, to_date)


# ─── Lịch trống cho luồng đặt lịch chọn bác sĩ ────────────────────────────────

@router.get("/booking/dates", response_model=list[BookingDateOut])
async def booking_dates(
    from_date: date,
    to_date: date,
    current_user=Depends(require_role(UserRole.patient, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Ngày còn giờ đặt được theo mốc đặt lịch của máy chủ."""
    return await service.get_booking_dates(from_date, to_date)


@router.get("/booking/doctor-directory", response_model=list[BookingDoctorProfileOut])
async def booking_doctor_directory(
    current_user=Depends(require_role(UserRole.patient, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    return await service.get_booking_doctor_directory()


@router.get("/booking/doctor-dates", response_model=list[BookingDateOut])
async def booking_doctor_dates(
    doctor_id: UUID,
    from_date: date,
    to_date: date,
    current_user=Depends(require_role(UserRole.patient, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    return await service.get_booking_doctor_dates(doctor_id, from_date, to_date)


@router.get("/booking/doctors", response_model=list[BookingDoctorOut])
async def booking_doctors(
    target_date: date,
    current_user=Depends(require_role(UserRole.patient, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Bác sĩ trực trong ngày; vẫn trả bác sĩ hết giờ trống để giao diện vô hiệu hóa."""
    return await service.get_booking_doctors(target_date)


@router.get("/booking/slots", response_model=DoctorBookingSlotsOut)
async def booking_slots(
    target_date: date,
    doctor_id: UUID,
    current_user=Depends(require_role(UserRole.patient, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Giờ trống/bận của đúng bác sĩ, không trả dữ liệu bệnh nhân đã giữ hoặc đặt giờ."""
    return await service.get_doctor_booking_slots(doctor_id, target_date)


# ─── API lịch trống hiện dùng bởi giao diện đặt/đổi lịch cũ ───────────────────

@router.get("/available-dates")
async def available_dates(
    from_date: date,
    to_date: date,
    current_user=Depends(require_role(UserRole.patient, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Trả về danh sách ngày + has_available_slot để FE tô màu lịch tháng."""
    return await service.get_available_dates_any_doctor(from_date, to_date)


@router.get("/available-doctors")
async def available_doctors(
    target_date: date,
    current_user=Depends(require_role(UserRole.patient, UserRole.receptionist)),
    service: ScheduleService = Depends(get_schedule_service),
):
    """Trả về các bác sĩ đã đăng ký làm việc trong ngày đã chọn."""
    return await service.slot_repo.list_doctors_for_day(target_date)


@router.get("/available-times")
async def available_times(
    target_date: date,
    current_user=Depends(require_role(UserRole.patient, UserRole.receptionist)),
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
