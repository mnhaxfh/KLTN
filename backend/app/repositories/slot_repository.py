# app/repositories/slot_repository.py
from datetime import datetime, timedelta, date, time
from sqlalchemy import select, update, text
from app.models.doctor_time_slot import DoctorTimeSlot, SlotStatus

class SlotRepository:
    def __init__(self, db):
        self.db = db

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
                "start_time": s.start_time.isoformat() + ("+07:00" if s.start_time.tzinfo is None else ""),
                "end_time": s.end_time.isoformat() + ("+07:00" if s.end_time.tzinfo is None else ""),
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
        now = datetime.utcnow()
        result = await self.db.execute(text("""
            UPDATE doctor_time_slots
            SET status = 'BOOKED', reserved_by_patient_id = :patient_id, reserved_until = NULL
            WHERE id = (
                SELECT id FROM doctor_time_slots
                WHERE start_time = :target_datetime AND status = 'AVAILABLE'
                ORDER BY doctor_id
                LIMIT 1
                FOR UPDATE SKIP LOCKED
            )
            RETURNING *;
        """), {"patient_id": patient_id, "target_datetime": target_datetime, "now": now})

        row = result.mappings().first()
        # KHÔNG commit ở đây — Service gộp chung 1 transaction với INSERT appointments,
        # để nếu tạo appointment lỗi thì rollback luôn, không để slot BOOKED "mồ côi".
        return DoctorTimeSlot(**row) if row else None

    async def get_available_times(self, target_date: date):
        """Từng mốc giờ trong ngày kèm số bác sĩ đang rảnh (open_count) — không phải của riêng 1 bác sĩ."""
        result = await self.db.execute(text("""
            SELECT start_time, COUNT(*) AS open_count
            FROM doctor_time_slots
            WHERE start_time >= :from_dt AND start_time < :to_dt AND status = 'AVAILABLE'
            GROUP BY start_time
            ORDER BY start_time
        """), {"from_dt": datetime.combine(target_date, time.min), "to_dt": datetime.combine(target_date + timedelta(days=1), time.min)})
        return [{"start_time": r.start_time, "open_count": r.open_count} for r in result.all()]

    async def get_available_times_range(self, from_date: date, to_date: date):
        """Giống trên nhưng gộp theo cả khoảng ngày — dùng để tô mờ/sáng lịch tháng cho bệnh nhân."""
        result = await self.db.execute(text("""
            SELECT start_time, COUNT(*) AS open_count
            FROM doctor_time_slots
            WHERE start_time >= :from_dt AND start_time < :to_dt AND status = 'AVAILABLE'
            GROUP BY start_time
            ORDER BY start_time
        """), {"from_dt": datetime.combine(from_date, time.min), "to_dt": datetime.combine(to_date + timedelta(days=1), time.min)})
        return [{"start_time": r.start_time, "open_count": r.open_count} for r in result.all()]

    async def set_blocked(self, slot_id, doctor_id, is_doctor_self, blocked: bool) -> DoctorTimeSlot | None:
        """Lễ tân đánh dấu bận cho BẤT KỲ bác sĩ nào; bác sĩ chỉ tự đánh dấu ca của chính mình."""
        new_status = "BLOCKED" if blocked else "AVAILABLE"
        old_status_filter = "BLOCKED" if not blocked else "AVAILABLE"

        conditions = [DoctorTimeSlot.id == slot_id, DoctorTimeSlot.status == old_status_filter]
        if is_doctor_self:
            conditions.append(DoctorTimeSlot.doctor_id == doctor_id)  # bác sĩ chỉ block ca của chính mình

        result = await self.db.execute(
            update(DoctorTimeSlot).where(*conditions).values(status=new_status).returning(DoctorTimeSlot)
        )
        row = result.first()
        await self.db.commit()
        return row[0] if row else None  # None: slot đang BOOKED/RESERVED, hoặc không đúng chủ (bác sĩ)

    async def release(self, slot_id):
        """Gọi khi appointment bị huỷ — trả slot về AVAILABLE để bệnh nhân khác đặt lại."""
        await self.db.execute(
            update(DoctorTimeSlot).where(DoctorTimeSlot.id == slot_id).values(
                status="AVAILABLE", reserved_until=None, reserved_by_patient_id=None
            )
        )
        await self.db.commit()