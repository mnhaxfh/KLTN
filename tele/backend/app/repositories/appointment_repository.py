from sqlalchemy import select, func, and_, cast, Date, or_, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from fastapi import HTTPException
from app.core.medical_record_access import history_call_query
from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor import Doctor
from app.models.medical_record import MedicalRecord
from app.models.user import UserRole
from app.models.video_call_log import VideoCallLog
from datetime import datetime, timezone, date


class AppointmentRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def require_patient_available(self, patient_id, start, end, *, exclude_id=None):
        """Gọi khi đang giữ khóa User của bệnh nhân; khoảng giờ dùng [start, end)."""
        from app.utils.datetime import as_utc_datetime
        conditions = [
            Appointment.patient_id == patient_id,
            Appointment.status.in_([
                AppointmentStatus.pending, AppointmentStatus.confirmed, AppointmentStatus.rescheduled,
            ]),
            Appointment.scheduled_at < as_utc_datetime(end),
            Appointment.scheduled_at + Appointment.duration_minutes * text("INTERVAL '1 minute'")
                > as_utc_datetime(start),
        ]
        if exclude_id is not None:
            conditions.append(Appointment.id != exclude_id)
        # Không khóa lịch khác: luồng đổi giờ đang giữ khóa lịch hiện tại
        # trước User. Khóa User chung đã tuần tự hóa các thao tác của bệnh nhân.
        if await self.db.scalar(select(Appointment.id).where(*conditions).limit(1)):
            raise HTTPException(409, "Bạn đã có lịch hẹn giao với khung giờ này. Vui lòng chọn giờ khác.")

    async def create(self, **kwargs) -> Appointment:
        appt = Appointment(**kwargs)
        self.db.add(appt)
        await self.db.commit()
        await self.db.refresh(appt)
        return appt

    async def get_by_id(self, appointment_id, for_update=False) -> Appointment | None:
        query = select(Appointment).options(
            selectinload(Appointment.doctor), selectinload(Appointment.patient),
            selectinload(Appointment.medical_records)).where(Appointment.id == appointment_id)
        if for_update:
            query = query.with_for_update(of=Appointment).execution_options(populate_existing=True)
        result = await self.db.execute(query)
        return result.scalar_one_or_none()

    # alias dùng trong AppointmentService
    async def get(self, appointment_id, for_update=False) -> Appointment | None:
        return await self.get_by_id(appointment_id, for_update=for_update)

    async def list_for_user(self, current_user, status_filter=None, from_date=None, to_date=None):
        query = select(Appointment).options(
            selectinload(Appointment.doctor),
            selectinload(Appointment.patient),
            selectinload(Appointment.medical_records),
        )

        if current_user.role == UserRole.patient:
            query = query.where(Appointment.patient_id == current_user.id)
        elif current_user.role == UserRole.doctor:
            # Lịch chỉ được bàn giao cho bác sĩ sau khi lễ tân xác nhận.
            query = query.where(
                Appointment.doctor_id == current_user.id,
                Appointment.status.notin_([
                    AppointmentStatus.pending,
                    AppointmentStatus.rescheduled,
                ]),
            )
        elif current_user.role == UserRole.receptionist:
            pass  # KHÔNG lọc gì thêm — lễ tân thấy TOÀN BỘ appointment trong hệ thống
        else:
            raise HTTPException(403, "Role không hợp lệ để xem lịch hẹn")

        if status_filter:
            query = query.where(Appointment.status == status_filter)
        local_date = cast(func.timezone("Asia/Ho_Chi_Minh", Appointment.scheduled_at), Date)
        if from_date:
            query = query.where(local_date >= from_date)
        if to_date:
            query = query.where(local_date <= to_date)
        if current_user.role == UserRole.patient:
            # Lịch vừa đặt luôn đứng đầu, kể cả khi chọn ngày khám gần hơn lịch cũ.
            # ID giữ thứ tự ổn định khi nhiều lịch có cùng thời điểm tạo.
            query = query.order_by(Appointment.created_at.desc(), Appointment.id.desc())
        else:
            order = Appointment.scheduled_at.desc() if current_user.role == UserRole.receptionist else Appointment.scheduled_at
            query = query.order_by(order, Appointment.id)

        result = await self.db.execute(query)
        return result.scalars().all()

    async def update_status(self, appt: Appointment, status: str, cancel_reason: str | None = None) -> Appointment:
        appt.status = status
        if cancel_reason:
            appt.cancel_reason = cancel_reason
        await self.db.commit()
        await self.db.refresh(appt)
        return appt

    async def list_completed_history(self, doctor_id, appointment_id, call_id=None):
        patient_id = await self.db.scalar(select(Appointment.patient_id).where(
            Appointment.id == appointment_id,
            Appointment.doctor_id == doctor_id,
            Appointment.status.in_((AppointmentStatus.confirmed, AppointmentStatus.completed)),
        ))
        if patient_id is None:
            raise HTTPException(403, "Không có quyền xem lịch sử của lịch hẹn này.")

        call_query = history_call_query(doctor_id, patient_id, appointment_id)
        call = await self.db.scalar(call_query) if call_id is not None else None
        if call_id is not None and (call is None or call.id != call_id):
            raise HTTPException(403, "Quyền xem lịch sử trong cuộc gọi đã kết thúc.")

        rows = await self._completed_appointments(patient_id, doctor_id, exclude_id=appointment_id, call=call)
        if call is not None and await self.db.scalar(call_query.with_only_columns(VideoCallLog.id)) != call_id:
            raise HTTPException(403, "Quyền xem lịch sử trong cuộc gọi đã kết thúc.")
        return rows

    async def list_doctor_completed_appointments(self, doctor_id, patient_id):
        return await self._completed_appointments(patient_id, doctor_id)

    async def _completed_appointments(self, patient_id, doctor_id, *, exclude_id=None, call=None):
        record = select(MedicalRecord.id).where(
            MedicalRecord.appointment_id == Appointment.id,
            MedicalRecord.patient_id == Appointment.patient_id,
            MedicalRecord.doctor_id == Appointment.doctor_id,
            MedicalRecord.deleted_at.is_(None),
        )
        if call is not None:
            # Keep the same historical record cutoff as the detail and media APIs.
            record = record.where(or_(
                Appointment.doctor_id == doctor_id,
                MedicalRecord.created_at <= call.started_at,
            ))
        record_id = record.order_by(MedicalRecord.created_at.desc(), MedicalRecord.id.desc()
            ).limit(1).correlate(Appointment).scalar_subquery()
        query = select(
            Appointment.id.label("appointment_id"), Appointment.scheduled_at,
            Appointment.doctor_id, Doctor.full_name.label("doctor_name"),
            Appointment.reason, record_id.label("record_id"),
        ).outerjoin(Doctor, Doctor.doctor_id == Appointment.doctor_id).where(
            Appointment.patient_id == patient_id,
            Appointment.status == AppointmentStatus.completed,
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        if call is None:
            query = query.where(Appointment.doctor_id == doctor_id)
        return (await self.db.execute(
            query.order_by(Appointment.created_at.desc(), Appointment.id.desc())
        )).mappings().all()

    async def delete(self, appt: Appointment):
        await self.db.delete(appt)
        await self.db.commit()

    async def get_upcoming(self, patient_id, limit: int = 5) -> list[Appointment]:
        now = datetime.now(timezone.utc)
        result = await self.db.execute(
            select(Appointment)
            .options(
                selectinload(Appointment.doctor),
                selectinload(Appointment.patient),
                selectinload(Appointment.medical_records),
            )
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
        visible_statuses = [
            AppointmentStatus.confirmed,
            AppointmentStatus.completed,
            AppointmentStatus.cancelled,
            AppointmentStatus.no_show,
        ]
        base_where = and_(
            Appointment.doctor_id == doctor_id,
            Appointment.status.in_(visible_statuses),
        )

        today_result = await self.db.execute(
            select(Appointment).where(base_where, cast(Appointment.scheduled_at, Date) == today)
        )
        today_appointments = today_result.scalars().all()

        in_progress = sum(1 for a in today_appointments if a.status.value == "confirmed")
        completed_today = sum(1 for a in today_appointments if a.status.value == "completed")

        upcoming_result = await self.db.execute(
            select(Appointment).where(
                Appointment.doctor_id == doctor_id,
                Appointment.status == AppointmentStatus.confirmed,
                Appointment.scheduled_at >= datetime.now(timezone.utc),
            )
        )
        upcoming_appointments = len(upcoming_result.scalars().all())

        return {
            "today_appointments": len(today_appointments),
            "in_progress": in_progress,
            "completed_today": completed_today,
            # Giữ tên field cũ để tương thích client; giá trị là lịch đã xác nhận sắp tới.
            "pending_patients": upcoming_appointments,
        }

    async def has_clinical_relationship(self, doctor_id, patient_id) -> bool:
        return bool(await self.db.scalar(select(Appointment.id).where(
            Appointment.doctor_id == doctor_id,
            Appointment.patient_id == patient_id,
            Appointment.status.in_([AppointmentStatus.confirmed, AppointmentStatus.completed]),
        ).limit(1)))

    async def exists_between(self, doctor_id, patient_id) -> bool:
        result = await self.db.execute(
            select(Appointment.id).where(
                Appointment.doctor_id == doctor_id,
                Appointment.patient_id == patient_id,
                Appointment.status.notin_([
                    AppointmentStatus.pending,
                    AppointmentStatus.rescheduled,
                ]),
            ).limit(1)
        )
        return result.scalar_one_or_none() is not None

    async def list_between(self, doctor_id, patient_id) -> list[Appointment]:
        result = await self.db.execute(
            select(Appointment)
            .where(
                Appointment.doctor_id == doctor_id,
                Appointment.patient_id == patient_id,
                Appointment.status.notin_([
                    AppointmentStatus.pending,
                    AppointmentStatus.rescheduled,
                ]),
            )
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
