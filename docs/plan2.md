# Kế hoạch chi tiết: Tích hợp kết quả AI dentAI → Video Call Telemedicine

**Cập nhật lần cuối:** 2026-09-18  
**Trạng thái:** Đang thực hiện — B1 debug 404, B2–B4 chờ

---

## Sự thật từ code (đã đọc file thật)

### Model `medical_record.py`
- PK: `id = UUID(as_uuid=True)` → Python `uuid.UUID`
- `patient_id` → FK `patients.patient_id` (= `users.id`, do Patient dùng user_id làm PK)
- `doctor_id` → nullable=True ✅ (migration a1b2c3... đã chạy)
- `appointment_id` → nullable=True, ondelete="SET NULL"
- `ai_result_metadata` → JSONB, nullable=True
- **Chưa có** `dental_case_id`, `source` column — cần migration mới

### Patient model
- `patient.patient_id = users.id` (PK là FK sang users.id)
- `PatientRepository.get_by_id(user.id)` → query `WHERE patient_id == user.id` → đúng
- `MedicalRecord.patient_id` nhận `user.id` → FK hợp lệ
- **Thiếu** `get_by_user_id` — tên method hiện tại `get_by_id` nhận `patient_id` (= user.id), misleading nhưng hoạt động. Cần thêm alias rõ ràng hơn cho B4.

### `integration.py` — routing
- `router = APIRouter(prefix="/integrations")`
- `main.py`: `include_router(integration_router, prefix="/api/v1")`
- Path thật: `/api/v1/integrations/medical-records/ai-result` ✅ — không bị double prefix
- **404 không phải routing logic** — container chưa sync file là khả năng cao nhất

### `get_db` (session.py)
```python
async with AsyncSessionLocal() as session:
    yield session
```
- Không `begin()` explicit → lazy begin (SQLAlchemy 2.x)
- Repository gọi `await self.db.commit()` trực tiếp — đúng, không gọi `begin()` thêm

### `AppointmentService.create_from_time`
- Status mặc định: `"pending"` (comment trong code ghi rõ)
- Slot set `BOOKED` atomic trong `reserve_and_confirm_by_time` → 1 transaction: UPDATE slot + INSERT appointment

### Idempotency hiện tại trong `integration.py` — vấn đề
- Fetch toàn bộ records của patient → filter bằng Python → O(n) và sai về nguyên tắc
- Cần column `dental_case_id` thật để query trực tiếp

---

## Migration cần làm (1 migration duy nhất, gộp hết)

**File:** `backend/alembic/versions/<hash>_add_dental_case_id_source_to_medical_records.py`

```python
def upgrade():
    op.add_column("medical_records", sa.Column("dental_case_id", sa.Integer(), nullable=True))
    op.add_column("medical_records", sa.Column("source", sa.String(50), nullable=True))
    # UniqueConstraint composite: source + dental_case_id
    # (an toàn hơn unique riêng dental_case_id khi sau này có nguồn AI thứ 2)
    op.create_index(
        "uq_medical_records_source_dental_case_id",
        "medical_records",
        ["source", "dental_case_id"],
        unique=True,
        postgresql_where=sa.text("dental_case_id IS NOT NULL"),
    )

def downgrade():
    op.drop_index("uq_medical_records_source_dental_case_id", table_name="medical_records")
    op.drop_column("medical_records", "source")
    op.drop_column("medical_records", "dental_case_id")
```

**Model update** (`app/models/medical_record.py`):
```python
from sqlalchemy import Column, Text, DateTime, ForeignKey, Integer, String, Index
from sqlalchemy.dialects.postgresql import UUID, JSONB

# Thêm 2 cột:
dental_case_id = Column(Integer, nullable=True, index=True)
source = Column(String(50), nullable=True, index=True)

# Khai báo unique composite ở __table_args__ cho khớp với index migration tạo:
__table_args__ = (
    Index(
        "uq_medical_records_source_dental_case_id",
        "source", "dental_case_id",
        unique=True,
        postgresql_where=text("dental_case_id IS NOT NULL"),
    ),
)
```

> **Lưu ý:** `unique=True` trong `Column(...)` và `unique=True` trong `Index(...)` là 2 thứ khác nhau trong pg_catalog. Migration chỉ tạo index — dùng `Index(...)` trong `__table_args__` để autogenerate không sinh diff giả.

---

## B1 — Fix 404 và hoàn thiện endpoint

### Debug 404 (làm trước mọi thứ)

```powershell
# Bước 1: kiểm tra route có đăng ký không
docker exec backend-backend-1 python -c "from app.main import app; [print(r.path) for r in app.routes if hasattr(r,'path')]" | Select-String "integ"

# Nếu không thấy → file chưa sync → restart:
docker-compose -f backend/docker-compose.yml restart backend

# Nếu thấy route nhưng vẫn 404 → kiểm tra import error:
docker logs backend-backend-1 2>&1 | Select-String "error|import|integration" -CaseSensitive:$false
```

**Path đúng phải là:** `/api/v1/integrations/medical-records/ai-result`

### Sau khi migration chạy — cập nhật `integration.py`

**Idempotency** — thay query Python bằng query column thật:
```python
result = await db.execute(
    select(MedicalRecord).where(
        MedicalRecord.source == "dentai",
        MedicalRecord.dental_case_id == payload.dental_case_id,
        MedicalRecord.deleted_at.is_(None),
    )
)
existing_record = result.scalar_one_or_none()
```

**Khi tạo record mới** — thêm 2 field:
```python
record = await record_repo.create(
    id=uuid.uuid4(),
    patient_id=user.id,   # user.id == patient.patient_id — FK hợp lệ
    doctor_id=None,
    source="dentai",
    dental_case_id=payload.dental_case_id,
    ai_diagnosis_text=summary_text,
    ai_result_metadata=ai_metadata,
)
```

**Khi update** — giữ source/dental_case_id, không ghi đè:
```python
record = await record_repo.update(existing_record, {
    "ai_diagnosis_text": summary_text,
    "ai_result_metadata": ai_metadata,
    # KHÔNG update source/dental_case_id — idempotency key
})
```

---

## B2 — dentAI BE: push tự động khi case DONE

**File:** `dentai/dentAI/web/backend/apps/cases/tasks.py`

### Thêm vào `_update_case_status()` sau block `notify_users`:
```python
if case.status == Case.Status.DONE:
    _push_result_to_tele(case)
```

### Hàm `_push_result_to_tele(case)`:
```python
import requests, logging
from django.conf import settings

logger = logging.getLogger(__name__)

def _push_result_to_tele(case):
    try:
        images_data = []
        for img in case.images.filter(status__in=["done", "low_confidence"]):
            caption_obj = img.captions.filter(source="ai").first()
            images_data.append({
                "image_index": img.image_index,
                "status": img.status,
                "annotated_url": img.annotated_path or None,
                "caption": caption_obj.ai_text if caption_obj else None,
                "detections": [
                    {
                        "tooth_fdi": d.tooth_fdi,
                        "mgi_level": d.mgi_level,
                        "match_score": float(d.match_score) if d.match_score else None,
                        "source": d.source,
                    }
                    for d in img.detections.all()
                ],
            })

        payload = {
            "patient_email": case.patient.user.email,
            "dental_case_id": case.id,
            "patient_name": case.patient.user.get_full_name(),
            "summary": case.summary or None,
            "images": images_data,
        }

        resp = requests.post(
            f"{settings.TELE_BE_URL}/api/v1/integrations/medical-records/ai-result",
            json=payload,
            headers={"Authorization": f"Bearer {settings.BRIDGE_SECRET}"},
            timeout=10,
        )
        resp.raise_for_status()
        data = resp.json()
        if not data.get("success"):
            logger.warning("Tele trả success=false: %s", data.get("message"))
    except Exception as exc:
        # KHÔNG raise — lỗi push Tele không được làm hỏng inference
        logger.warning("Push kết quả sang Tele thất bại: %s", exc)
```

### Config dentAI (`settings.py`):
```python
TELE_BE_URL = os.environ.get("TELE_BE_URL", "http://host.docker.internal:8000")
```

### `docker-compose.yml` dentAI (x-django-env):
```yaml
TELE_BE_URL: ${TELE_BE_URL:-http://host.docker.internal:8000}
```

> Worker chạy trong Docker → Tele BE trên host phải là `host.docker.internal:8000`, không phải `localhost:8000`.

---

## B3 — Tele FE: hiển thị trong màn hình bác sĩ (video call)

**Files cần sửa:**
- `frontend/apps/doctor-admin-app/src/pages/MedicalRecordDetailPage.tsx`
- `frontend/apps/doctor-admin-app/src/pages/PatientDetailPage.tsx` (nếu có block medical records)

**Shape dữ liệu từ `ai_result_metadata`:**
```typescript
interface DentAIResultMetadata {
  source: "dentai";
  dental_case_id: number;
  pushed_at: string;  // ISO string
  images: {
    image_index: number;
    status: string;
    annotated_url: string | null;
    caption: string | null;
    detections: {
      tooth_fdi: string;
      mgi_level: number;
      match_score: number | null;
      source: string;
    }[];
  }[];
}
```

**UI cần thêm:**
- Badge "Kết quả từ dentAI 🦷" khi `ai_result_metadata?.source === "dentai"`
- Ảnh annotated có thể click phóng to (lightbox đơn giản)
- Bảng detections: Răng (FDI) | MGI Level | Độ khớp
- Caption text
- Timestamp `pushed_at` dạng "DD/MM/YYYY HH:mm"

---

## B4 — Dependency `get_current_patient` (dùng cho appointment flow + B4 lookup)

**File:** `backend/app/core/dependencies.py`

```python
async def get_current_patient(
    current_user: User = Depends(require_role(UserRole.patient)),
    db: AsyncSession = Depends(get_db),
) -> Patient:
    """
    Trả Patient object từ user đang login.
    patient.patient_id == current_user.id (Patient dùng user.id làm PK).
    """
    from app.repositories.patient_repository import PatientRepository
    patient = await PatientRepository(db).get_by_id(current_user.id)
    if patient is None:
        raise HTTPException(404, "Patient profile not found")
    return patient
```

> **Lưu ý:** `PatientRepository.get_by_id` hiện nhận `patient_id` (= `user.id`) — đúng về logic nhưng tên misleading. Khi rảnh thêm alias `get_by_user_id` trỏ cùng logic để code đọc không nhầm.

---

## Cancel appointment — gỡ appointment_id khỏi record dentAI

Thêm vào `AppointmentService.update_status()` sau khi `payload.status == "cancelled"`:

```python
# Gỡ appointment_id khỏi record dentAI nếu bác sĩ chưa khám
if payload.status == "cancelled":
    await db.execute(
        update(MedicalRecord)
        .where(
            MedicalRecord.appointment_id == appointment_id,
            MedicalRecord.doctor_id.is_(None),
            MedicalRecord.source == "dentai",   # chỉ nhả thứ mình đã claim
        )
        .values(appointment_id=None)
    )
    # commit chung với commit appointment bên dưới — 1 transaction
```

> `ondelete="SET NULL"` trên `appointment_id` là safety net khi xóa cứng appointment — không thay thế cho logic cancel ở trên.

---

## Thứ tự thực hiện

```
[1] Migration (1 file duy nhất: dental_case_id + source + composite unique index)
      ↓
[2] Update model MedicalRecord (__table_args__ + 2 cột)
      ↓
[3] Debug 404 (dump routes → restart container nếu cần)
      ↓
[4] Update integration.py (idempotency dùng column thật, thêm source/dental_case_id khi create)
      ↓
[5] Test curl B1
      ↓
[6] B2: thêm _push_result_to_tele vào dentAI tasks.py
      ↓
[7] Test E2E: dentAI DONE → Tele nhận
      ↓
[8] B3: FE hiển thị
      ↓
[9] B4: get_current_patient dependency + cancel flow
```

---

## Checklist lỗi đã biết

| # | Vấn đề | Trạng thái |
|---|---|---|
| 1 | `unique=True` trong `op.add_column()` bị Postgres bỏ qua | ✅ Đã note — dùng `create_index(unique=True)` |
| 2 | `unique=True` trong `Column(...)` sinh diff giả với autogenerate | ✅ Đã note — dùng `__table_args__` + `Index(...)` |
| 3 | Idempotency query JSONB bằng Python O(n) | ✅ Fix sau migration: query column thật |
| 4 | `source='dentai'` không phải cột — WHERE fail | ✅ Fix sau migration |
| 5 | `async with session.begin()` raise nếu lazy begin đã có SQL trước | ✅ Không gọi begin() trong repo — pattern hiện tại đúng |
| 6 | `current_user.patient_id` không tồn tại trên User | ✅ Dùng `PatientRepository.get_by_id(current_user.id)` |
| 7 | `patient_id=user.id` vs `patient_id=patient.patient_id` | ✅ Bằng nhau vì `patient.patient_id == user.id` |
| 8 | Cancel nhả appointment_id sai record | ✅ Thêm điều kiện `source='dentai'` + `doctor_id IS NULL` |
| 9 | Push thất bại im lặng | ⚠️ Chấp nhận — log warning, không raise |
| 10 | 404 container chưa sync | 🔄 Debug theo checklist |
