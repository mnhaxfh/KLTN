"""
Integration API — Tele BE nhận dữ liệu từ hệ thống ngoài (dentAI).
Xác thực bằng BRIDGE_SECRET chung (không cần JWT người dùng).

Endpoint: POST /api/v1/integrations/medical-records/ai-result
"""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import get_db
from app.models.medical_record import MedicalRecord
from app.repositories.user_repository import UserRepository
from app.repositories.patient_repository import PatientRepository
from app.repositories.medical_record_repository import MedicalRecordRepository

router = APIRouter(prefix="/integrations", tags=["Integration"])

# Dùng HTTPBearer thay vì Header(...) trực tiếp — tương thích tốt hơn với FastAPI mọi version
_bearer = HTTPBearer(auto_error=False)


def _verify_bridge_secret(
    credentials: HTTPAuthorizationCredentials = Depends(_bearer),
) -> None:
    """Xác thực bằng BRIDGE_SECRET — Authorization: Bearer <BRIDGE_SECRET>"""
    if credentials is None or credentials.credentials != settings.BRIDGE_SECRET:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid integration token",
        )


# ── Pydantic schemas ──────────────────────────────────────────────────────────

class DetectionIn(BaseModel):
    tooth_fdi: str
    mgi_level: int
    match_score: float | None = None
    source: str = "ai"


class ImageResultIn(BaseModel):
    image_index: int
    status: str
    annotated_url: str | None = None
    caption: str | None = None
    detections: list[DetectionIn] = []


class DentAIResultPayload(BaseModel):
    patient_email: str
    dental_case_id: int
    patient_name: str | None = None
    images: list[ImageResultIn] = []
    summary: str | None = None
    source: str = "dentai"


class IntegrationResponse(BaseModel):
    success: bool
    medical_record_id: str | None = None
    message: str


# ── Endpoint ─────────────────────────────────────────────────────────────────

@router.post(
    "/medical-records/ai-result",
    response_model=IntegrationResponse,
)
async def receive_dentai_result(
    payload: DentAIResultPayload,
    db: AsyncSession = Depends(get_db),
    _: None = Depends(_verify_bridge_secret),
) -> IntegrationResponse:
    """
    dentAI BE gọi endpoint này sau khi inference xong toàn bộ case.
    Tìm patient theo email → tạo/update MedicalRecord với AI result.
    """
    email = payload.patient_email.strip().lower()
    user_repo = UserRepository(db)
    patient_repo = PatientRepository(db)
    record_repo = MedicalRecordRepository(db)

    # 1. Tìm patient
    user = await user_repo.get_by_email(email)
    if not user or user.role.value != "patient":
        return IntegrationResponse(
            success=False,
            message=f"Không tìm thấy patient với email {email} trong Tele",
        )

    patient = await patient_repo.get_by_id(user.id)
    if not patient:
        return IntegrationResponse(success=False, message="Patient profile không tồn tại")

    # 2. Idempotency — query trực tiếp bằng cột thật, không filter bằng Python
    result = await db.execute(
        select(MedicalRecord).where(
            MedicalRecord.source == "dentai",
            MedicalRecord.dental_case_id == payload.dental_case_id,
            MedicalRecord.deleted_at.is_(None),
        )
    )
    existing_record = result.scalar_one_or_none()

    # 3. Build metadata
    media_base = settings.DENTAI_MEDIA_URL.rstrip("/")
    images_data = []
    for img in payload.images:
        ann_url = img.annotated_url
        if ann_url:
            ann_url = ann_url.replace("/media/app/media/", "/media/").replace("/media/media/", "/media/")
            if not ann_url.startswith("http"):
                ann_url = f"{media_base}/{ann_url.lstrip('/')}"
        images_data.append({
            "image_index": img.image_index,
            "status": img.status,
            "annotated_url": ann_url,
            "caption": img.caption,
            "detections": [d.model_dump() for d in img.detections],
        })

    ai_metadata = {
        "source": "dentai",
        "dental_case_id": payload.dental_case_id,
        "pushed_at": datetime.now(timezone.utc).isoformat(),
        "images": images_data,
    }

    summary_text = payload.summary or "; ".join(
        img.caption for img in payload.images if img.caption
    ) or None

    # 4. Tạo hoặc update
    if existing_record:
        record = await record_repo.update(existing_record, {
            "ai_diagnosis_text": summary_text,
            "ai_result_metadata": ai_metadata,
        })
        return IntegrationResponse(
            success=True,
            medical_record_id=str(record.id),
            message=f"Đã cập nhật medical record {record.id}",
        )
    else:
        record = await record_repo.create(
            id=uuid.uuid4(),
            patient_id=user.id,
            doctor_id=None,
            source="dentai",
            dental_case_id=payload.dental_case_id,
            ai_diagnosis_text=summary_text,
            ai_result_metadata=ai_metadata,
        )
        return IntegrationResponse(
            success=True,
            medical_record_id=str(record.id),
            message=f"Đã tạo medical record mới {record.id}",
        )
