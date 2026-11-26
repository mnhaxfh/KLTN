# app/services/schedule_service.py
from calendar import monthrange
from datetime import date, datetime, timedelta
from fastapi import HTTPException
from app.core.access_policy import require_eligible_doctor
from app.core.booking_policy import booking_window, slot_unavailable_reason
from app.utils.datetime import as_vietnam_datetime


MAX_BOOKING_DATE_RANGE_DAYS = 93


def validate_booking_date(target_date: date):
    # Truy vấn dùng mốc đầu ngày kế tiếp, nên không nhận ngày cuối kiểu date.
    if target_date == date.max:
        raise HTTPException(400, "Ngày truy vấn nằm ngoài phạm vi hỗ trợ.")


def validate_booking_date_range(from_date: date, to_date: date):
    validate_booking_date(to_date)
    if from_date > to_date:
        raise HTTPException(400, "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.")
    if (to_date - from_date).days + 1 > MAX_BOOKING_DATE_RANGE_DAYS:
        raise HTTPException(400, "Mỗi lần chỉ truy vấn tối đa 93 ngày.")


class ScheduleService:
    def __init__(self, schedule_repo, slot_repo, db):
        self.schedule_repo = schedule_repo
        self.slot_repo = slot_repo
        self.db = db

    async def register_workday(self, doctor_id, work_date: date):
        if work_date < date.today():
            raise HTTPException(422, "Không thể đăng ký ngày trong quá khứ")
        await require_eligible_doctor(self.db, doctor_id, for_update=True)
        # Không giới hạn số bác sĩ/ngày, không giới hạn số ngày/tuần — lễ tân toàn quyền sắp xếp.
        return await self.schedule_repo.create_schedule_with_slots(doctor_id, work_date)

    async def unregister_workday(self, schedule_id, doctor_id):
        await require_eligible_doctor(self.db, doctor_id, for_update=True)
        result = await self.schedule_repo.deactivate_schedule(schedule_id, doctor_id)
        if result is False:
            await self.db.rollback()
            raise HTTPException(409, "Ngày này đã có bệnh nhân đặt lịch — huỷ các lịch hẹn liên quan trước.")
        if result is None:
            await self.db.rollback()
            raise HTTPException(404, "Không tìm thấy lịch làm việc này")

    async def bulk_set_month(self, doctor_id, year: int, month: int, target_work_days: list[int]):
        """
        Nhận nguyên danh sách ngày-trong-tháng muốn làm việc, tự so sánh với các ngày đã đăng ký sẵn,
        rồi gọi register/unregister CHO TỪNG NGÀY MỘT (không gộp chung 1 transaction) — 1 ngày lỗi
        (vd đã có bệnh nhân đặt) không ảnh hưởng tới các ngày khác trong cùng lần lưu.
        """
        await require_eligible_doctor(self.db, doctor_id)
        days_in_month = monthrange(year, month)[1]
        if any(d < 1 or d > days_in_month for d in target_work_days):
            raise HTTPException(422, f"Tháng {month}/{year} chỉ có {days_in_month} ngày.")

        existing_schedules = await self.schedule_repo.list_for_doctor_in_month(doctor_id, year, month)
        # Giữ ID thuần: rollback của một ngày lỗi có thể expire các ORM object.
        existing_days = {s.work_date.day: s.id for s in existing_schedules}

        target_days = set(target_work_days)
        days_to_add = target_days - existing_days.keys()
        days_to_remove = existing_days.keys() - target_days

        succeeded_add, failed = [], []
        for day in sorted(days_to_add):
            try:
                await self.register_workday(doctor_id, date(year, month, day))
                succeeded_add.append(day)
            except HTTPException as e:
                failed.append({"day": day, "reason": e.detail})

        succeeded_remove = []
        for day in sorted(days_to_remove):
            try:
                await self.unregister_workday(existing_days[day], doctor_id)
                succeeded_remove.append(day)
            except HTTPException as e:
                failed.append({"day": day, "reason": e.detail})

        return {"added": succeeded_add, "removed": succeeded_remove, "failed": failed}

    async def list_workdays(self, doctor_id, from_date: date, to_date: date):
        await require_eligible_doctor(self.db, doctor_id)
        return await self.schedule_repo.list_for_doctor(doctor_id, from_date, to_date)

    async def get_available_dates_any_doctor(self, from_date: date, to_date: date):
        from datetime import datetime as _dt
        times = await self.slot_repo.get_available_times_range(from_date, to_date)
        # start_time is an ISO string (e.g. "2026-09-23T08:00:00+07:00") — parse it before calling .date()
        def _to_date(start_time_str: str) -> "date":
            return _dt.fromisoformat(start_time_str).date()
        dates_with_slot = {_to_date(t["start_time"]) for t in times if t["open_count"] > 0}
        results, cursor = [], from_date
        while cursor <= to_date:
            results.append({"date": cursor, "has_available_slot": cursor in dates_with_slot})
            cursor += __import__("datetime").timedelta(days=1)
        return results

    async def get_available_times(self, target_date: date):
        return await self.slot_repo.get_available_times(target_date)

    async def get_booking_dates(self, from_date: date, to_date: date):
        validate_booking_date_range(from_date, to_date)
        _, earliest = booking_window()
        times = await self.slot_repo.get_available_times_range(
            from_date, to_date, not_before=earliest,
        )
        available_dates = {
            as_vietnam_datetime(datetime.fromisoformat(row["start_time"])).date()
            for row in times if row["open_count"] > 0
        }
        return [
            {"date": day, "has_available_slot": day in available_dates}
            for offset in range((to_date - from_date).days + 1)
            for day in (from_date + timedelta(days=offset),)
        ]

    async def get_booking_doctor_directory(self):
        now, _ = booking_window()
        return await self.slot_repo.list_booking_doctor_directory(as_vietnam_datetime(now).date())

    async def get_booking_doctor_dates(self, doctor_id, from_date: date, to_date: date):
        validate_booking_date_range(from_date, to_date)
        _, earliest = booking_window()
        return await self.slot_repo.list_booking_doctor_dates(
            doctor_id, from_date, to_date, not_before=earliest,
        )

    async def get_booking_doctors(self, target_date: date):
        validate_booking_date(target_date)
        _, earliest = booking_window()
        doctors = await self.slot_repo.list_doctors_for_day(target_date, not_before=earliest)
        return [{**doctor, "can_book": doctor["available_slot_count"] > 0} for doctor in doctors]

    async def get_doctor_booking_slots(self, doctor_id, target_date: date):
        validate_booking_date(target_date)
        now, earliest = booking_window()
        slots = await self.slot_repo.list_booking_slots_for_day(doctor_id, target_date)
        if not slots:
            raise HTTPException(404, "Không tìm thấy khung giờ khám của bác sĩ trong ngày đã chọn.")
        result = []
        for slot in slots:
            reason = slot_unavailable_reason(
                slot.status, slot.start_time, now=now, earliest_booking_at=earliest,
            )
            result.append({
                "start_time": as_vietnam_datetime(slot.start_time),
                "end_time": as_vietnam_datetime(slot.end_time),
                "status": slot.status,
                "can_book": reason is None,
                "unavailable_reason": reason,
            })
        return {
            "doctor_id": doctor_id,
            "target_date": target_date,
            "server_time": as_vietnam_datetime(now),
            "earliest_booking_at": as_vietnam_datetime(earliest),
            "slots": result,
        }
