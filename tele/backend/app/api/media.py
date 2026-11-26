import asyncio
from uuid import UUID

from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.core.medical_record_access import can_read_record as _can_read_record
from app.core.medical_record_access import can_read_prior_appointment
from app.db.session import get_db
from app.models.user import User, UserRole
from app.models.appointment import AppointmentStatus
from app.repositories.appointment_repository import AppointmentRepository
from app.services.dentai_client import DentAIClient
from app.repositories.chat_repository import ChatRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.utils.storage_client import PdfObjectMissing, PdfStorageUnavailable, download_medical_image, download_pdf


router = APIRouter(prefix="/media", tags=["Authenticated media"])


async def _media_response(storage_reference: str) -> Response:
    try:
        body, content_type = await asyncio.to_thread(download_medical_image, storage_reference)
    except (ValueError, ClientError) as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Image not found") from exc

    return Response(
        content=body,
        media_type=content_type or "application/octet-stream",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/attachments/{attachment_id}")
async def download_attachment(
    attachment_id: UUID,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    found = await ChatRepository(db).get_attachment_with_session(attachment_id)
    if not found:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attachment not found")

    attachment, session = found
    if session.patient_id != current_user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your attachment")

    return await _media_response(attachment.file_url)


@router.get("/medical-records/{record_id}/images/{image_index}")
async def download_medical_record_image(
    record_id: UUID,
    image_index: int,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    record = await MedicalRecordRepository(db).get_by_id(record_id)
    if not record:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Medical record not found")

    if not await _can_read_record(record, current_user, db):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your medical record")

    image_refs = (record.ai_result_metadata or {}).get("analyzed_images", [])
    if image_index < 0 or image_index >= len(image_refs):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Image not found")

    response = await _media_response(image_refs[image_index])
    if not await _can_read_record(record, current_user, db):
        raise HTTPException(403, "Quyền xem bệnh án đã kết thúc.")
    return response


def _dentai_response(body: bytes, content_type: str) -> Response:
    return Response(body, media_type=content_type, headers={
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    })


@router.get("/medical-records/{record_id}/dentai-images/{image_index}")
async def download_dentai_history_image(
    record_id: UUID, image_index: int,
    current_user=Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    record = await MedicalRecordRepository(db).get_by_id(record_id)
    if not record or not await _can_read_record(record, current_user, db):
        raise HTTPException(404, "Image not found")
    images = (record.ai_result_metadata or {}).get("images", [])
    if image_index < 0 or image_index >= len(images):
        raise HTTPException(404, "Image not found")
    patient = await db.get(User, record.patient_id)
    image_ref = images[image_index].get("image_ref")
    if not patient or not patient.is_active or not patient.external_user_id or not image_ref:
        raise HTTPException(404, "Image not found")
    body, mime = await DentAIClient().download_patient_image(patient.external_user_id, image_ref)
    if not await _can_read_record(record, current_user, db):
        raise HTTPException(404, "Image not found")
    return _dentai_response(body, mime)


def check_appointment_image_access(appt, user):
    allowed = user.role in (UserRole.admin, UserRole.super_admin)
    allowed |= user.role == UserRole.patient and appt.patient_id == user.id
    allowed |= user.role == UserRole.doctor and appt.doctor_id == user.id and appt.status in (AppointmentStatus.confirmed, AppointmentStatus.completed)
    if not allowed:
        raise HTTPException(403, "Không có quyền xem ảnh của lịch hẹn này.")


async def require_appointment_image_access(appt, user, db):
    await db.refresh(appt)
    try:
        check_appointment_image_access(appt, user)
    except HTTPException:
        if not await can_read_prior_appointment(appt, user, db):
            raise


@router.get("/appointments/{appointment_id}/assets/{asset_id}")
async def download_appointment_asset(
    appointment_id: UUID, asset_id: str,
    current_user=Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    appt = await AppointmentRepository(db).get(appointment_id)
    if not appt:
        raise HTTPException(404, "Appointment not found")
    await require_appointment_image_access(appt, current_user, db)
    patient = await db.get(User, appt.patient_id)
    if not patient or not patient.is_active:
        raise HTTPException(404, "Image not found")
    client = DentAIClient()
    context = await client.get_clinical_context(str(appointment_id))
    if not context.ai_result or not any(a.asset_id == asset_id for a in context.ai_result.assets):
        raise HTTPException(404, "Image not found")
    body, mime = await client.download_asset(asset_id)
    await require_appointment_image_access(appt, current_user, db)
    return _dentai_response(body, mime)


@router.get("/medical-records/{record_id}/report-ai-image")
async def download_report_ai_image(
    record_id: UUID, version: str,
    current_user=Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    from app.services.medical_record_pdf import build_report_source
    record = await MedicalRecordRepository(db).get_by_id(record_id)
    if not record or not await _can_read_record(record, current_user, db):
        raise HTTPException(404, "Image not found")
    source = await build_report_source(record, db)
    ai = source["snapshot"]["aiRecord"]
    expected = f"/media/medical-records/{record.id}/report-ai-image?version={version}"
    if not source["ready"] or not ai or ai["annotatedUrl"] != expected:
        raise HTTPException(409, "Ảnh AI đã thay đổi hoặc chưa đồng bộ. Vui lòng tải lại bệnh án.")
    patient = await db.get(User, record.patient_id)
    image_ref = ai["meta"]["images"][0].get("image_ref")
    if not patient or not patient.is_active or not patient.external_user_id or not image_ref:
        raise HTTPException(404, "Image not found")
    body, mime = await DentAIClient().download_patient_image(patient.external_user_id, image_ref)
    await db.refresh(record)
    if record.deleted_at is not None or not await _can_read_record(record, current_user, db):
        raise HTTPException(404, "Image not found")
    fresh = await build_report_source(record, db)
    if not fresh["ready"] or fresh["version"] != source["version"]:
        raise HTTPException(409, "Nguồn phiếu đã thay đổi trong lúc tải ảnh. Vui lòng tải lại bệnh án.")
    return _dentai_response(body, mime)


@router.get("/medical-records/{record_id}/pdf")
async def download_medical_record_pdf(
    record_id: UUID,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    source_version: str | None = None,
):
    record = await MedicalRecordRepository(db).get_by_id(record_id)
    if not record or not record.pdf_url:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "PDF not found")

    if not await _can_read_record(record, current_user, db):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your medical record")

    from app.services.medical_record_pdf import READABLE_PDF_STATUSES, build_report_source, pdf_source_status
    from app.services.dentai_webhook import lock_appointment
    source = await build_report_source(record, db)
    if (pdf_source_status(record, source) not in READABLE_PDF_STATUSES
            or (source_version is not None and source_version != record.pdf_source_version)):
        raise HTTPException(409, "Phiếu cần được tạo lại từ nội dung bệnh án hiện tại.")
    reference, version = record.pdf_url, record.pdf_source_version
    try:
        body, _ = await asyncio.to_thread(download_pdf, reference)
    except PdfObjectMissing as exc:
        raise HTTPException(404, {"code": "pdf_object_missing", "message": "Tệp PDF đã mất khỏi kho lưu trữ."}) from exc
    except PdfStorageUnavailable as exc:
        raise HTTPException(503, {"code": "pdf_storage_unavailable", "message": "Kho PDF tạm thời không phản hồi."}) from exc

    if record.appointment_id:
        await lock_appointment(db, record.appointment_id)
    await db.refresh(record, with_for_update=True)
    if record.deleted_at is not None or not await _can_read_record(record, current_user, db):
        raise HTTPException(403, "Quyền xem bệnh án đã kết thúc.")
    source = await build_report_source(record, db)
    if (record.pdf_url != reference or record.pdf_source_version != version
            or pdf_source_status(record, source) not in READABLE_PDF_STATUSES):
        raise HTTPException(409, "Phiếu đã thay đổi trong lúc tải. Vui lòng tải lại bệnh án.")

    return Response(
        content=body,
        media_type="application/pdf",
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": "inline",
            "X-Content-Type-Options": "nosniff",
        },
    )
