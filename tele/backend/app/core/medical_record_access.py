"""Clinical record read policy, shared by lists, detail and protected media."""

from app.models.appointment import Appointment, AppointmentStatus
from app.models.medical_record import MedicalRecord
from app.models.user import User, UserRole
from app.models.video_call_log import VideoCallLog
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import aliased


def history_call_query(doctor_id, patient_id, appointment_id=None):
    """Quyền đọc tạm chỉ theo phiên hiện tại đã quan sát bệnh nhân tham gia.

    Không dựa vào kết nối trình duyệt; hoàn tất kết luận vẫn được đọc khi media
    còn hoạt động. Phiên cũ, bàn giao, khóa hoặc đổi phiên bảo mật đều mất quyền.
    """
    doctor, patient = aliased(User), aliased(User)
    query = (
        select(VideoCallLog)
        .join(Appointment, VideoCallLog.appointment_id == Appointment.id)
        .join(doctor, doctor.id == Appointment.doctor_id)
        .join(patient, patient.id == Appointment.patient_id)
        .where(
            Appointment.doctor_id == doctor_id,
            Appointment.patient_id == patient_id,
            Appointment.status.in_(
                [AppointmentStatus.confirmed, AppointmentStatus.completed]
            ),
            VideoCallLog.doctor_user_id == Appointment.doctor_id,
            VideoCallLog.patient_user_id == Appointment.patient_id,
            VideoCallLog.schedule_revision == Appointment.schedule_revision,
            VideoCallLog.doctor_security_version == doctor.security_version,
            VideoCallLog.patient_security_version == patient.security_version,
            doctor.is_active.is_(True),
            doctor.role == UserRole.doctor,
            patient.is_active.is_(True),
            patient.role == UserRole.patient,
            VideoCallLog.started_at.is_not(None),
            VideoCallLog.patient_joined_at.is_not(None),
            VideoCallLog.ended_at.is_(None),
            VideoCallLog.revoked_at.is_(None),
        )
    )
    if appointment_id is not None:
        query = query.where(Appointment.id == appointment_id)
    return query.order_by(VideoCallLog.started_at.desc()).limit(1)


def history_record_call_id(doctor_id, appointment_id=None):
    return (
        history_call_query(doctor_id, MedicalRecord.patient_id, appointment_id)
        .with_only_columns(VideoCallLog.id)
        .where(
            MedicalRecord.created_at <= VideoCallLog.started_at,
            MedicalRecord.appointment_id.is_distinct_from(Appointment.id),
        )
        .correlate(MedicalRecord)
        .scalar_subquery()
    )


def doctor_record_condition(doctor_id):
    assigned_appointment = (
        select(Appointment.id)
        .where(
            Appointment.id == MedicalRecord.appointment_id,
            Appointment.patient_id == MedicalRecord.patient_id,
            Appointment.doctor_id == doctor_id,
            Appointment.status.in_(
                [AppointmentStatus.confirmed, AppointmentStatus.completed]
            ),
        )
        .exists()
    )
    return or_(
        and_(MedicalRecord.appointment_id.is_not(None), assigned_appointment),
        and_(
            MedicalRecord.appointment_id.is_(None), MedicalRecord.doctor_id == doctor_id
        ),
    )


async def can_read_record(record, user, db):
    if (
        user.role in (UserRole.admin, UserRole.super_admin)
        or record.patient_id == user.id
    ):
        return True
    if user.role != UserRole.doctor:
        return False
    # Query the current assignment: an old record.doctor_id must not authorize
    # a doctor after the underlying appointment has been reassigned/cancelled.
    return bool(
        await db.scalar(
            select(MedicalRecord.id)
            .where(
                MedicalRecord.id == record.id,
                MedicalRecord.deleted_at.is_(None),
                or_(
                    doctor_record_condition(user.id),
                    history_record_call_id(user.id).is_not(None),
                ),
            )
            .limit(1)
        )
    )


async def annotate_record_access(record, user, db):
    record.access_scope, record.access_call_id = "standard", None
    if user.role == UserRole.doctor:
        standard, call_id = (
            await db.execute(
                select(
                    doctor_record_condition(user.id),
                    history_record_call_id(user.id),
                ).where(MedicalRecord.id == record.id)
            )
        ).one()
        if not standard and call_id:
            record.access_scope, record.access_call_id = "call_history", call_id
        elif not standard:
            from fastapi import HTTPException

            raise HTTPException(403, "Quyền xem bệnh án trong cuộc gọi đã kết thúc.")
    return record


async def can_edit_record(record, user, db):
    if user.role != UserRole.doctor or record.doctor_id != user.id:
        return False
    return bool(
        await db.scalar(
            select(MedicalRecord.id)
            .where(
                MedicalRecord.id == record.id,
                MedicalRecord.deleted_at.is_(None),
                doctor_record_condition(user.id),
            )
            .limit(1)
        )
    )


async def can_read_prior_appointment(appt, user, db):
    if user.role != UserRole.doctor:
        return False
    return bool(
        await db.scalar(
            history_call_query(user.id, appt.patient_id)
            .with_only_columns(VideoCallLog.id)
            .where(
                Appointment.id != appt.id,
                VideoCallLog.started_at >= appt.scheduled_at,
            )
        )
    )
