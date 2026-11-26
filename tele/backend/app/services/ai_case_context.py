"""Patient-scoped AI case identity and booking eligibility, without rewriting history."""
from sqlalchemy import select
from app.models.appointment import Appointment, AppointmentStatus
from app.models.medical_record import MedicalRecord


def images(record):
    metadata = record.ai_result_metadata
    values = metadata.get("images", []) if isinstance(metadata, dict) else []
    return [image for image in values if isinstance(image, dict)] if isinstance(values, list) else []


def image_reference(image):
    if not isinstance(image, dict):
        return None
    pair = (image.get("case_ref"), image.get("image_ref"))
    return pair if all(isinstance(value, str) and value.strip() for value in pair) else None


def case_keys(record):
    keys = {("record", record.patient_id, record.id)}
    if record.dental_case_id is not None:
        keys.add(("case", record.patient_id, record.dental_case_id))
    keys.update(("image", record.patient_id, *ref) for image in images(record)
                if (ref := image_reference(image)))
    return keys


async def load_case_records(db, patient_ids):
    ids = set(patient_ids)
    if not ids:
        return []
    return list((await db.scalars(select(MedicalRecord).where(
        MedicalRecord.patient_id.in_(ids), MedicalRecord.deleted_at.is_(None),
    ).execution_options(populate_existing=True))).all())


def eligible_cases(records, appointments, exclude_appointment_id=None):
    by_key = {}
    for record in records:
        for key in case_keys(record):
            by_key.setdefault(key, []).append(record)
    appts = {appt.id: appt for appt in appointments if appt.id != exclude_appointment_id}
    result = {}
    for record in records:
        is_ai = record.source == "dentai" or record.dental_case_id is not None or record.ai_diagnosis_text is not None
        members, pending = {}, [record]
        while pending:
            peer = pending.pop()
            if peer.id in members:
                continue
            members[peer.id] = peer
            for key in case_keys(peer):
                pending.extend(by_key.get(key, []))
        refs = {ref for peer in members.values() for image in images(peer)
                if (ref := image_reference(image))}
        used = any((peer.doctor_diagnosis or "").strip() or peer.consultation_completed_at
                   or (peer.doctor_id is not None and peer.appointment_id is None)
                   for peer in members.values())
        # A missing linked appointment is ambiguous, never evidence of a fresh case.
        used |= any(peer.appointment_id and peer.appointment_id != exclude_appointment_id
                    and peer.appointment_id not in appts for peer in members.values())
        for appt in appts.values():
            if appt.patient_id != record.patient_id or appt.status == AppointmentStatus.cancelled:
                continue
            if (any(peer.appointment_id == appt.id for peer in members.values())
                    or image_reference(appt.sync_context) in refs):
                used = True
                break
        result[record.id] = bool(is_ai and not used)
    return result


async def annotate_booking_eligibility(records, db):
    patients = {record.patient_id for record in records}
    all_records = await load_case_records(db, patients)
    appointments = list((await db.scalars(select(Appointment).where(
        Appointment.patient_id.in_(patients),
    ).execution_options(populate_existing=True))).all()) if patients else []
    flags = eligible_cases(all_records, appointments)
    for record in records:
        record.booking_eligible = flags.get(record.id, False)
    return records


async def require_booking_eligible(record, appointment, db):
    from fastapi import HTTPException
    # create() already serializes new bookings on the patient's User row before
    # reserving a slot. The selected record is also locked; retries replay earlier.
    records = await load_case_records(db, {appointment.patient_id})
    appointments = list((await db.scalars(select(Appointment).where(
        Appointment.patient_id == appointment.patient_id,
    ).execution_options(populate_existing=True))).all())
    if not eligible_cases(records, appointments, appointment.id).get(record.id, False):
        raise HTTPException(409, {"code": "ai_case_unavailable", "message":
            "Ca AI đã được gắn với lịch khám chưa hủy hoặc đã có kết quả khám. Vui lòng chọn ca mới hoặc bỏ đính kèm."})
