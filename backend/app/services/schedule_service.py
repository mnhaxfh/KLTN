# app/services/schedule_service.py
from calendar import monthrange
from datetime import date
from fastapi import HTTPException, status

class ScheduleService:
    def __init__(self, schedule_repo, slot_repo, db):
        self.schedule_repo = schedule_repo
        self.slot_repo = slot_repo
        self.db = db

    async def register_workday(self, doctor_id, work_date: date):
        if work_date < date.today():
            raise HTTPException(422, "Không thể đăng ký ngày trong quá khứ")
        # Không giới hạn số bác sĩ/ngày, không giới hạn số ngày/tuần — lễ tân toàn quyền sắp xếp.
        return await self.schedule_repo.create_schedule_with_slots(doctor_id, work_date)

    async def unregister_workday(self, schedule_id, doctor_id):
        result = await self.schedule_repo.deactivate_schedule(schedule_id, doctor_id)
        if result is False:
            raise HTTPException(409, "Ngày này đã có bệnh nhân đặt lịch — huỷ các lịch hẹn liên quan trước.")
        if result is None:
            raise HTTPException(404, "Không tìm thấy lịch làm việc này")

    async def bulk_set_month(self, doctor_id, year: int, month: int, target_work_days: list[int]):
        """
        Nhận nguyên danh sách ngày-trong-tháng muốn làm việc, tự so sánh với các ngày đã đăng ký sẵn,
        rồi gọi register/unregister CHO TỪNG NGÀY MỘT (không gộp chung 1 transaction) — 1 ngày lỗi
        (vd đã có bệnh nhân đặt) không ảnh hưởng tới các ngày khác trong cùng lần lưu.
        """
        days_in_month = monthrange(year, month)[1]
        if any(d < 1 or d > days_in_month for d in target_work_days):
            raise HTTPException(422, f"Tháng {month}/{year} chỉ có {days_in_month} ngày.")

        existing_schedules = await self.schedule_repo.list_for_doctor_in_month(doctor_id, year, month)
        existing_days = {s.work_date.day: s for s in existing_schedules}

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
            schedule = existing_days[day]
            try:
                await self.unregister_workday(schedule.id, doctor_id)
                succeeded_remove.append(day)
            except HTTPException as e:
                failed.append({"day": day, "reason": e.detail})

        return {"added": succeeded_add, "removed": succeeded_remove, "failed": failed}

    async def list_workdays(self, doctor_id, from_date: date, to_date: date):
        return await self.schedule_repo.list_for_doctor(doctor_id, from_date, to_date)

    async def get_available_dates_any_doctor(self, from_date: date, to_date: date):
        times = await self.slot_repo.get_available_times_range(from_date, to_date)
        dates_with_slot = {t["start_time"].date() for t in times if t["open_count"] > 0}
        results, cursor = [], from_date
        while cursor <= to_date:
            results.append({"date": cursor, "has_available_slot": cursor in dates_with_slot})
            cursor += __import__("datetime").timedelta(days=1)
        return results

    async def get_available_times(self, target_date: date):
        return await self.slot_repo.get_available_times(target_date)