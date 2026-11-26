"""PDF source snapshots. Reading or validating a report never changes clinical data."""
import hashlib
import json
from copy import deepcopy
from sqlalchemy import select
from app.models.appointment import Appointment
from app.models.doctor import Doctor
from app.models.patient import Patient
from app.schemas.media import protect_analyzed_images
from app.services.ai_case_context import images, image_reference, load_case_records

REPORT_FIELDS = ("patient_id", "doctor_id", "appointment_id", "doctor_diagnosis", "prescription",
                 "ai_diagnosis_text", "ai_result_metadata", "dental_case_id", "source")
READABLE_PDF_STATUSES = {"ready", "legacy_ready"}


def record_content(record):
    return {key: getattr(record, key, None) for key in REPORT_FIELDS}


def invalidate_changed_report(record, previous):
    if previous != record_content(record):
        record.report_revision = (record.report_revision or 0) + 1
        record.pdf_url = None
        record.pdf_source_version = None


def _iso(value):
    return value.isoformat() if value is not None else None


def _version(record, inputs):
    digest = hashlib.sha256(json.dumps(inputs, sort_keys=True, ensure_ascii=False,
        separators=(",", ":"), default=str, allow_nan=False).encode("utf-8")).hexdigest()
    return f"{record.report_revision or 0}:{digest}"


async def _fresh(db, model, key, value):
    if value is None:
        return None
    return (await db.execute(select(model).where(key == value)
        .execution_options(populate_existing=True))).scalar_one_or_none()


async def report_ai(record, appointment, db, candidates=None):
    if appointment and appointment.patient_id != record.patient_id:
        return None, None, False
    reference = image_reference(appointment.sync_context) if appointment else None
    if appointment and appointment.sync_context and not reference:
        return None, None, False
    if reference:
        candidates = await load_case_records(db, {record.patient_id}) if candidates is None else candidates
        matches = [(source, image) for source in candidates
                   if source.patient_id == record.patient_id and source.deleted_at is None
                   for image in images(source) if image_reference(image) == reference]
        if len(matches) != 1:
            return None, None, False
        source, image = matches[0]
        # This is persisted, patient-owned source data selected by the current
        # appointment. Never copy an old doctor's conclusion or mutate its row.
        raw = {"source_record": str(source.id), "dental_case_id": source.dental_case_id,
               "image": deepcopy(image), "context": appointment.sync_context}
        image_version = hashlib.sha256(json.dumps(raw, sort_keys=True, default=str,
            ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
        url = f"/media/medical-records/{record.id}/report-ai-image?version={image_version}"
        metadata = protect_analyzed_images(record.id, {"images": [deepcopy(image)]})
        metadata["images"][0]["annotated_url"] = url
        return {"dentalCaseId": source.dental_case_id, "annotatedUrl": url,
                "clinicalCaption": image.get("caption"), "meta": metadata}, raw, True
    metadata = protect_analyzed_images(record.id, record.ai_result_metadata)
    first = (metadata.get("images") or [{}])[0] if isinstance(metadata, dict) else {}
    return ({"dentalCaseId": record.dental_case_id, "annotatedUrl": first.get("annotated_url"),
             "clinicalCaption": first.get("caption") or record.ai_diagnosis_text,
             "meta": metadata} if metadata or record.ai_diagnosis_text else None), None, True


async def build_report_source(record, db, context=None, candidates=None):
    # Only locally persisted, authorized record inputs; no remote lookups or fabricated data.
    if context is None:
        patient = await _fresh(db, Patient, Patient.patient_id, record.patient_id)
        doctor = await _fresh(db, Doctor, Doctor.doctor_id, record.doctor_id)
        appointment = await _fresh(db, Appointment, Appointment.id, record.appointment_id)
    else:
        patients, doctors, appointments = context
        patient, doctor, appointment = patients.get(record.patient_id), doctors.get(record.doctor_id), appointments.get(record.appointment_id)
    ai_record, selected_ai, ready = await report_ai(record, appointment, db, candidates)
    report_date = appointment.scheduled_at if appointment else record.created_at
    snapshot = {
        "recordId": str(record.id),
        "patientInfo": {
            "fullName": patient.full_name if patient else "",
            "dateOfBirth": _iso(patient.date_of_birth) if patient else None,
            "gender": patient.gender if patient else None,
            "phoneNumber": patient.phone_number if patient else None,
            "address": patient.address if patient else None,
            "patientId": str(record.patient_id),
        },
        "aiRecord": ai_record,
        "appointmentReason": appointment.reason if appointment else None,
        "appointmentId": str(record.appointment_id) if record.appointment_id else None,
        "scheduledAt": _iso(report_date),
        "reportDate": _iso(report_date),
        "doctorConclusion": record.doctor_diagnosis or "",
        "prescription": getattr(record, "prescription", None),
        "doctorName": doctor.full_name if doctor else None,
    }
    # Storage references are included in the hash, never exposed in the snapshot.
    binding = ({"patient_id": str(appointment.patient_id), "doctor_id": str(appointment.doctor_id),
                "schedule_revision": appointment.schedule_revision,
                "sync_context": appointment.sync_context} if appointment else None)
    inputs = {"template": "consultation-a4-v2", "recordId": str(record.id),
              "record": record_content(record), "appointment_binding": binding,
              "selected_ai": selected_ai, "ready": ready, "snapshot": snapshot}
    version = _version(record, inputs)
    legacy_version = None
    saved_version = getattr(record, "pdf_source_version", None)
    if ready and saved_version and saved_version != version:
        # Verify the exact v1 fingerprint. Its PDF predates prescription in the report.
        legacy_snapshot = {key: value for key, value in snapshot.items() if key != "prescription"}
        legacy_inputs = {
            **inputs, "template": "consultation-a4-v1",
            "record": {key: value for key, value in inputs["record"].items() if key != "prescription"},
            "snapshot": legacy_snapshot,
        }
        legacy_version = _version(record, legacy_inputs)
        if saved_version != legacy_version and patient and patient.dentai_legacy_report_name:
            # Chỉ thay cách ghi họ tên do dentAI cung cấp. Mọi đầu vào v1 vẫn được kiểm tra.
            legacy_snapshot["patientInfo"] = {**snapshot["patientInfo"], "fullName": patient.dentai_legacy_report_name}
            compatible_version = _version(record, legacy_inputs)
            if saved_version == compatible_version:
                legacy_version = compatible_version
    return {"version": version, "legacy_version": legacy_version, "snapshot": snapshot,
            "ready": ready, "error": None if ready else
            "Chưa đồng bộ được đúng ảnh AI của lịch hẹn. Vui lòng tải lại bệnh án trước khi xuất PDF."}


def pdf_source_status(record, source):
    if not record.pdf_url:
        return "missing"
    if not record.pdf_source_version:
        return "legacy_unverified"
    if source["ready"]:
        if record.pdf_source_version == source["version"]:
            return "ready"
        if record.pdf_source_version == source.get("legacy_version"):
            return "legacy_ready"
    return "needs_regeneration"


async def annotate_report(record, db, context=None, candidates=None):
    source = await build_report_source(record, db, context, candidates)
    record.report_source = source
    record.pdf_status = pdf_source_status(record, source)
    return record


async def annotate_reports(records, db, current_user):
    from app.core.medical_record_access import annotate_record_access
    async def load(model, key, values):
        ids = {value for value in values if value is not None}
        if not ids:
            return {}
        rows = (await db.execute(select(model).where(key.in_(ids))
            .execution_options(populate_existing=True))).scalars()
        return {getattr(row, key.key): row for row in rows}
    context = (
        await load(Patient, Patient.patient_id, (r.patient_id for r in records)),
        await load(Doctor, Doctor.doctor_id, (r.doctor_id for r in records)),
        await load(Appointment, Appointment.id, (r.appointment_id for r in records)),
    )
    candidates = (await load_case_records(db, (r.patient_id for r in records))
                  if any(appt.sync_context for appt in context[2].values()) else [])
    for record in records:
        await annotate_report(record, db, context, candidates)
    # Source reads add I/O: recheck temporary history access after all of them.
    for record in records:
        await annotate_record_access(record, current_user, db)
    return records
