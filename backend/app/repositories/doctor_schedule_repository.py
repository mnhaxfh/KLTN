# app/repositories/doctor_schedule_repository.py
from datetime import datetime, timedelta, date, timezone
from sqlalchemy import select, delete, func as sa_func, extract
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot, SlotStatus
from app.core.config import DEFAULT_WORK_START, DEFAULT_WORK_END, SLOT_DURATION_MINUTES, LUNCH_BREAK_START, LUNCH_BREAK_END

class DoctorScheduleRepository:
    def __init__(self, db):
        self.db = db

    async def create_schedule_with_slots(self, doctor_id, work_date: date) -> DoctorSchedule:
        schedule = DoctorSchedule(
            doctor_id=doctor_id, work_date=work_date,
            start_time=DEFAULT_WORK_START, end_time=DEFAULT_WORK_END, slot_duration_minutes=SLOT_DURATION_MINUTES,
        )
        self.db.add(schedule)
        await self.db.flush()  # cần schedule.id trước khi tạo slot

        cursor = datetime.combine(work_date, DEFAULT_WORK_START).replace(tzinfo=timezone.utc)
        end    = datetime.combine(work_date, DEFAULT_WORK_END).replace(tzinfo=timezone.utc)
        lunch_start = datetime.combine(work_date, LUNCH_BREAK_START).replace(tzinfo=timezone.utc)
        lunch_end   = datetime.combine(work_date, LUNCH_BREAK_END).replace(tzinfo=timezone.utc)

        while cursor < end:
            nxt = cursor + timedelta(minutes=SLOT_DURATION_MINUTES)
            # Slot nằm trong khung giờ nghỉ (11:00–14:00) → tạo ra với BLOCKED ngay
            is_lunch = cursor >= lunch_start and cursor < lunch_end
            self.db.add(DoctorTimeSlot(
                schedule_id=schedule.id,
                doctor_id=doctor_id,
                start_time=cursor,
                end_time=nxt,
                status="BLOCKED" if is_lunch else "AVAILABLE",
            ))
            cursor = nxt

        await self.db.commit()
        await self.db.refresh(schedule)
        return schedule  # 24 slot (8h-20h, 30 phút) được tạo kèm theo, cùng 1 transaction

    async def deactivate_schedule(self, schedule_id, doctor_id):
        """
        Xóa hẳn schedule + tất cả slot AVAILABLE/BLOCKED của ngày đó.
        Trả False nếu còn slot BOOKED (bệnh nhân đã đặt → không được xóa).
        Trả None nếu không tìm thấy hoặc không đúng chủ.
        """
        booked_count = (await self.db.execute(
            select(sa_func.count()).select_from(DoctorTimeSlot).where(
                DoctorTimeSlot.schedule_id == schedule_id,
                DoctorTimeSlot.status == "BOOKED",
            )
        )).scalar_one()
        if booked_count > 0:
            return False

        schedule = await self.db.get(DoctorSchedule, schedule_id)
        if not schedule or schedule.doctor_id != doctor_id:
            return None

        # Xóa tất cả slot không có bệnh nhân (AVAILABLE + BLOCKED + RESERVED)
        await self.db.execute(
            delete(DoctorTimeSlot).where(
                DoctorTimeSlot.schedule_id == schedule_id,
                DoctorTimeSlot.status.in_(["AVAILABLE", "BLOCKED", "RESERVED"]),
            )
        )
        # Xóa luôn schedule row — không còn slot BOOKED nào ở đây
        await self.db.delete(schedule)
        await self.db.commit()
        return True

    async def list_for_doctor(self, doctor_id, from_date: date, to_date: date):
        result = await self.db.execute(
            select(DoctorSchedule).where(
                DoctorSchedule.doctor_id == doctor_id, DoctorSchedule.is_active == True,
                DoctorSchedule.work_date >= from_date, DoctorSchedule.work_date <= to_date,
            )
        )
        return result.scalars().all()

    async def list_for_doctor_in_month(self, doctor_id, year: int, month: int):
        result = await self.db.execute(
            select(DoctorSchedule).where(
                DoctorSchedule.doctor_id == doctor_id, DoctorSchedule.is_active == True,
                extract("year", DoctorSchedule.work_date) == year,
                extract("month", DoctorSchedule.work_date) == month,
            )
        )
        return result.scalars().all()

    async def get_doctor_count_for_day(self, target_date: date) -> int:
        """Chỉ dùng để HIỂN THỊ thông tin cho lễ tân biết đã có bao nhiêu bác sĩ/ngày — không dùng để giới hạn."""
        result = await self.db.execute(
            select(sa_func.count(sa_func.distinct(DoctorSchedule.doctor_id))).where(
                DoctorSchedule.work_date == target_date, DoctorSchedule.is_active == True,
            )
        )
        return result.scalar_one()