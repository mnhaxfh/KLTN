# app/repositories/slot_repository.py
from datetime import datetime, timedelta, date, time
from sqlalchemy import select, update, and_, func
from app.models.doctor_time_slot import DoctorTimeSlot, SlotStatus
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor import Doctor
from app.models.user import User
from app.core.access_policy import doctor_eligibility_conditions, eligible_doctor_ids
from app.utils.datetime import as_slot_datetime, as_vietnam_datetime


class SlotRepository:
    def __init__(self, db):
        self.db = db

    def _scheduled_slots(self):
        return (
            select(DoctorTimeSlot)
            .select_from(DoctorTimeSlot)
            .join(DoctorSchedule, DoctorSchedule.id == DoctorTimeSlot.schedule_id)
            .join(Doctor, Doctor.doctor_id == DoctorTimeSlot.doctor_id)
            .join(User, User.id == Doctor.doctor_id)
            .where(
                DoctorSchedule.is_active.is_(True),
                DoctorSchedule.doctor_id == DoctorTimeSlot.doctor_id,
                DoctorSchedule.work_date == func.date(DoctorTimeSlot.start_time),
                *doctor_eligibility_conditions(),
            )
        )

    def _available_slots(self):
        return self._scheduled_slots().where(DoctorTimeSlot.status == SlotStatus.available)

    async def list_slots_for_day(self, doctor_id, target_date: date):
        """Tất cả slot của bác sĩ trong 1 ngày, sắp xếp theo giờ — dùng để bác sĩ block/unblock từng slot."""
        from sqlalchemy import select as sa_select
        result = await self.db.execute(
            sa_select(DoctorTimeSlot)
            .where(
                DoctorTimeSlot.doctor_id == doctor_id,
                DoctorTimeSlot.start_time >= datetime.combine(target_date, time.min),
                DoctorTimeSlot.start_time < datetime.combine(target_date + timedelta(days=1), time.min),
            )
            .order_by(DoctorTimeSlot.start_time)
        )
        slots = result.scalars().all()
        return [
            {
                "id": str(s.id),
                "start_time": as_vietnam_datetime(s.start_time).isoformat(),
                "end_time": as_vietnam_datetime(s.end_time).isoformat(),
                "status": s.status,
            }
            for s in slots
        ]

    async def reserve_and_confirm_by_time(self, target_datetime: datetime, patient_id) -> DoctorTimeSlot | None:
        """
        Bốc đúng 1 slot còn trống tại giờ này (bất kỳ bác sĩ nào đang rảnh) và đặt BOOKED luôn trong
        1 câu SQL atomic. Dùng FOR UPDATE SKIP LOCKED để nhiều bệnh nhân bấm cùng lúc mỗi người vẫn
        nhận đúng 1 bác sĩ khác nhau, không ai phải chờ ai, không có race condition.
        """
        # The slot table stores Vietnam wall-clock values without timezone.
        target_datetime = as_slot_datetime(target_datetime)
        candidate = (
            self._available_slots()
            .with_only_columns(DoctorTimeSlot.id)
            .where(DoctorTimeSlot.start_time == target_datetime)
            .order_by(DoctorTimeSlot.doctor_id)
            .limit(1)
            .with_for_update(of=DoctorTimeSlot, skip_locked=True)
            .scalar_subquery()
        )
        result = await self.db.execute(
            update(DoctorTimeSlot)
            .where(DoctorTimeSlot.id == candidate)
            .values(status=SlotStatus.booked, reserved_by_patient_id=patient_id, reserved_until=None)
            .returning(DoctorTimeSlot)
            .execution_options(synchronize_session=False)
        )
        # KHÔNG commit ở đây — Service gộp chung 1 transaction với INSERT appointments,
        # để nếu tạo appointment lỗi thì rollback luôn, không để slot BOOKED "mồ côi".
        return result.scalar_one_or_none()

    async def reserve_for_doctor(
        self, target_datetime: datetime, patient_id, doctor_id, *, not_before: datetime,
        exact_end_time: datetime | None = None,
    ) -> DoctorTimeSlot | None:
        """Giữ đúng chỗ đã chọn, cùng giao dịch với lịch hẹn và sự kiện đồng bộ."""
        target_datetime = as_slot_datetime(target_datetime)
        not_before = as_slot_datetime(not_before)
        if target_datetime < not_before:
            return None
        interval_conditions = []
        if exact_end_time is not None:
            exact_end_time = as_slot_datetime(exact_end_time)
            if exact_end_time <= target_datetime or exact_end_time.date() != target_datetime.date():
                return None
            interval_conditions.extend([
                DoctorTimeSlot.end_time == exact_end_time,
                DoctorSchedule.start_time <= target_datetime.time(),
                DoctorSchedule.end_time >= exact_end_time.time(),
            ])

        # SSO/account sync khóa User trước Doctor. Giữ cùng thứ tự để trạng
        # thái tài khoản không thể đổi giữa kiểm tra điều kiện và lưu lịch.
        user_id = await self.db.scalar(
            select(User.id).where(User.id == doctor_id).with_for_update(of=User)
        )
        if user_id is None:
            return None
        eligible_doctor = await self.db.scalar(
            select(Doctor.doctor_id)
            .join(User, User.id == Doctor.doctor_id)
            .where(Doctor.doctor_id == doctor_id, *doctor_eligibility_conditions())
            # NO KEY UPDATE vẫn chặn đổi trạng thái duyệt, đồng thời cho
            # phép hồ sơ lâm sàng lấy KEY SHARE để gán khóa ngoại bác sĩ.
            .with_for_update(of=Doctor, key_share=True)
        )
        if eligible_doctor is None:
            return None
        schedule_id = await self.db.scalar(
            select(DoctorSchedule.id)
            .where(
                DoctorSchedule.doctor_id == doctor_id,
                DoctorSchedule.work_date == target_datetime.date(),
                DoctorSchedule.is_active.is_(True),
            )
            .with_for_update(of=DoctorSchedule)
        )
        if schedule_id is None:
            return None

        # Xóa lịch trực cũng khóa Schedule trước slot. Truy vấn cuối kiểm
        # tra lại mọi điều kiện, không chuyển sang bác sĩ khác khi hết chỗ.
        candidate = (
            self._available_slots()
            .with_only_columns(DoctorTimeSlot.id)
            .where(
                DoctorTimeSlot.doctor_id == doctor_id,
                DoctorTimeSlot.schedule_id == schedule_id,
                DoctorTimeSlot.start_time == target_datetime,
                DoctorTimeSlot.start_time >= not_before,
                *interval_conditions,
            )
            .limit(1)
            .with_for_update(of=DoctorTimeSlot, skip_locked=True)
            .scalar_subquery()
        )
        result = await self.db.execute(
            update(DoctorTimeSlot)
            .where(DoctorTimeSlot.id == candidate)
            .values(status=SlotStatus.booked, reserved_by_patient_id=patient_id, reserved_until=None)
            .returning(DoctorTimeSlot)
            .execution_options(synchronize_session=False, populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def _available_times_between(
        self, from_date: date, to_date: date, *, doctor_id=None, not_before: datetime | None = None,
    ):
        conditions = [
            DoctorTimeSlot.start_time >= datetime.combine(from_date, time.min),
            DoctorTimeSlot.start_time < datetime.combine(to_date + timedelta(days=1), time.min),
        ]
        if doctor_id is not None:
            conditions.append(DoctorTimeSlot.doctor_id == doctor_id)
        if not_before is not None:
            conditions.append(DoctorTimeSlot.start_time >= as_slot_datetime(not_before))
        result = await self.db.execute(
            self._available_slots()
            .with_only_columns(DoctorTimeSlot.start_time, func.count().label("open_count"))
            .where(*conditions)
            .group_by(DoctorTimeSlot.start_time)
            .order_by(DoctorTimeSlot.start_time)
        )
        return [
            {"start_time": as_vietnam_datetime(row.start_time).isoformat(), "open_count": row.open_count}
            for row in result.all()
        ]

    async def get_available_times(
        self, target_date: date, *, doctor_id=None, not_before: datetime | None = None,
    ):
        """Mốc giờ còn trống trong ngày, có thể lọc theo bác sĩ và giờ bắt đầu tối thiểu."""
        return await self._available_times_between(
            target_date, target_date, doctor_id=doctor_id, not_before=not_before,
        )

    async def list_booking_doctor_directory(self, today: date):
        has_workday = select(DoctorSchedule.id).where(
            DoctorSchedule.doctor_id == Doctor.doctor_id,
            DoctorSchedule.is_active.is_(True),
            DoctorSchedule.work_date >= today,
        ).exists()
        result = await self.db.execute(
            select(Doctor.doctor_id, Doctor.full_name, Doctor.specialty)
            .join(User, User.id == Doctor.doctor_id)
            .where(*doctor_eligibility_conditions(), has_workday)
            .order_by(Doctor.full_name, Doctor.doctor_id)
        )
        return [dict(row) for row in result.mappings()]

    async def list_booking_doctor_dates(
        self, doctor_id, from_date: date, to_date: date, *, not_before: datetime,
    ):
        has_available_slot = select(DoctorTimeSlot.id).where(
            DoctorTimeSlot.schedule_id == DoctorSchedule.id,
            DoctorTimeSlot.doctor_id == DoctorSchedule.doctor_id,
            func.date(DoctorTimeSlot.start_time) == DoctorSchedule.work_date,
            DoctorTimeSlot.status == SlotStatus.available,
            DoctorTimeSlot.start_time >= as_slot_datetime(not_before),
        ).exists()
        result = await self.db.execute(
            select(DoctorSchedule.work_date.label("date"),
                   has_available_slot.label("has_available_slot"))
            .where(
                DoctorSchedule.doctor_id == doctor_id,
                DoctorSchedule.doctor_id.in_(eligible_doctor_ids()),
                DoctorSchedule.is_active.is_(True),
                DoctorSchedule.work_date.between(from_date, to_date),
            )
            .order_by(DoctorSchedule.work_date)
        )
        return [dict(row) for row in result.mappings()]

    async def list_doctors_for_day(self, target_date: date, *, not_before: datetime | None = None):
        """Danh sách bác sĩ đã đăng ký làm việc trong ngày và số slot còn trống."""
        slot_conditions = [
            DoctorTimeSlot.schedule_id == DoctorSchedule.id,
            DoctorTimeSlot.doctor_id == DoctorSchedule.doctor_id,
            DoctorTimeSlot.status == SlotStatus.available,
            DoctorTimeSlot.start_time >= datetime.combine(target_date, time.min),
            DoctorTimeSlot.start_time < datetime.combine(target_date + timedelta(days=1), time.min),
        ]
        if not_before is not None:
            slot_conditions.append(DoctorTimeSlot.start_time >= as_slot_datetime(not_before))
        result = await self.db.execute(
            select(
                Doctor.doctor_id,
                Doctor.full_name,
                Doctor.specialty,
                func.count(DoctorTimeSlot.id).label("available_slot_count"),
            )
            .select_from(DoctorSchedule)
            .join(Doctor, Doctor.doctor_id == DoctorSchedule.doctor_id)
            .join(User, User.id == Doctor.doctor_id)
            .outerjoin(
                DoctorTimeSlot,
                and_(*slot_conditions),
            )
            .where(
                DoctorSchedule.work_date == target_date,
                DoctorSchedule.is_active.is_(True),
                *doctor_eligibility_conditions(),
            )
            .group_by(Doctor.doctor_id, Doctor.full_name, Doctor.specialty)
            .order_by(Doctor.full_name)
        )
        return [
            {
                "doctor_id": str(row.doctor_id),
                "full_name": row.full_name,
                "specialty": row.specialty,
                "available_slot_count": row.available_slot_count,
            }
            for row in result.all()
        ]

    async def get_available_times_range(
        self, from_date: date, to_date: date, *, doctor_id=None, not_before: datetime | None = None,
    ):
        """Giống trên nhưng gộp theo cả khoảng ngày — dùng để tô mờ/sáng lịch tháng cho bệnh nhân."""
        return await self._available_times_between(
            from_date, to_date, doctor_id=doctor_id, not_before=not_before,
        )

    async def list_booking_slots_for_day(self, doctor_id, target_date: date):
        """Slot của bác sĩ đủ điều kiện trong lịch trực đang hoạt động, gồm cả giờ không thể đặt."""
        result = await self.db.execute(
            self._scheduled_slots()
            .where(
                DoctorTimeSlot.doctor_id == doctor_id,
                DoctorSchedule.work_date == target_date,
                DoctorTimeSlot.start_time >= datetime.combine(target_date, time.min),
                DoctorTimeSlot.start_time < datetime.combine(target_date + timedelta(days=1), time.min),
            )
            .order_by(DoctorTimeSlot.start_time)
        )
        return result.scalars().all()

    async def set_blocked(self, slot_id, doctor_id, is_doctor_self, blocked: bool) -> DoctorTimeSlot | None:
        """Lễ tân đánh dấu bận cho BẤT KỲ bác sĩ nào; bác sĩ chỉ tự đánh dấu ca của chính mình."""
        new_status = "BLOCKED" if blocked else "AVAILABLE"
        old_status_filter = "BLOCKED" if not blocked else "AVAILABLE"

        conditions = [
            DoctorTimeSlot.id == slot_id,
            DoctorTimeSlot.status == old_status_filter,
            DoctorTimeSlot.doctor_id.in_(eligible_doctor_ids()),
        ]
        if is_doctor_self:
            conditions.append(DoctorTimeSlot.doctor_id == doctor_id)  # bác sĩ chỉ block ca của chính mình

        result = await self.db.execute(
            update(DoctorTimeSlot).where(*conditions).values(status=new_status).returning(DoctorTimeSlot)
        )
        row = result.first()
        await self.db.commit()
        return row[0] if row else None  # None: slot đang BOOKED/RESERVED, hoặc không đúng chủ (bác sĩ)

    async def release(self, slot_id, commit: bool = True):
        """Gọi khi appointment bị huỷ — trả slot về AVAILABLE để bệnh nhân khác đặt lại."""
        await self.db.execute(
            update(DoctorTimeSlot).where(DoctorTimeSlot.id == slot_id).values(
                status="AVAILABLE", reserved_until=None, reserved_by_patient_id=None
            )
        )
        if commit:
            await self.db.commit()
