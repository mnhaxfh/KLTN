import asyncio
import logging
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, Request
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel
from typing import Optional, Any

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.core.medical_record_access import can_edit_record
from app.models.user import UserRole
from app.schemas.media import protect_analyzed_images
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.medical_record_service import MedicalRecordService
from app.schemas.medical_record import MedicalRecordSummaryOut, MedicalRecordDetailOut, MedicalRecordUpdate
from app.utils.storage_client import PdfStorageUnavailable, upload_pdf, delete_pdf

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/medical-records", tags=["Medical Record"])

def get_medical_record_service(db: AsyncSession = Depends(get_db)) -> MedicalRecordService:
    return MedicalRecordService(MedicalRecordRepository(db))

@router.get("", response_model=list[MedicalRecordSummaryOut])
async def list_medical_records(current_user = Depends(get_current_user),
                                service: MedicalRecordService = Depends(get_medical_record_service)):
    return await service.list_for_user(current_user)

@router.get("/by-patient/{patient_id}", response_model=list[MedicalRecordDetailOut])
async def list_by_patient(patient_id: UUID,
                           request: Request,
                           call_appointment_id: UUID | None = None,
                           current_user = Depends(get_current_user),
                           service: MedicalRecordService = Depends(get_medical_record_service)):
    """Clinical records readable by the assigned doctor (used during calls)."""
    from app.services.system_audit import remember_result
    records = await service.list_by_patient_for_doctor(patient_id, current_user, call_appointment_id)
    remember_result(request, target_id=patient_id, record_count=len(records))
    return records

@router.post("/{record_id}/upload-pdf", response_model=MedicalRecordDetailOut)
async def upload_pdf_for_record(
    record_id: UUID,
    file: UploadFile = File(...),
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    source_version: str | None = Form(default=None),
):
    """Bác sĩ upload PDF (kết quả khám/toa thuốc) lên MinIO và gắn vào medical record."""
    if current_user.role != UserRole.doctor:
        raise HTTPException(403, "Chỉ bác sĩ mới được upload PDF")

    repo = MedicalRecordRepository(db)
    record = await repo.get_by_id(record_id)
    if not record:
        raise HTTPException(404, "Medical record not found")

    if not await can_edit_record(record, current_user, db):
        raise HTTPException(403, "Bạn không phải bác sĩ phụ trách hồ sơ này")

    if file.content_type != "application/pdf":
        raise HTTPException(400, "File phải là PDF (application/pdf)")

    file_bytes = await file.read()
    if len(file_bytes) > 10 * 1024 * 1024:
        raise HTTPException(400, "File PDF không được vượt quá 10MB")

    from app.services.medical_record_pdf import build_report_source
    source = await build_report_source(record, db)
    if (not source.get("ready", True) or not isinstance(source_version, str) or source_version != source["version"]
            or not source["snapshot"]["doctorConclusion"].strip()):
        raise HTTPException(409, "Vui lòng lưu kết luận, tải lại bệnh án và tạo PDF từ nội dung hiện tại.")
    try:
        pdf_url = await upload_pdf(file_bytes)
    except PdfStorageUnavailable as exc:
        raise HTTPException(503, "Kho PDF tạm thời không phản hồi. Vui lòng thử lại.") from exc
    try:
        saved, attached = await MedicalRecordService(repo).attach_pdf(record_id, current_user, pdf_url, source_version)
    except HTTPException:
        # Authorization can change while the file is being uploaded. Release
        # database locks and remove only this request's new object on rejection.
        await db.rollback()
        await _discard_pdf_upload(pdf_url, record_id)
        raise
    if not attached:
        await db.commit()
        await _discard_pdf_upload(pdf_url, record_id)
    return saved


async def _discard_pdf_upload(pdf_url, record_id):
    try:
        await delete_pdf(pdf_url)
    except Exception:
        logger.exception("Could not remove unused PDF upload for record %s", record_id)


@router.get("/{record_id}", response_model=MedicalRecordDetailOut)
async def get_medical_record(record_id, current_user = Depends(get_current_user),
                              service: MedicalRecordService = Depends(get_medical_record_service),
                              verify_pdf: bool = False):
    return await service.get_detail(record_id, current_user, verify_pdf=verify_pdf)

@router.put("/{record_id}", response_model=MedicalRecordDetailOut)
async def update_medical_record(record_id, payload: MedicalRecordUpdate,
                                 current_user = Depends(get_current_user),
                                 service: MedicalRecordService = Depends(get_medical_record_service)):
    return await service.update(record_id, current_user, payload.model_dump(exclude_unset=True))


# ─── AI Preview endpoint (dùng khi redirect từ dentAI sang trang đặt lịch) ───

class AiAssetPreview(BaseModel):
    asset_id: str
    kind: str
    download_url: Optional[str] = None

class AiPreviewResponse(BaseModel):
    record_id: str
    dental_case_id: Optional[int] = None
    summary: Optional[str] = None
    confidence_percent: Optional[int] = None
    disclaimer: Optional[str] = None
    assets: list[AiAssetPreview] = []
    metadata: Optional[Any] = None


@router.get("/dental-case/{dental_case_id}/ai-preview", response_model=AiPreviewResponse)
async def get_ai_preview_by_dental_case(
    dental_case_id: int,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Lấy preview kết quả AI dentAI theo dental_case_id.
    Dùng khi bệnh nhân redirect từ dentAI sang trang đặt lịch để hiển thị
    ảnh annotated và chi tiết chẩn đoán trong phần đính kèm.
    """
    if current_user.role != UserRole.patient:
        raise HTTPException(403, "Chỉ bệnh nhân mới xem được preview này")

    repo = MedicalRecordRepository(db)
    record = await repo.get_by_dental_case_id(dental_case_id, current_user.id)
    if not record:
        raise HTTPException(404, "Không tìm thấy kết quả AI cho ca khám này")

    # Thử lấy clinical context (ảnh annotated) từ dentAI nếu có appointment
    assets: list[AiAssetPreview] = []
    disclaimer: Optional[str] = None
    confidence_percent: Optional[int] = None

    if record.appointment_id:
        try:
            from app.services.dentai_client import DentAIClient
            client = DentAIClient()
            ctx = await client.get_clinical_context(str(record.appointment_id))
            if ctx.ai_result:
                disclaimer = ctx.disclaimer
                confidence_percent = ctx.ai_result.confidence_percent
                for asset in ctx.ai_result.assets:
                    download_url = f"/media/appointments/{record.appointment_id}/assets/{asset.asset_id}"
                    assets.append(AiAssetPreview(
                        asset_id=asset.asset_id,
                        kind=asset.kind,
                        download_url=download_url,
                    ))
        except Exception:
            pass  # Không có kết nối dentAI thì vẫn trả metadata từ DB

    if not assets:
        for index, image in enumerate((record.ai_result_metadata or {}).get("images", [])):
            assets.append(AiAssetPreview(
                asset_id=image.get("image_ref") or f"image-{index}", kind="annotated_image",
                download_url=f"/media/medical-records/{record.id}/dentai-images/{index}",
            ))

    # Tính confidence từ metadata nếu chưa có từ dentAI
    if confidence_percent is None and record.ai_result_metadata:
        meta = record.ai_result_metadata
        images = meta.get("images", [])
        max_mgi = 0
        for img in images:
            for det in img.get("detections", []):
                mgi = det.get("mgi_level", 0) or 0
                if mgi > max_mgi:
                    max_mgi = mgi
        if max_mgi >= 3:
            confidence_percent = 85
        elif max_mgi == 2:
            confidence_percent = 60
        else:
            confidence_percent = 30

    return AiPreviewResponse(
        record_id=str(record.id),
        dental_case_id=record.dental_case_id,
        summary=record.ai_diagnosis_text,
        confidence_percent=confidence_percent,
        disclaimer=disclaimer or "Kết quả AI chỉ hỗ trợ bác sĩ đánh giá, không phải chẩn đoán cuối cùng.",
        assets=assets,
        metadata=protect_analyzed_images(record.id, record.ai_result_metadata),
    )
