# Kế hoạch tích hợp dentAI ↔ Telemedicine

**Cập nhật lần cuối:** 2026-09-18  
**Môi trường demo:** cùng máy local (không cần Railway)

---

## Tổng quan kiến trúc

```
dentAI (Django/Next.js)          Telemedicine (FastAPI/React Vite)
  port 3001 (FE)                   port 5173 (FE patient-app)
  port 8002 (BE)                   port 8000 (BE)
       │                                  │
       │  1. SSO Bridge (bridge token)     │
       │─────────────────────────────────►│
       │                                  │
       │  2. Push AI result (BRIDGE_SECRET)│
       │─────────────────────────────────►│
```

**Shared secret:** `BRIDGE_SECRET` — cùng giá trị ở cả 2 hệ thống  
**Cơ chế xác thực:** JWT ngắn hạn ký bằng HS256, TTL 120s

---

## PHẦN A — SSO (Đã hoàn thành ✅)

| Task | Mô tả | Trạng thái |
|---|---|---|
| A1 | Cấu hình `BRIDGE_SECRET`, `DENTAI_FE_URL`, `TELE_PATIENT_APP_URL` vào `.env` và `config/settings.py` cả 2 BE | ✅ Done |
| A2 | Tele BE: `POST /api/v1/auth/sso/verify` — verify bridge token, auto-create patient, trả Tele JWT | ✅ Done |
| A3 | dentAI BE: `POST /api/integrations/sso/generate-token` — tạo bridge token 120s từ user đang login | ✅ Done |
| A4 | dentAI FE: nút **"Đặt lịch khám Telehealth"** trên dashboard → gọi A3 → redirect sang Tele `/sso` | ✅ Done |
| A5 | Tele FE: trang `/sso` — nhận token, gọi A2, lưu JWT vào store, redirect `/book` | ✅ Done |
| A6 | E2E test: dentAI login → bấm nút → Tele tự đăng nhập → trang đặt lịch | ✅ Done |

---

## PHẦN B — Push kết quả AI dentAI → hồ sơ bệnh án Tele

### Luồng

```
dentAI worker (inference xong case)
  → _update_case_status() phát hiện case.status = DONE
  → gọi push_dentai_result_to_tele(case)
  → thu thập detections + caption + annotated_url của từng ảnh
  → POST http://localhost:8000/api/v1/integrations/medical-records/ai-result
     Header: Authorization: Bearer <BRIDGE_SECRET>
     Body: { patient_email, dental_case_id, images[], summary }
  → Tele BE tìm patient theo email
  → tạo/update MedicalRecord với ai_diagnosis_text + ai_result_metadata (JSONB)
  → bác sĩ thấy trong màn hình video call
```

### Dữ liệu push (format thực tế từ case 4)

```json
{
  "patient_email": "user@dentai.com",
  "dental_case_id": 4,
  "patient_name": "abc",
  "summary": "Hàm trên: MGI 4 tại răng 13, 23. Hàm dưới: MGI 3 tại răng 42; MGI 4 tại răng 31.",
  "images": [
    {
      "image_index": 0,
      "status": "done",
      "annotated_url": "annotated/4/0_annotated.jpg",
      "caption": "Hàm trên: MGI 4 tại răng 13, 23...",
      "detections": [
        { "tooth_fdi": "13", "mgi_level": 4, "match_score": 0.617, "source": "ai" },
        { "tooth_fdi": "23", "mgi_level": 4, "match_score": 0.371, "source": "ai" },
        { "tooth_fdi": "31", "mgi_level": 4, "match_score": 0.317, "source": "ai" },
        { "tooth_fdi": "42", "mgi_level": 3, "match_score": 0.387, "source": "ai" }
      ]
    }
  ]
}
```

---

### Tasks

#### B1 — Tele BE: endpoint nhận AI result `[ ⬜ IN PROGRESS ]`

**File:** `backend/app/api/integration.py`  
**Endpoint:** `POST /api/v1/integrations/medical-records/ai-result`  
**Auth:** `Authorization: Bearer <BRIDGE_SECRET>` (không phải JWT người dùng)

**Logic:**
1. Verify header `Authorization: Bearer <BRIDGE_SECRET>`
2. Tìm `User` theo `patient_email` — nếu không có → trả `success: false` (không lỗi)
3. Idempotency: tìm `MedicalRecord` có `ai_result_metadata.dental_case_id == payload.dental_case_id`
4. Nếu chưa có → `repo.create(patient_id, doctor_id=None, ai_diagnosis_text, ai_result_metadata)`
5. Nếu đã có → `repo.update(record, {ai_diagnosis_text, ai_result_metadata})`
6. Trả `{ success, medical_record_id, message }`

**Files đã thay đổi:**
- `backend/app/api/integration.py` ← tạo mới ✅
- `backend/app/models/medical_record.py` ← `doctor_id` nullable ✅
- `backend/app/core/config.py` ← thêm `DENTAI_MEDIA_URL` ✅
- `backend/app/main.py` ← đăng ký `integration_router` ✅
- `backend/alembic/versions/a1b2c3d4e5f6_...py` ← migration nullable ✅

**Vấn đề hiện tại:** Endpoint trả 404 dù file đã mount vào container  
**Debug cần làm:** Kiểm tra `main.py` trong container có load đúng không; restart container

---

#### B2 — dentAI BE: push tự động khi case DONE `[ ⬜ TODO ]`

**File:** `dentai/dentAI/web/backend/apps/cases/tasks.py`  
**Trigger:** `_update_case_status()` — được gọi sau mỗi image xong, tự detect khi toàn bộ case `DONE`

**Cần thêm vào `_update_case_status()` sau block `notify_users`:**

```python
# Auto-push kết quả sang Tele khi case DONE thành công
if case.status == Case.Status.DONE:
    _push_result_to_tele(case)
```

**Tạo hàm `_push_result_to_tele(case)` trong `tasks.py`:**
- Thu thập tất cả `Image` của case (chỉ status `done` hoặc `low_confidence`)
- Với mỗi image: lấy `Detection[]`, `Caption.ai_text`, `annotated_path`
- Build payload JSON theo format B1
- Gọi `requests.post(TELE_BE_URL + "/api/v1/integrations/medical-records/ai-result", ...)`
- Header: `Authorization: Bearer <BRIDGE_SECRET>`
- Timeout 10s, không raise nếu lỗi (log warning là đủ — không để lỗi push Tele làm hỏng inference)

**Config cần thêm vào `settings.py` dentAI:**
```python
TELE_BE_URL = os.environ.get("TELE_BE_URL", "http://host.docker.internal:8000")
```

**Thêm vào `docker-compose.yml` dentAI (x-django-env):**
```yaml
TELE_BE_URL: ${TELE_BE_URL:-http://host.docker.internal:8000}
```

> **Lưu ý:** dentAI worker chạy trong Docker → gọi Tele BE trên host phải dùng `host.docker.internal:8000` thay vì `localhost:8000`

---

#### B3 — Tele FE: hiển thị kết quả dentAI trong màn hình bác sĩ `[ ⬜ TODO ]`

**Nơi hiển thị:** `PatientDetailPage.tsx` (bác sĩ xem trong video call) và/hoặc `MedicalRecordDetailPage.tsx`

**Dữ liệu:** `MedicalRecord.ai_result_metadata` (JSONB) — shape:
```json
{
  "source": "dentai",
  "dental_case_id": 4,
  "pushed_at": "2026-09-18T...",
  "images": [
    {
      "image_index": 0,
      "status": "done",
      "annotated_url": "http://localhost:8002/media/annotated/4/0_annotated.jpg",
      "caption": "Hàm trên: MGI 4 tại răng 13, 23...",
      "detections": [...]
    }
  ]
}
```

**UI cần thêm:**
- Badge "Kết quả từ dentAI 🦷" nếu `ai_result_metadata.source === "dentai"`
- Ảnh annotated (click để phóng to)
- Bảng detections: Răng | MGI level | Mức độ
- Caption text
- Timestamp `pushed_at`

**File cần sửa:**
- `frontend/apps/doctor-admin-app/src/pages/MedicalRecordDetailPage.tsx`
- `frontend/apps/doctor-admin-app/src/pages/PatientDetailPage.tsx` (nếu có block medical records)

---

## Thứ tự thực hiện

```
B1 (fix 404) → test curl → B2 (dentAI push) → test e2e → B3 (Tele FE hiển thị)
```

B1 và B2 phụ thuộc nhau (B2 cần B1 xong để test), B3 độc lập có thể làm song song B2.

---

## Checklist debug B1 (404 hiện tại)

- [ ] Kiểm tra `main.py` trong container: `docker exec backend-backend-1 cat /app/app/main.py | grep integration`
- [ ] Nếu không thấy → file `main.py` trên host chưa sync vào container → `docker-compose restart backend`
- [ ] Nếu thấy → kiểm tra import lỗi: `docker logs backend-backend-1 2>&1 | grep -i "error\|import\|integration"`
- [ ] Verify route đăng ký: `docker exec backend-backend-1 python -c "from app.main import app; [print(r.path) for r in app.routes if hasattr(r,'path')]"`

---

## Ghi chú môi trường

| Service | URL local | Docker container |
|---|---|---|
| dentAI FE | http://localhost:3001 | `web-frontend-1` |
| dentAI BE | http://localhost:8002 | `web-backend-1` |
| Tele BE | http://localhost:8000 | `backend-backend-1` |
| Tele FE (patient) | http://localhost:5173 | dev server |
| Tele FE (doctor) | http://localhost:5174 | dev server |
| dentAI BE từ Docker | http://host.docker.internal:8002 | — |
| Tele BE từ Docker dentAI | http://host.docker.internal:8000 | — |
