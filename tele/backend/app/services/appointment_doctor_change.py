"""Đổi bác sĩ cho lịch chưa khám; giữ nguyên lịch và ngữ cảnh AI."""
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import func, or_, select

from app.models.appointment import Appointment, AppointmentStatus
from app.models.doctor import Doctor
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot, SlotStatus
from app.models.medical_record import MedicalRecord
from app.models.transcript_segment import TranscriptSegment
from app.models.user import UserRole
from app.models.video_call_log import VideoCallLog
from app.schemas.appointment import AppointmentDoctorOptions
from app.utils.datetime import as_slot_datetime, as_utc_datetime, as_vietnam_datetime


DOCTOR_CHANGE_MIN_LEAD_MINUTES = 30
STATE_REASON = "Chỉ được đổi bác sĩ cho lịch hẹn đã xác nhận và chưa bắt đầu tư vấn."
TIME_REASON = "Chỉ được đổi bác sĩ trước giờ khám ít nhất 30 phút."
CALL_REASON = "Lịch hẹn đã có phiên gọi hoặc bản ghi tư vấn, không thể đổi bác sĩ."
CLINICAL_REASON = "Lịch hẹn đã có kết quả hoặc hồ sơ khám của bác sĩ, không thể đổi bác sĩ."
SLOT_REASON = "Khung giờ hiện tại không còn thuộc lịch hẹn này. Vui lòng tải lại lịch."


def clinical_evidence_condition():
    # Bao gồm hồ sơ đã xóa mềm: xóa hồ sơ không biến cuộc khám thành chưa khám.
    return or_(
        MedicalRecord.doctor_id.is_not(None),
        func.length(func.trim(MedicalRecord.doctor_diagnosis)) > 0,
        func.length(func.trim(MedicalRecord.prescription)) > 0,
        func.length(func.trim(MedicalRecord.pdf_url)) > 0,
        MedicalRecord.consultation_completed_at.is_not(None),
        MedicalRecord.consultation_updated_at.is_not(None),
    )


async def doctor_change_blockers(db, appointment_ids):
    """Không lọc revision: bất kỳ bằng chứng khám trước đây đều chặn chuyển."""
    if not appointment_ids:
        return {}
    called = set((await db.scalars(select(VideoCallLog.appointment_id).where(
        VideoCallLog.appointment_id.in_(appointment_ids),
    ))).all())
    called.update((await db.scalars(select(TranscriptSegment.appointment_id).where(
        TranscriptSegment.appointment_id.in_(appointment_ids),
    ))).all())
    examined = set((await db.scalars(select(MedicalRecord.appointment_id).where(
        MedicalRecord.appointment_id.in_(appointment_ids), clinical_evidence_condition(),
    ))).all())
    return {**{uid: CLINICAL_REASON for uid in examined}, **{uid: CALL_REASON for uid in called}}


def doctor_change_policy(appointment, *, now, blocker=None, is_receptionist=True):
    deadline = as_utc_datetime(appointment.scheduled_at) - timedelta(minutes=DOCTOR_CHANGE_MIN_LEAD_MINUTES)
    state = getattr(appointment.status, "value", appointment.status)
    reason = ("Chỉ lễ tân được đổi bác sĩ cho lịch hẹn." if not is_receptionist else
              STATE_REASON if state != "confirmed" else blocker if blocker else
              TIME_REASON if as_utc_datetime(now) > deadline else None)
    return dict(can_change_doctor=reason is None,
                doctor_change_deadline=as_vietnam_datetime(deadline),
                doctor_change_block_reason=reason)


class AppointmentDoctorChangeService:
    def __init__(self, appointment_repo, slot_repo, db, clock):
        self.appointment_repo, self.slot_repo, self.db = appointment_repo, slot_repo, db
        self.clock = clock

    @staticmethod
    def require_receptionist(actor):
        if actor.role != UserRole.receptionist:
            raise HTTPException(403, "Chỉ lễ tân được đổi bác sĩ cho lịch hẹn.")

    async def get_options(self, appointment_id, current_user):
        self.require_receptionist(current_user)
        appointment = await self.appointment_repo.get(appointment_id)
        if appointment is None:
            raise HTTPException(404, "Không tìm thấy lịch hẹn.")
        blockers = await doctor_change_blockers(self.db, [appointment.id])
        blocker = blockers.get(appointment.id)
        start = as_slot_datetime(appointment.scheduled_at)
        end = start + timedelta(minutes=appointment.duration_minutes)
        now = self.clock()
        policy = doctor_change_policy(appointment, now=now, blocker=blocker)
        doctors = []
        if policy["can_change_doctor"]:
            blocker = await self.old_slot_problem(appointment)
            policy = doctor_change_policy(appointment, now=now, blocker=blocker)
        if policy["can_change_doctor"] and end.date() == start.date() and end > start:
            doctors = (await self.db.execute(
                self.slot_repo._available_slots()
                .with_only_columns(Doctor.doctor_id, Doctor.full_name, Doctor.specialty)
                .where(DoctorTimeSlot.doctor_id != appointment.doctor_id,
                       DoctorTimeSlot.start_time == start, DoctorTimeSlot.end_time == end,
                       DoctorSchedule.start_time <= start.time(), DoctorSchedule.end_time >= end.time())
                .order_by(Doctor.full_name, Doctor.doctor_id)
            )).mappings().all()
        # Truy vấn có thể đã tốn thời gian; mốc trả về phải là giờ máy chủ sau truy vấn.
        now = self.clock()
        policy = doctor_change_policy(appointment, now=now, blocker=blocker)
        return AppointmentDoctorOptions(
            appointment_id=appointment.id, current_doctor_id=appointment.doctor_id,
            current_doctor_name=appointment.doctor_name,
            schedule_revision=appointment.schedule_revision or 0,
            scheduled_at=appointment.scheduled_at, duration_minutes=appointment.duration_minutes,
            server_time=now, change_deadline=policy["doctor_change_deadline"],
            can_change=policy["can_change_doctor"], block_reason=policy["doctor_change_block_reason"],
            doctors=doctors if policy["can_change_doctor"] else [],
        )

    async def old_slot_problem(self, appointment):
        if appointment.slot_id is None:
            return SLOT_REASON
        slot = await self.db.scalar(select(DoctorTimeSlot).where(DoctorTimeSlot.id == appointment.slot_id))
        if slot is None:
            return SLOT_REASON
        start = as_slot_datetime(appointment.scheduled_at)
        end = start + timedelta(minutes=appointment.duration_minutes)
        schedule = await self.db.get(DoctorSchedule, slot.schedule_id)
        other = await self.db.scalar(select(Appointment.id).where(
            Appointment.slot_id == slot.id, Appointment.id != appointment.id,
            Appointment.status.in_([AppointmentStatus.pending, AppointmentStatus.confirmed,
                                    AppointmentStatus.rescheduled]),
        ).limit(1))
        if (slot.status != SlotStatus.booked or slot.doctor_id != appointment.doctor_id
                or slot.reserved_by_patient_id != appointment.patient_id
                or slot.start_time != start or slot.end_time != end
                or schedule is None or schedule.doctor_id != appointment.doctor_id
                or schedule.work_date != start.date() or other is not None):
            return SLOT_REASON
        return None

    async def ensure_changeable(self, appointment):
        blockers = await doctor_change_blockers(self.db, [appointment.id])
        now = self.clock()
        policy = doctor_change_policy(appointment, now=now, blocker=blockers.get(appointment.id))
        if not policy["can_change_doctor"]:
            raise HTTPException(409, policy["doctor_change_block_reason"])
        return now

    async def change(self, appointment_id, payload, current_user):
        self.require_receptionist(current_user)
        raise HTTPException(409, "Cần gửi phương án điều chỉnh và ghi nhận quyết định bệnh nhân trước khi đổi bác sĩ.")
