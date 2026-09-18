from sqlalchemy import select, func, and_, cast, Date
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from fastapi import HTTPException
from app.models.appointment import Appointment, AppointmentStatus
from app.models.user import UserRole
from datetime import datetime, timezone, date


class AppointmentRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create(self, **kwargs) -> Appointment:
        appt = Appointment(**kwargs)
        self.db.add(appt)
        await self.db.commit()
        await self.db.refresh(appt)
        return appt

    async def get_by_id(self, appointment_id) -> Appointment | None:
        result = await self.db.execute(
            select(Appointment).where(Appointment.id == appointment_id)
        )
        return result.scalar_one_or_none()

    # alias dùng trong AppointmentService
    async def get(self, appointment_id) -> Appointment | None:
        return await self.get_by_id(appointment_id)

    async def list_for_user(self, current_user, status_filter=None):
        query = select(Appointment)

        if current_user.role == UserRole.patient:
            query = query.where(Appointment.patient_id == current_user.id)
        elif current_user.role == UserRole.doctor:
            query = query.where(Appointment.doctor_id == current_user.id)
        elif current_user.role == UserRole.receptionist:
            pass  # KHÔNG lọc gì thêm — lễ tân thấy TOÀN BỘ appointment trong hệ thống
        else:
            raise HTTPException(403, "Role không hợp lệ để xem lịch hẹn")

        if status_filter:
            query = query.where(Appointment.status == status_filter)
        query = query.order_by(Appointment.scheduled_at)

        result = await self.db.execute(query)
        return result.scalars().all()

    async def update_status(self, appt: Appointment, status: str, cancel_reason: str | None = None) -> Appointment:
        appt.status = status
        if cancel_reason:
            appt.cancel_reason = cancel_reason
        await self.db.commit()
        await self.db.refresh(appt)
        return appt

    async def delete(self, appt: Appointment):
        await self.db.delete(appt)
        await self.db.commit()

    async def get_upcoming(self, patient_id, limit: int = 5) -> list[Appointment]:
        now = datetime.now(timezone.utc)
        result = await self.db.execute(
            select(Appointment)
            .options(selectinload(Appointment.doctor))
            .where(
                Appointment.patient_id == patient_id,
                Appointment.scheduled_at >= now,
                Appointment.status.in_(["pending", "confirmed"]),
            )
            .order_by(Appointment.scheduled_at)
            .limit(limit)
        )
        return result.scalars().all()

    async def get_doctor_dashboard_stats(self, doctor_id) -> dict:
        today = date.today()
        base_where = Appointment.doctor_id == doctor_id

        today_result = await self.db.execute(
            select(Appointment).where(base_where, cast(Appointment.scheduled_at, Date) == today)
        )
        today_appointments = today_result.scalars().all()

        in_progress = sum(1 for a in today_appointments if a.status.value == "confirmed")
        completed_today = sum(1 for a in today_appointments if a.status.value == "completed")

        pending_result = await self.db.execute(
            select(Appointment).where(base_where, Appointment.status == AppointmentStatus.pending)
        )
        pending_patients = len(pending_result.scalars().all())

        return {
            "today_appointments": len(today_appointments),
            "in_progress": in_progress,
            "completed_today": completed_today,
            "pending_patients": pending_patients,
        }

    async def exists_between(self, doctor_id, patient_id) -> bool:
        result = await self.db.execute(
            select(Appointment.id).where(
                Appointment.doctor_id == doctor_id, Appointment.patient_id == patient_id
            ).limit(1)
        )
        return result.scalar_one_or_none() is not None

    async def list_between(self, doctor_id, patient_id) -> list[Appointment]:
        result = await self.db.execute(
            select(Appointment)
            .where(Appointment.doctor_id == doctor_id, Appointment.patient_id == patient_id)
            .order_by(Appointment.scheduled_at.desc())
        )
        return result.scalars().all()

    async def count_completed(self, patient_id) -> int:
        result = await self.db.execute(
            select(func.count()).select_from(Appointment).where(
                Appointment.patient_id == patient_id,
                Appointment.status == AppointmentStatus.completed,
            )
        )
        return result.scalar_one()
