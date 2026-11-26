# Backend Developer Guide
## Hệ thống Telehealth & Digital Twin Diagnosis (FastAPI + PostgreSQL + AI)

> API lịch trống cho luồng chọn bác sĩ mới: xem [hợp đồng API đặt lịch](booking-availability.md).
> Tài liệu này phân biệt nhóm API mới với luồng đặt/đổi lịch hiện đang sử dụng.
> Tạo lịch chọn bác sĩ, tự xác nhận và chống gửi lại: xem [hợp đồng tạo lịch](booking-create.md).

> Tài liệu này được xây dựng song song với tiến độ Sprint, dùng để:
> 1. Làm kim chỉ nam khi code (mỗi Sprint = 1 chương).
> 2. Tái sử dụng trực tiếp cho chương "Phân tích & Thiết kế hệ thống" và "Cài đặt hệ thống" trong khóa luận.
>
> **Trạng thái: TOÀN BỘ 11 SPRINT (0–10) + Module Digital Twin đã hoàn thành thiết kế.** Sprint 0 → 1 (schema v2) → 2 → 3 → Digital Twin (mới) → 4 → 5 (schema v2) → 6 → 7 → 8 → 9 → 10. Chỉ còn vài mục nợ kỹ thuật có chủ đích, xem cuối tài liệu.
>
> **Lịch sử thay đổi lớn:** kể từ bản này, CSDL được tách `users` (chỉ auth) ra khỏi `patients`/`doctors`/`admins` (hồ sơ riêng), và bổ sung tính năng **Doctor Digital Twin** (bác sĩ ảo AI đại diện cho từng bác sĩ thật). Các Sprint 1, 2, 3, 5 đã được viết lại toàn bộ để khớp thiết kế mới; Sprint 0 giữ nguyên vì không liên quan tới schema.

---

## Mục lục

1. [Tổng quan kiến trúc](#1-tổng-quan-kiến-trúc)
2. [Sprint 0 — Khởi tạo dự án](#2-sprint-0--khởi-tạo-dự-án)
3. [Sprint 1 — Authentication](#3-sprint-1--authentication)
4. [Sprint 2 — Patient](#4-sprint-2--patient)
5. [Sprint 3 — AI Chat](#5-sprint-3--ai-chat)
6. [Module bổ sung — Doctor Digital Twin](#6-module-bổ-sung--doctor-digital-twin)
7. [Sprint 4 — Upload ảnh + Vision](#7-sprint-4--upload-ảnh--vision)
8. [Sprint 5 — Appointment](#8-sprint-5--appointment)
9. [Sprint 6 — Doctor](#9-sprint-6--doctor)
10. [Sprint 7 — Medical Record](#10-sprint-7--medical-record)
11. [Sprint 8 — Video Call](#11-sprint-8--video-call)
12. [Sprint 9 — Notification](#12-sprint-9--notification)
13. [Sprint 10 — Dashboard](#13-sprint-10--dashboard)
14. [Phụ lục A — Kiến trúc hệ thống & ERD mức logic](#14-phụ-lục-a--kiến-trúc-hệ-thống--erd-mức-logic)

---

## 1. Tổng quan kiến trúc

### 1.1. Nguyên tắc phân lớp (Layered Architecture)

Toàn bộ hệ thống tuân theo mô hình 4 lớp, tách biệt rõ trách nhiệm:

```
Client (Patient App / Doctor App / Back-office CMS)
        │  HTTP Request
        ▼
┌───────────────────┐
│   api/ (Router)    │  ← Nhận request, validate bằng schemas, gọi Service
└───────────────────┘
        │
        ▼
┌───────────────────┐
│  services/         │  ← Business logic: quy tắc nghiệp vụ, orchestration
└───────────────────┘
        │
        ▼
┌───────────────────┐
│ repositories/       │  ← Truy vấn CSDL (CRUD thuần), không chứa logic nghiệp vụ
└───────────────────┘
        │
        ▼
┌───────────────────┐
│  models/ → PostgreSQL │  ← SQLAlchemy ORM models, ánh xạ bảng dữ liệu
└───────────────────┘
```

**Quy tắc bắt buộc:**
- `api/` **không bao giờ** truy vấn DB trực tiếp — luôn đi qua `services/`.
- `services/` **không bao giờ** viết câu query SQLAlchemy trực tiếp — luôn gọi `repositories/`.
- `repositories/` chỉ chứa các hàm CRUD (get, create, update, delete, filter) — không chứa if/else nghiệp vụ.
- `schemas/` (Pydantic) dùng để validate input/output ở lớp `api/`, **không dùng chung** với `models/` (SQLAlchemy).

### 1.2. Kiến trúc dữ liệu người dùng (quan trọng — thay đổi so với bản trước)

Từ bản này, **`users` chỉ chứa thông tin xác thực** (email, password, role). Hồ sơ chi tiết theo từng vai trò nằm ở bảng riêng, dùng chung khóa chính với `users` (**shared primary key**: `patients.patient_id = users.id`):

```
users (auth: email, hashed_password, role, is_active)
   │
   ├── patients   (patient_id = users.id)  — hồ sơ bệnh nhân
   ├── doctors    (doctor_id  = users.id)  — hồ sơ bác sĩ thật
   └── admins     (admin_id   = users.id)  — hồ sơ quản trị viên
```

**Lý do tách:** mỗi role có tập thuộc tính hoàn toàn khác nhau (bệnh nhân cần `medical_history`, bác sĩ cần `consultation_fee`/`approval_status`) — gộp chung vào `users` sẽ khiến bảng có rất nhiều cột NULL tùy role. Tách bảng giúp schema sạch, đúng chuẩn hoá, và mỗi service (`PatientService`, `DoctorService`) chỉ đụng đúng bảng của mình.

### 1.3. Doctor Digital Twin — khái niệm mới

Mỗi bác sĩ thật (`doctors`) có thể có **một bản sao số (Digital Twin)** — một "bác sĩ AI" được cấu hình riêng để trò chuyện sơ bộ với bệnh nhân trước khi bác sĩ thật vào cuộc:

```
doctors (1) ──── (0..1) doctor_digital_twins
                              │
                              ├─ system_prompt, base_model, lora_adapter_path  → tầng "não" (LLM/Vision riêng cho từng bác sĩ)
                              ├─ rag_collection_name                          → tầng tri thức riêng (pgvector)
                              ├─ communication_style (JSONB)                  → tầng phong cách giao tiếp
                              └─ voice_clone_id, avatar_config (JSONB)        → tầng đa phương thức (giọng nói + avatar 3D qua LiveKit)
```

Bệnh nhân chat với Digital Twin của một bác sĩ cụ thể (không phải chatbot chung chung) → nếu cần khám thật, đặt lịch với đúng bác sĩ đó → `medical_records` lưu lại cả `twin_id` (AI tham gia) và `doctor_id` (bác sĩ chẩn đoán chính thức).

### 1.4. Vai trò từng thư mục

| Thư mục | Vai trò | Ví dụ |
|---|---|---|
| `api/` | Định nghĩa route, đọc request, gọi service, trả response | `auth.py`, `twin.py` |
| `core/` | Cấu hình toàn cục, bảo mật, dependency injection | `config.py`, `security.py` |
| `db/` | Kết nối, khởi tạo session CSDL | `database.py`, `session.py` |
| `middleware/` | Xử lý cắt ngang mọi request (log, auth, rate limit) | `logging.py` |
| `models/` | ORM model = bảng CSDL | `user.py`, `patient.py`, `doctor_digital_twin.py` |
| `repositories/` | Lớp truy vấn CSDL thuần | `user_repository.py`, `twin_repository.py` |
| `schemas/` | Pydantic DTO cho request/response | `auth.py`, `twin.py` |
| `services/` | Business logic | `auth_service.py`, `twin_service.py` |
| `websocket/` | Kết nối real-time | `notification_socket.py` |
| `utils/` | Hàm dùng chung, hằng số, exception custom | `exceptions.py` |

### 1.5. Công nghệ chốt

| Thành phần | Công nghệ đề xuất |
|---|---|
| Web framework | FastAPI |
| ORM | SQLAlchemy 2.0 (Async) |
| Migration | Alembic |
| CSDL | PostgreSQL (+ extension `pgvector` cho RAG của Digital Twin) |
| Validation | Pydantic v2 |
| Auth | JWT (python-jose) + BCrypt (passlib) + OAuth2PasswordBearer |
| Cấu hình | pydantic-settings đọc từ `.env` |
| Object Storage | MinIO (ảnh y tế, avatar) |
| LLM / Vision | Llama server (chat + vision + LoRA adapter theo từng Digital Twin) |
| Video / Avatar streaming | LiveKit |
| Voice clone / Lipsync | Dịch vụ TTS + Lipsync riêng (mục 1.6 kiến trúc hệ thống) |
| Container | Docker Compose |
| Docs | Swagger UI (tự động bởi FastAPI) |

Xem sơ đồ triển khai đầy đủ (Client → Nginx → Backend → PostgreSQL/MinIO, và các dịch vụ ngoài LiveKit/Llama/Lipsync&TTS/Firebase) ở **Phụ lục A**.

---
## 2. Sprint 0 — Khởi tạo dự án

### 2.1. Mục tiêu
Dựng khung dự án FastAPI chạy được, kết nối PostgreSQL, có migration, logging, Docker hóa, và Swagger sẵn sàng cho các Sprint sau.

### 2.2. Cấu hình `.env`

```env
# App
APP_NAME=Telehealth AI Backend
APP_ENV=development
DEBUG=True
API_V1_PREFIX=/api/v1

# Database
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres
POSTGRES_DB=telehealth_ai_db
POSTGRES_HOST=db
POSTGRES_PORT=5432
DATABASE_URL=postgresql+asyncpg://postgres:postgres@db:5432/telehealth_ai_db

# JWT (dùng ở Sprint 1)
SECRET_KEY=change-me-in-production
ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=60
```

⚠️ **Lưu ý bảo mật:** không commit `.env` thật lên Git — chỉ commit `.env.example`.

### 2.3. `core/config.py` — đọc cấu hình bằng Pydantic Settings

```python
# app/core/config.py
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    APP_NAME: str = "Telehealth AI Backend"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str

    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60

    class Config:
        env_file = ".env"

settings = Settings()
```

### 2.4. Kết nối PostgreSQL — `db/database.py` & `db/session.py`

```python
# app/db/database.py
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import declarative_base, sessionmaker

from app.core.config import settings

engine = create_async_engine(settings.DATABASE_URL, echo=settings.DEBUG)
AsyncSessionLocal = sessionmaker(
    bind=engine, class_=AsyncSession, expire_on_commit=False
)

Base = declarative_base()
```

```python
# app/db/session.py
from typing import AsyncGenerator
from app.db.database import AsyncSessionLocal

async def get_db() -> AsyncGenerator:
    async with AsyncSessionLocal() as session:
        yield session
```

`get_db` sẽ được dùng làm dependency (`Depends(get_db)`) trong toàn bộ `api/` từ Sprint 1 trở đi.

### 2.5. Alembic Migration

```bash
pip install alembic
alembic init alembic
```

Sửa `alembic/env.py` để trỏ vào `Base.metadata` và đọc `DATABASE_URL` từ `settings`:

```python
# alembic/env.py (phần cần sửa)
from app.core.config import settings
from app.db.database import Base
import app.models  # import để Alembic thấy hết models khi autogenerate

config.set_main_option("sqlalchemy.url", settings.DATABASE_URL)
target_metadata = Base.metadata
```

Quy trình dùng hằng ngày:
```bash
alembic revision --autogenerate -m "create users table"
alembic upgrade head
```

### 2.6. Logging — `middleware/logging.py`

```python
# app/middleware/logging.py
import time, logging
from starlette.middleware.base import BaseHTTPMiddleware

logger = logging.getLogger("app")
logging.basicConfig(level=logging.INFO)

class LoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        start = time.time()
        response = await call_next(request)
        duration = (time.time() - start) * 1000
        logger.info(
            f"{request.method} {request.url.path} "
            f"status={response.status_code} time={duration:.1f}ms"
        )
        return response
```

### 2.7. Docker Compose

```yaml
# docker-compose.yml
version: "3.9"
services:
  backend:
    build: .
    ports:
      - "8000:8000"
    env_file: .env
    depends_on:
      - db
    volumes:
      - ./app:/app/app

  db:
    image: postgres:16
    restart: always
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data

volumes:
  pgdata:
```

### 2.8. Swagger

FastAPI tự sinh Swagger tại `/docs` và OpenAPI JSON tại `/openapi.json` — không cần cấu hình thêm ở Sprint 0. Ở Sprint 1, khi thêm JWT, cần cấu hình `OAuth2PasswordBearer` để nút **Authorize** hoạt động (chi tiết ở mục 3.6).

### 2.9. `main.py`

```python
# app/main.py
from fastapi import FastAPI
from app.middleware.logging import LoggingMiddleware
from app.core.config import settings

app = FastAPI(title=settings.APP_NAME)
app.add_middleware(LoggingMiddleware)

@app.get("/")
async def root():
    return {"message": "Backend Running"}
```

### 2.10. Checklist hoàn thành Sprint 0

- [ ] `docker compose up` chạy được, container `backend` và `db` healthy.
- [ ] `GET /` trả về `{"message": "Backend Running"}`.
- [ ] `alembic upgrade head` chạy không lỗi (kể cả khi chưa có bảng nào).
- [ ] Truy cập `/docs` thấy Swagger UI.
- [ ] Log request hiện ra console theo định dạng ở mục 2.6.

---

## 3. Sprint 1 — Authentication

### 3.1. Mục tiêu
Đăng ký/đăng nhập, phân quyền theo role, và **tự động tạo đúng dòng hồ sơ tương ứng** (`patients`/`doctors`) ngay khi đăng ký — vì `patient_id`/`doctor_id` dùng chung khóa chính với `users.id` nên 2 thao tác (tạo `users` + tạo `patients`/`doctors`) phải nằm trong **cùng một transaction**.

> ⚠️ Role `admin`/`super_admin` **không** được tạo qua `/auth/register` công khai — chỉ tạo bằng script seed hoặc do `super_admin` khác cấp qua CMS (Sprint sau). Endpoint `/auth/register` chỉ nhận `role ∈ {patient, doctor}`.

### 3.2. Thiết kế CSDL

#### Bảng `users` (chỉ auth)

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK, default `uuid4()` | |
| `email` | String(255) | UNIQUE, NOT NULL, indexed | |
| `hashed_password` | String(255) | NOT NULL | bcrypt hash |
| `role` | Enum(`patient`,`doctor`,`admin`,`super_admin`) | NOT NULL | |
| `is_active` | Boolean | default `True` | |
| `created_at` / `updated_at` | DateTime | default `now()` | |

#### Bảng `patients` (shared PK với `users`)

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `patient_id` | UUID | **PK, đồng thời FK → `users.id`** | không tự sinh — lấy đúng `user.id` |
| `full_name` | String(255) | NOT NULL | |
| `phone_number` | String(20) | NULL | |
| `date_of_birth` | Date | NULL | |
| `gender` | String(10) | NULL | |
| `address` | String(500) | NULL | |
| `blood_type` | String(5) | NULL | |
| `medical_history` | Text | NULL | tiền sử bệnh nền |
| `created_at` / `updated_at` | DateTime | default `now()` | |

#### Bảng `doctors` (shared PK với `users`)

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `doctor_id` | UUID | **PK, đồng thời FK → `users.id`** | |
| `full_name` | String(255) | NOT NULL | |
| `phone_number` | String(20) | NULL | |
| `specialty` | String(100) | default `'General Medicine'` | bác sĩ tự chọn chuyên khoa khi hoàn thiện hồ sơ |
| `bio` | Text | NULL | |
| `experience_years` | Integer | NULL | |
| `consultation_fee` | Numeric(12,2) | default `0.00` | |
| `rating` | Numeric(3,2) | default `5.00` | |
| `approval_status` | Enum(`pending`,`approved`,`rejected`) | default `pending` | admin duyệt trước khi bác sĩ nhận lịch |
| `created_at` / `updated_at` | DateTime | default `now()` | |

> Bảng `admins` có cấu trúc tương tự (xem SQL DDL đầy đủ trong `database-schema-v2.sql`) — không lặp lại chi tiết ở đây vì không có API public tạo admin trong Sprint 1.

Migration:
```bash
alembic revision --autogenerate -m "split users into users/patients/doctors/admins"
alembic upgrade head
```

```python
# app/models/user.py
import uuid, enum
from sqlalchemy import Column, String, Boolean, DateTime, Enum
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class UserRole(str, enum.Enum):
    patient = "patient"
    doctor = "doctor"
    admin = "admin"
    super_admin = "super_admin"

class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(Enum(UserRole), nullable=False)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
```

```python
# app/models/patient.py
from sqlalchemy import Column, String, Text, Date, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class Patient(Base):
    __tablename__ = "patients"

    patient_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    full_name = Column(String(255), nullable=False)
    phone_number = Column(String(20), nullable=True)
    date_of_birth = Column(Date, nullable=True)
    gender = Column(String(10), nullable=True)
    address = Column(String(500), nullable=True)
    blood_type = Column(String(5), nullable=True)
    medical_history = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
```

```python
# app/models/doctor.py
from sqlalchemy import Column, String, Text, Integer, Numeric, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
import enum
from app.db.database import Base

class ApprovalStatus(str, enum.Enum):
    pending = "pending"
    approved = "approved"
    rejected = "rejected"

class Doctor(Base):
    __tablename__ = "doctors"

    doctor_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    full_name = Column(String(255), nullable=False)
    phone_number = Column(String(20), nullable=True)
    specialty = Column(String(100), default="General Medicine")
    bio = Column(Text, nullable=True)
    experience_years = Column(Integer, nullable=True)
    consultation_fee = Column(Numeric(12, 2), default=0.00)
    rating = Column(Numeric(3, 2), default=5.00)
    approval_status = Column(Enum(ApprovalStatus), default=ApprovalStatus.pending)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
```

### 3.3. Thiết kế API chi tiết

#### `POST /auth/register`

**Request:**
```json
{
  "email": "patient@example.com",
  "password": "SecurePass123",
  "role": "patient",
  "full_name": "Nguyen Van A"
}
```

**Response `201 Created`:**
```json
{
  "id": "b3f1c2...-uuid",
  "email": "patient@example.com",
  "role": "patient",
  "full_name": "Nguyen Van A"
}
```

**Mã lỗi:**
| Code | Trường hợp |
|---|---|
| `400` | Email đã tồn tại |
| `422` | `role` không phải `patient`/`doctor`, hoặc thiếu `full_name`, hoặc password quá ngắn |

> Nếu `role = doctor`, bác sĩ mới đăng ký có `approval_status = pending` — chưa nhận được lịch hẹn cho tới khi admin duyệt (API duyệt thuộc Sprint 6/CMS, ngoài phạm vi tài liệu này).

#### `POST /auth/login`

Giữ nguyên như bản trước: `application/x-www-form-urlencoded` (chuẩn OAuth2), trả `{"access_token", "token_type"}`. JWT payload nay có thêm `role` để middleware Sprint sau dùng trực tiếp mà không cần query lại DB.

#### `GET /auth/me`

**Response `200 OK`** — trả **hồ sơ đã join theo role** (không chỉ thông tin `users`):
```json
{
  "id": "b3f1c2...-uuid",
  "email": "patient@example.com",
  "role": "patient",
  "full_name": "Nguyen Van A",
  "phone_number": null,
  "date_of_birth": null
}
```
Nếu `role = doctor`, các field trả về sẽ là field của `doctors` (`specialty`, `approval_status`...) thay vì `patients`.

### 3.4. Sequence Diagram — Đăng ký (transaction 2 bảng)

```
Client → api/auth.py → auth_service.register(email, password, role, full_name)
                          │
                          ├─ user_repository.get_by_email() ── kiểm tra trùng
                          │
                          ├─ BẮT ĐẦU TRANSACTION
                          │     ├─ user_repository.create(role=...)         → INSERT users
                          │     └─ (nếu role=patient) patient_repository.create(patient_id=user.id, full_name=...)
                          │        (nếu role=doctor)  doctor_repository.create(doctor_id=user.id, full_name=...)
                          ├─ COMMIT (rollback cả 2 nếu 1 trong 2 lỗi)
                          ▼
Client ◄── 201 {user + profile} ◄──┘
```

### 3.5. Kiến trúc Service → Repository → Database

```
api/auth.py
    ↓ gọi
services/auth_service.py     (kiểm tra trùng email, hash password, tạo JWT,
                               ĐIỀU PHỐI tạo users + patients/doctors trong 1 transaction)
    ↓ gọi
repositories/user_repository.py, patient_repository.py, doctor_repository.py
    ↓ dùng
models/user.py, patient.py, doctor.py  →  PostgreSQL
```

### 3.6. Code ví dụ

**`schemas/auth.py`**
```python
from pydantic import BaseModel, EmailStr
from uuid import UUID
from typing import Literal

class UserRegister(BaseModel):
    email: EmailStr
    password: str
    role: Literal["patient", "doctor"]
    full_name: str

class UserOut(BaseModel):
    id: UUID
    email: EmailStr
    role: str
    full_name: str | None = None

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
```

**`core/security.py`** — không đổi so với bản trước (hash/verify password, tạo/giải mã JWT). JWT payload thêm `role`:
```python
def create_access_token(user_id: str, role: str) -> str:
    to_encode = {"sub": user_id, "role": role}
    expire = datetime.utcnow() + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
```

**`repositories/user_repository.py`** (rút gọn, thêm `create` nhận `role`)
```python
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.user import User

class UserRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_by_email(self, email: str) -> User | None:
        result = await self.db.execute(select(User).where(User.email == email))
        return result.scalar_one_or_none()

    async def get_by_id(self, user_id) -> User | None:
        result = await self.db.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    def new(self, **kwargs) -> User:
        """Tạo instance nhưng CHƯA commit — để service gộp chung transaction."""
        user = User(**kwargs)
        self.db.add(user)
        return user
```

**`repositories/patient_repository.py`** (dùng lại ở cả Sprint 1 và Sprint 2)
```python
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.patient import Patient

class PatientRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    def new(self, **kwargs) -> Patient:
        patient = Patient(**kwargs)
        self.db.add(patient)
        return patient

    async def get_by_id(self, patient_id) -> Patient | None:
        result = await self.db.execute(select(Patient).where(Patient.patient_id == patient_id))
        return result.scalar_one_or_none()

    async def update(self, patient: Patient, data: dict) -> Patient:
        for key, value in data.items():
            if value is not None:
                setattr(patient, key, value)
        await self.db.commit()
        await self.db.refresh(patient)
        return patient
```

`repositories/doctor_repository.py` tương tự (`new`, `get_by_id`, `update`) — không lặp lại code.

**`services/auth_service.py`** — nơi điều phối transaction 2 bảng
```python
from fastapi import HTTPException, status
from app.core.security import hash_password, verify_password, create_access_token
from app.repositories.user_repository import UserRepository
from app.repositories.patient_repository import PatientRepository
from app.repositories.doctor_repository import DoctorRepository
from app.models.user import UserRole

class AuthService:
    def __init__(self, db, user_repo: UserRepository, patient_repo: PatientRepository, doctor_repo: DoctorRepository):
        self.db = db
        self.user_repo = user_repo
        self.patient_repo = patient_repo
        self.doctor_repo = doctor_repo

    async def register(self, email: str, password: str, role: str, full_name: str):
        if await self.user_repo.get_by_email(email):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Email already registered")

        user = self.user_repo.new(
            email=email,
            hashed_password=hash_password(password),
            role=UserRole(role),
        )
        await self.db.flush()  # để có user.id mà chưa commit hẳn

        if role == "patient":
            profile = self.patient_repo.new(patient_id=user.id, full_name=full_name)
        else:
            profile = self.doctor_repo.new(doctor_id=user.id, full_name=full_name)

        await self.db.commit()   # commit CẢ HAI cùng lúc — atomic
        await self.db.refresh(user)
        await self.db.refresh(profile)
        return user, profile

    async def login(self, email: str, password: str) -> str:
        user = await self.user_repo.get_by_email(email)
        if not user or not verify_password(password, user.hashed_password):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid credentials")
        if not user.is_active:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Account disabled")
        return create_access_token(str(user.id), user.role.value)
```

**`core/dependencies.py`** — `get_current_user` giải mã JWT lấy `user_id` + `role`; `require_role` giữ nguyên như bản trước.

**`api/auth.py`**
```python
from fastapi import APIRouter, Depends
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.auth import UserRegister, UserOut, Token
from app.repositories.user_repository import UserRepository
from app.repositories.patient_repository import PatientRepository
from app.repositories.doctor_repository import DoctorRepository
from app.services.auth_service import AuthService

router = APIRouter(prefix="/auth", tags=["Authentication"])

def get_auth_service(db: AsyncSession = Depends(get_db)) -> AuthService:
    return AuthService(db, UserRepository(db), PatientRepository(db), DoctorRepository(db))

@router.post("/register", response_model=UserOut, status_code=201)
async def register(payload: UserRegister, service: AuthService = Depends(get_auth_service)):
    user, profile = await service.register(payload.email, payload.password, payload.role, payload.full_name)
    return UserOut(id=user.id, email=user.email, role=user.role.value, full_name=profile.full_name)

@router.post("/login", response_model=Token)
async def login(form: OAuth2PasswordRequestForm = Depends(), service: AuthService = Depends(get_auth_service)):
    token = await service.login(form.username, form.password)
    return Token(access_token=token)
```

`GET /auth/me` cần join theo role — chi tiết implement nằm ở Sprint 2 (`GET /patients/me` dùng chung logic) để tránh trùng lặp code trong tài liệu.

### 3.7. Kiểm thử bằng Swagger

1. `POST /auth/register` với `role: "patient"` → `201`, kiểm tra trong DB có **cả** dòng `users` và `patients` (không chỉ 1 trong 2).
2. `POST /auth/register` với `role: "doctor"` → kiểm tra dòng `doctors` có `approval_status = "pending"`.
3. Thử `role: "admin"` → kỳ vọng `422` (không được đăng ký công khai).
4. Đăng nhập, Authorize, gọi `GET /auth/me` → kỳ vọng đúng field theo role.
5. **Test transaction:** tạm thời cho `patient_repo.new()` raise lỗi giả (vd sai kiểu dữ liệu) → xác nhận dòng `users` vừa tạo cũng bị rollback, không có "user mồ côi" không có profile.

### 3.8. Checklist hoàn thành Sprint 1

- [ ] Migration tạo đủ 4 bảng `users`, `patients`, `doctors`, `admins`.
- [ ] Đăng ký tạo đồng thời `users` + `patients`/`doctors` trong 1 transaction (test rollback ở mục 3.7 bước 5).
- [ ] `role: admin`/`super_admin` bị chặn ở `/auth/register` (`422`).
- [ ] JWT payload có `role`.
- [ ] `GET /auth/me` trả đúng field theo role đang đăng nhập.

---
## 4. Sprint 2 — Patient

### 4.1. Mục tiêu
Bệnh nhân xem/sửa hồ sơ, xem dashboard. Khác bản trước: hồ sơ nay nằm ở bảng **`patients` riêng** (Sprint 1), không còn là cột mở rộng trong `users`.

### 4.2. Thiết kế CSDL

Không tạo bảng mới — dùng lại `patients` đã tạo ở Sprint 1 (mục 3.2). Không cần migration cho Sprint này.

### 4.3. Thiết kế API chi tiết

Tất cả API yêu cầu `Authorization: Bearer <token>`, role `patient`.

#### `GET /patients/me`

**Response `200 OK`:**
```json
{
  "patient_id": "b3f1c2...-uuid",
  "email": "patient@example.com",
  "full_name": "Nguyen Van A",
  "phone_number": "0901234567",
  "date_of_birth": "1995-06-20",
  "gender": "male",
  "address": "123 Nguyen Trai, Hanoi",
  "blood_type": "O+",
  "medical_history": null
}
```
> `email` được join thêm từ `users` (qua `patient_id = users.id`) để hiển thị, không lưu trùng trong `patients`.

**Mã lỗi:** `401` · `403` (không phải role `patient`).

#### `PUT /patients/me`

**Request** (chỉ gửi field muốn đổi):
```json
{
  "phone_number": "0901234567",
  "date_of_birth": "1995-06-20",
  "gender": "male",
  "address": "123 Nguyen Trai, Hanoi",
  "blood_type": "O+",
  "medical_history": "Dị ứng penicillin"
}
```
**Response `200 OK`:** giống `GET /patients/me` sau cập nhật.
**Mã lỗi:** `401` · `403` · `422`.

#### `GET /patients/dashboard`

Không đổi so với bản trước về shape response (`total_visits`, `upcoming_appointments`, `last_visit`) — chỉ đổi nguồn dữ liệu bên trong sang `appointment_repository`/`medical_record_repository` filter theo `patient_id` (nay là `patients.patient_id`, không phải `users.id` trực tiếp — tuy giá trị UUID giống hệt `users.id` vì dùng shared PK, nên không cần đổi kiểu dữ liệu, chỉ đổi ORM model đích).

### 4.4. Sequence Diagram

```
Xem hồ sơ:
Client → api/patient.py → patient_service.get_profile(current_user)
                              ↓
                        patient_repository.get_by_id(current_user.id)
                              ↓ JOIN users.email
Client ◄── 200 {profile} ◄────┘

Cập nhật hồ sơ:
Client → api/patient.py → patient_service.update_profile()
                              ↓
                        patient_repository.update(patient, data)   → UPDATE patients
Client ◄── 200 {profile} ◄────┘
```

### 4.5. Kiến trúc Service → Repository → Database

```
api/patient.py
    ↓ gọi
services/patient_service.py
    ↓ gọi
repositories/patient_repository.py (đã viết ở Sprint 1, tái sử dụng)
    ↓ dùng
models/patient.py, models/user.py (join lấy email)
```

### 4.6. Code ví dụ

**`schemas/patient.py`**
```python
from pydantic import BaseModel
from datetime import date, datetime
from uuid import UUID

class PatientProfileOut(BaseModel):
    patient_id: UUID
    email: str
    full_name: str
    phone_number: str | None
    date_of_birth: date | None
    gender: str | None
    address: str | None
    blood_type: str | None
    medical_history: str | None

    class Config:
        from_attributes = True

class PatientProfileUpdate(BaseModel):
    full_name: str | None = None
    phone_number: str | None = None
    date_of_birth: date | None = None
    gender: str | None = None
    address: str | None = None
    blood_type: str | None = None
    medical_history: str | None = None

class UpcomingAppointmentOut(BaseModel):
    id: UUID
    doctor_name: str
    scheduled_at: datetime
    status: str

class LastVisitOut(BaseModel):
    appointment_id: UUID
    date: date
    diagnosis_summary: str | None

class PatientDashboardOut(BaseModel):
    total_visits: int
    upcoming_appointments: list[UpcomingAppointmentOut]
    last_visit: LastVisitOut | None
```

**`services/patient_service.py`**
```python
from app.repositories.patient_repository import PatientRepository
from app.repositories.user_repository import UserRepository
from app.schemas.patient import PatientProfileOut, PatientDashboardOut

class PatientService:
    def __init__(self, patient_repo: PatientRepository, user_repo: UserRepository):
        self.patient_repo = patient_repo
        self.user_repo = user_repo
        # TODO Sprint 5/7: inject AppointmentRepository, MedicalRecordRepository thật cho dashboard

    async def get_profile(self, current_user) -> PatientProfileOut:
        patient = await self.patient_repo.get_by_id(current_user.id)
        return PatientProfileOut(patient_id=patient.patient_id, email=current_user.email, **{
            k: getattr(patient, k) for k in
            ["full_name", "phone_number", "date_of_birth", "gender", "address", "blood_type", "medical_history"]
        })

    async def update_profile(self, current_user, data: dict):
        patient = await self.patient_repo.get_by_id(current_user.id)
        updated = await self.patient_repo.update(patient, data)
        return await self.get_profile(current_user)

    async def get_dashboard(self, current_user) -> PatientDashboardOut:
        # Stub cho tới khi Sprint 5 (appointments) và Sprint 7 (medical_records) hoàn thành đầy đủ CRUD.
        return PatientDashboardOut(total_visits=0, upcoming_appointments=[], last_visit=None)
```

**`api/patient.py`**
```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.models.user import UserRole
from app.repositories.patient_repository import PatientRepository
from app.repositories.user_repository import UserRepository
from app.services.patient_service import PatientService
from app.schemas.patient import PatientProfileOut, PatientProfileUpdate, PatientDashboardOut

router = APIRouter(prefix="/patients", tags=["Patient"])

def get_patient_service(db: AsyncSession = Depends(get_db)) -> PatientService:
    return PatientService(PatientRepository(db), UserRepository(db))

@router.get("/me", response_model=PatientProfileOut)
async def get_me(current_user = Depends(require_role(UserRole.patient)),
                  service: PatientService = Depends(get_patient_service)):
    return await service.get_profile(current_user)

@router.put("/me", response_model=PatientProfileOut)
async def update_me(payload: PatientProfileUpdate,
                     current_user = Depends(require_role(UserRole.patient)),
                     service: PatientService = Depends(get_patient_service)):
    return await service.update_profile(current_user, payload.model_dump(exclude_unset=True))

@router.get("/dashboard", response_model=PatientDashboardOut)
async def dashboard(current_user = Depends(require_role(UserRole.patient)),
                     service: PatientService = Depends(get_patient_service)):
    return await service.get_dashboard(current_user)
```

### 4.7. Kiểm thử bằng Swagger

1. Đăng nhập role `patient` → `GET /patients/me` → kỳ vọng thấy `full_name` đã có (nhập lúc đăng ký), các field khác `null`.
2. `PUT /patients/me` cập nhật `phone_number`, `date_of_birth`, `blood_type`, `medical_history` → `200`.
3. `GET /patients/dashboard` → `200`, rỗng (stub).
4. Tài khoản role `doctor` gọi 3 API trên → `403`.

### 4.8. Checklist hoàn thành Sprint 2

- [ ] `GET/PUT /patients/me` hoạt động đúng trên bảng `patients` (không phải `users`).
- [ ] `email` hiển thị đúng (join từ `users`) dù không lưu trong `patients`.
- [ ] Role khác `patient` bị chặn `403`.
- [ ] `get_dashboard()` vẫn còn là stub — nợ kỹ thuật theo dõi ở "Ghi chú cuối tài liệu".

---
## 5. Sprint 3 — AI Chat

### 5.1. Mục tiêu
Bệnh nhân chọn **Digital Twin của một bác sĩ cụ thể** để trò chuyện (không phải chatbot chung chung), hệ thống lưu lịch sử theo session, trả lời dạng stream, và ghi lại **model LLM nào đã dùng** trong phiên đó (phục vụ audit/nghiên cứu sau này).

> ⚠️ **Phụ thuộc:** Sprint này cần ít nhất 1 bác sĩ đã tạo Digital Twin (xem **Module bổ sung — Doctor Digital Twin**, mục 6) trước khi test được luồng chat thật. Nếu bạn code song song, có thể tạm seed 1 dòng `doctor_digital_twins` bằng SQL trực tiếp để test Sprint 3 trước.

### 5.2. Thiết kế CSDL

#### Bảng `chat_sessions` (cập nhật — thêm `twin_id`, `llm_model_used`)

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK | |
| `patient_id` | UUID | FK → `patients.patient_id`, NOT NULL, indexed | |
| `twin_id` | UUID | FK → `doctor_digital_twins.id`, **NULL**, `ON DELETE SET NULL` | twin nào đang trò chuyện |
| `title` | String(255) | NULL | |
| `llm_model_used` | String(100) | NULL | copy từ `twin.base_model` lúc tạo session, để đổi model sau này không ảnh hưởng lịch sử cũ |
| `status` | Enum(`active`,`ended`) | default `active` | (đổi tên giá trị `closed` → `ended` cho khớp schema mới) |
| `started_at` | DateTime | default `now()` | |
| `ended_at` | DateTime | NULL | |
| `updated_at` | DateTime | default `now()`, onupdate `now()` | |

#### Bảng `chat_messages` (cập nhật — thêm `read_at`)

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK | |
| `session_id` | UUID | FK → `chat_sessions.id`, NOT NULL | |
| `role` | Enum(`user`,`assistant`,`system`) | NOT NULL | thêm `system` cho message định hướng nội bộ nếu cần |
| `content` | Text | NOT NULL | |
| `read_at` | DateTime | NULL | phục vụ đánh dấu "đã đọc" ở mobile app |
| `created_at` | DateTime | default `now()` | |

#### Bảng `message_attachments` (mới — cho phép gửi ảnh/file trong chat)

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK | |
| `message_id` | UUID | FK → `chat_messages.id`, NOT NULL | |
| `file_url` | String(500) | NOT NULL | link MinIO |
| `file_type` | String(50) | NOT NULL | vd `image/jpeg` |
| `file_size` | Integer | NULL | bytes |
| `created_at` | DateTime | default `now()` | |

> Đây là **kênh gửi ảnh khác** với `POST /ai/upload-image` (Sprint 4): `message_attachments` gắn liền một tin nhắn chat cụ thể (bệnh nhân gửi ảnh giữa chừng hội thoại), còn Sprint 4 là luồng upload ảnh y tế độc lập để phân tích sâu. Cả hai đều lưu file trên MinIO.

```python
# app/models/chat_session.py
import uuid, enum
from sqlalchemy import Column, String, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.database import Base

class ChatSessionStatus(str, enum.Enum):
    active = "active"
    ended = "ended"

class ChatSession(Base):
    __tablename__ = "chat_sessions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.patient_id"), nullable=False, index=True)
    twin_id = Column(UUID(as_uuid=True), ForeignKey("doctor_digital_twins.id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(String(255), nullable=True)
    llm_model_used = Column(String(100), nullable=True)
    status = Column(Enum(ChatSessionStatus), default=ChatSessionStatus.active)
    started_at = Column(DateTime(timezone=True), server_default=func.now())
    ended_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    messages = relationship("ChatMessage", back_populates="session", order_by="ChatMessage.created_at")
```

```python
# app/models/chat_message.py
import uuid, enum
from sqlalchemy import Column, Text, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.database import Base

class MessageRole(str, enum.Enum):
    user = "user"
    assistant = "assistant"
    system = "system"

class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(UUID(as_uuid=True), ForeignKey("chat_sessions.id"), nullable=False, index=True)
    role = Column(Enum(MessageRole), nullable=False)
    content = Column(Text, nullable=False)
    read_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    session = relationship("ChatSession", back_populates="messages")
```

```python
# app/models/message_attachment.py
import uuid
from sqlalchemy import Column, String, Integer, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class MessageAttachment(Base):
    __tablename__ = "message_attachments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    message_id = Column(UUID(as_uuid=True), ForeignKey("chat_messages.id", ondelete="CASCADE"), nullable=False, index=True)
    file_url = Column(String(500), nullable=False)
    file_type = Column(String(50), nullable=False)
    file_size = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
```

Migration:
```bash
alembic revision --autogenerate -m "chat_sessions add twin_id/llm_model_used, add message_attachments"
alembic upgrade head
```

### 5.3. Thiết kế API chi tiết

Tất cả API yêu cầu `Authorization: Bearer <token>`, role `patient`.

#### `POST /ai/chat/session`

**Request:**
```json
{ "twin_id": "t1a2...-uuid" }
```
**Response `201 Created`:**
```json
{
  "id": "c1a2...-uuid",
  "twin_id": "t1a2...-uuid",
  "title": null,
  "llm_model_used": "llama-3.2-vision",
  "status": "active",
  "started_at": "2026-07-14T10:00:00",
  "ended_at": null
}
```
**Mã lỗi:** `404` (`twin_id` không tồn tại hoặc `is_active = false`) · `422` (thiếu `twin_id`).

> Danh sách twin để bệnh nhân chọn lấy từ `GET /twins` (mục 6.3 — Module Digital Twin).

#### `POST /ai/chat/message` — không đổi endpoint, đổi nội dung xử lý

Request/response giữ nguyên hình dạng như bản trước (`session_id`, `content` → SSE stream). Khác biệt nằm ở **service**: `ai_service` giờ đọc cấu hình của `twin` (không chỉ gọi thẳng Llama với prompt mặc định) — xem mục 5.6.

#### `GET /ai/chat/history?session_id=...`

Response thêm field `read_at` cho mỗi message; **và** thêm mảng `attachments` lồng trong mỗi message (rỗng nếu tin nhắn không có file đính kèm):
```json
{
  "session_id": "c1a2...-uuid",
  "messages": [
    {
      "role": "user",
      "content": "Da tôi bị vậy nè bác sĩ",
      "created_at": "2026-07-14T10:00:05",
      "read_at": null,
      "attachments": [
        { "id": "att1...-uuid", "file_url": "http://localhost:9000/medical-images/xyz.jpg", "file_type": "image/jpeg", "file_size": 204800 }
      ]
    }
  ]
}
```

#### `POST /ai/chat/messages/{message_id}/attachments` — **mới**, gắn ảnh vào 1 tin nhắn đã gửi

**Vì sao tách riêng thay vì gộp vào `POST /ai/chat/message`:** endpoint đó đang là `application/json` (SSE stream cho AI trả lời), gộp thêm file sẽ phải đổi sang `multipart/form-data` — phá vỡ contract JSON đã dùng ở mục trên. Tách endpoint riêng: patient gửi tin nhắn text trước (nhận `message_id` từ `GET /ai/chat/history` sau đó), rồi gọi endpoint này để đính kèm ảnh vào đúng tin nhắn đó — giống cách Messenger/Zalo cho phép thả ảnh vào sau khi đã nhắn.

**Quyền:** role `patient`, và `message` phải thuộc 1 session của chính patient đó.

**Request:** `multipart/form-data`
| Field | Kiểu | Bắt buộc |
|---|---|---|
| `file` | File (jpeg/png) | ✅ |

**Response `201 Created`:**
```json
{
  "id": "att1...-uuid",
  "message_id": "msg1...-uuid",
  "file_url": "http://localhost:9000/medical-images/xyz.jpg",
  "file_type": "image/jpeg",
  "file_size": 204800
}
```

**Mã lỗi:**
| Code | Trường hợp |
|---|---|
| `403` | `message` không thuộc session của patient hiện tại |
| `400` | File không phải ảnh, hoặc quá 10MB |
| `404` | `message_id` không tồn tại |

### 5.4. Sequence Diagram

```
Tạo session (chọn Digital Twin):
Client → api/ai.py → ai_service.create_session(patient_id, twin_id)
                          ├─ twin_repository.get_by_id(twin_id) ── kiểm tra tồn tại + is_active
                          ├─ chat_repository.create_session(patient_id, twin_id, llm_model_used=twin.base_model)
                          ▼
                     PostgreSQL (INSERT chat_sessions)
Client ◄── 201 {session} ◄──┘

Gửi tin nhắn (streaming, có cấu hình riêng theo Twin):
Client → api/ai.py → ai_service.send_message_stream(session_id, content)
                          ├─ chat_repository.save_message(role=user)
                          ├─ session = chat_repository.get_session(session_id)
                          ├─ twin = twin_repository.get_by_id(session.twin_id)   [lấy system_prompt, lora_adapter_path...]
                          ├─ history = chat_repository.get_history(session_id)
                          ├─ llama_client.stream_chat(
                          │       system_prompt=twin.system_prompt,
                          │       lora_adapter=twin.lora_adapter_path,
                          │       history=history)
                          │        ▼
                          │   yield chunk ──► StreamingResponse ──► Client
                          └─ (sau khi xong) chat_repository.save_message(role=assistant, full_text)
Client ◄── SSE stream ◄──┘

Đính kèm ảnh vào tin nhắn đã gửi:
Client → api/ai.py → ai_service.attach_file(message_id, patient_id, file)
                          ├─ chat_repository.get_message_with_session(message_id) ── kiểm tra session.patient_id == patient_id
                          ├─ storage_client.upload_medical_image(file_bytes, content_type)   → MinIO
                          └─ chat_repository.save_attachment(message_id, file_url, file_type, file_size)
                                   ↓ PostgreSQL (INSERT message_attachments)
Client ◄── 201 {attachment} ◄──┘
```

### 5.5. Kiến trúc Service → Repository → Database

```
api/ai.py
    ↓ gọi
services/ai_service.py
    ├─ repositories/chat_repository.py       → models/chat_session.py, chat_message.py → PostgreSQL
    ├─ repositories/twin_repository.py       → models/doctor_digital_twin.py           → PostgreSQL (lấy cấu hình twin)
    ├─ utils/llama_client.py                 → Llama Server (HTTP, ngoài PostgreSQL)
    └─ utils/storage_client.py               → MinIO (tái sử dụng `upload_medical_image()` đã viết ở Sprint 4)
```

### 5.6. Code ví dụ (chỉ phần thay đổi so với bản trước)

**`utils/llama_client.py`** — thêm tham số `system_prompt`/`lora_adapter` theo từng Twin

```python
import httpx, json
from typing import AsyncGenerator
from app.core.config import settings

async def stream_llama_response(
    history: list[dict],
    system_prompt: str | None = None,
    lora_adapter: str | None = None,
) -> AsyncGenerator[str, None]:
    messages = ([{"role": "system", "content": system_prompt}] if system_prompt else []) + history
    payload = {
        "model": settings.LLAMA_MODEL,
        "messages": messages,
        "stream": True,
        "lora_adapter": lora_adapter,  # None nếu twin không có LoRA riêng
    }
    async with httpx.AsyncClient(timeout=settings.LLAMA_TIMEOUT_SECONDS) as client:
        async with client.stream("POST", settings.LLAMA_API_URL, json=payload) as response:
            async for line in response.aiter_lines():
                if not line:
                    continue
                chunk = json.loads(line)
                text = chunk.get("message", {}).get("content", "")
                if text:
                    yield text
```

**`services/ai_service.py`** — inject thêm `TwinRepository`

```python
from fastapi import HTTPException, status
from app.repositories.chat_repository import ChatRepository
from app.repositories.twin_repository import TwinRepository
from app.models.chat_message import MessageRole
from app.utils.llama_client import stream_llama_response

class AIService:
    def __init__(self, chat_repo: ChatRepository, twin_repo: TwinRepository):
        self.chat_repo = chat_repo
        self.twin_repo = twin_repo

    async def create_session(self, patient_id, twin_id):
        twin = await self.twin_repo.get_by_id(twin_id)
        if not twin or not twin.is_active:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Digital Twin not found or inactive")
        return await self.chat_repo.create_session(patient_id, twin_id, llm_model_used=twin.base_model)

    async def send_message_stream(self, session_id, patient_id, content: str):
        session = await self.chat_repo.get_session(session_id)
        if not session or session.patient_id != patient_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
        if session.status != "active":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Session is ended")

        twin = await self.twin_repo.get_by_id(session.twin_id)
        await self.chat_repo.save_message(session_id, MessageRole.user, content)
        history_msgs = await self.chat_repo.get_messages(session_id)
        history = [{"role": m.role.value, "content": m.content} for m in history_msgs]

        full_response = ""
        async for chunk in stream_llama_response(
            history, system_prompt=twin.system_prompt if twin else None,
            lora_adapter=twin.lora_adapter_path if twin else None,
        ):
            full_response += chunk
            yield f"data: {chunk}\n\n"

        await self.chat_repo.save_message(session_id, MessageRole.assistant, full_response)
        yield "data: [DONE]\n\n"
```

`repositories/chat_repository.py`, `repositories/twin_repository.py`, `api/ai.py` giữ cấu trúc CRUD như bản trước (chỉ đổi `patient_id` sang tham chiếu `patients.patient_id` và inject thêm `TwinRepository`) — không lặp lại toàn bộ code để tránh trùng lặp tài liệu.

**`repositories/chat_repository.py`** — bổ sung 2 hàm cho `message_attachments`

```python
from app.models.message_attachment import MessageAttachment
from app.models.chat_message import ChatMessage
from app.models.chat_session import ChatSession

class ChatRepository:
    # ... create_session(), get_session(), get_messages(), save_message() giữ nguyên từ bản trước

    async def get_message_with_session(self, message_id) -> tuple[ChatMessage, ChatSession] | None:
        result = await self.db.execute(
            select(ChatMessage, ChatSession)
            .join(ChatSession, ChatSession.id == ChatMessage.session_id)
            .where(ChatMessage.id == message_id)
        )
        return result.first()

    async def save_attachment(self, message_id, file_url: str, file_type: str, file_size: int | None) -> MessageAttachment:
        attachment = MessageAttachment(
            message_id=message_id, file_url=file_url, file_type=file_type, file_size=file_size
        )
        self.db.add(attachment)
        await self.db.commit()
        await self.db.refresh(attachment)
        return attachment

    async def get_attachments_by_session(self, session_id) -> list[MessageAttachment]:
        """Dùng để gộp attachments vào từng message ở GET /ai/chat/history."""
        result = await self.db.execute(
            select(MessageAttachment)
            .join(ChatMessage, ChatMessage.id == MessageAttachment.message_id)
            .where(ChatMessage.session_id == session_id)
        )
        return result.scalars().all()
```

**`services/ai_service.py`** — thêm `attach_file()` (tái sử dụng `upload_medical_image` từ Sprint 4)

```python
from app.utils.storage_client import upload_medical_image

class AIService:
    # ... __init__(), create_session(), send_message_stream() giữ nguyên

    async def attach_file(self, message_id, patient_id, file_bytes: bytes, content_type: str):
        found = await self.chat_repo.get_message_with_session(message_id)
        if not found:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Message not found")
        message, session = found
        if session.patient_id != patient_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your message")

        file_url = await upload_medical_image(file_bytes, content_type)
        return await self.chat_repo.save_attachment(
            message_id, file_url=file_url, file_type=content_type, file_size=len(file_bytes)
        )
```

**`schemas/ai.py`** — thêm schema attachment, lồng vào `ChatMessageOut`

```python
class MessageAttachmentOut(BaseModel):
    id: UUID
    message_id: UUID
    file_url: str
    file_type: str
    file_size: int | None

    class Config:
        from_attributes = True

class ChatMessageOut(BaseModel):
    role: str
    content: str
    read_at: datetime | None
    created_at: datetime
    attachments: list[MessageAttachmentOut] = []
```

**`api/ai.py`** — thêm route mới (giữ nguyên các route đã có)

```python
from fastapi import UploadFile, File

@router.post("/messages/{message_id}/attachments", response_model=MessageAttachmentOut, status_code=201)
async def attach_file(
    message_id: str,
    file: UploadFile = File(...),
    current_user = Depends(require_role(UserRole.patient)),
    service: AIService = Depends(get_ai_service),
):
    if file.content_type not in ("image/jpeg", "image/png"):
        raise HTTPException(400, "Only JPEG/PNG images are supported")
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(400, "File too large (max 10MB)")
    return await service.attach_file(message_id, current_user.id, content, file.content_type)
```

> `GET /ai/chat/history` cần sửa lại phần build response: sau khi lấy `messages`, gọi thêm `chat_repo.get_attachments_by_session(session_id)` rồi nhóm theo `message_id` để gắn vào đúng field `attachments` của từng message (dùng `itertools.groupby` hoặc dict thường đều được — không lặp lại code ở đây vì đây là logic build response thuần, không có nghiệp vụ đặc biệt).

### 5.7. Kiểm thử

Giống bản trước (curl `-N` cho SSE) — bổ sung 2 bước:
1. Gọi `POST /ai/chat/session` với `twin_id` của twin có `is_active = false` → kỳ vọng `404`, xác nhận validation twin hoạt động.
2. Gửi 1 tin nhắn qua `POST /ai/chat/message`, lấy `message_id` của tin nhắn `user` vừa gửi từ `GET /ai/chat/history` → gọi `POST /ai/chat/messages/{message_id}/attachments` với 1 ảnh → `201` → gọi lại `GET /ai/chat/history` → xác nhận `attachments` xuất hiện đúng trong tin nhắn đó. Thử đính kèm vào `message_id` của patient khác → kỳ vọng `403`.

### 5.8. Checklist hoàn thành Sprint 3

- [ ] Migration thêm `twin_id`, `llm_model_used` vào `chat_sessions`; tạo bảng `message_attachments`.
- [ ] `POST /ai/chat/session` bắt buộc `twin_id` hợp lệ và đang `is_active`.
- [ ] Nội dung trả lời của AI phản ánh đúng `system_prompt` của twin (test bằng 2 twin có `system_prompt` khác nhau, kỳ vọng văn phong khác nhau).
- [ ] `llm_model_used` được lưu đúng theo `twin.base_model` tại thời điểm tạo session (không đổi khi twin cập nhật `base_model` sau đó).
- [ ] `POST /ai/chat/messages/{message_id}/attachments` chặn đúng patient không sở hữu tin nhắn (`403`).
- [ ] `GET /ai/chat/history` trả đúng `attachments` lồng trong từng message tương ứng.

---
## 6. Module bổ sung — Doctor Digital Twin

> Đây là module **mới**, không nằm trong 11 Sprint gốc ban đầu — bổ sung theo yêu cầu thiết kế mới. Đặt sau Sprint 3 vì đó là nơi twin được *sử dụng* (chat), nhưng về mặt triển khai thực tế, module này nên làm **trước hoặc song song** với Sprint 3, vì `POST /ai/chat/session` cần có sẵn ít nhất 1 twin để test.

### 6.1. Mục tiêu
Bác sĩ (đã được admin duyệt `approval_status = approved`) tạo và cấu hình Digital Twin của chính mình. Bệnh nhân xem danh sách twin đang hoạt động để chọn trò chuyện. Các field nội bộ (prompt, đường dẫn LoRA, RAG namespace) **không bao giờ** lộ ra API phía bệnh nhân.

### 6.2. Thiết kế CSDL — bảng `doctor_digital_twins`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK | |
| `doctor_id` | UUID | FK → `doctors.doctor_id`, **UNIQUE**, NOT NULL | mỗi bác sĩ chỉ có 1 twin |
| `twin_name` | String(255) | NOT NULL | tên hiển thị, vd "Dr. AI Lê Hoàng" |
| `base_model` | String(100) | default `'llama-3.2-vision'` | |
| `lora_adapter_path` | String(500) | NULL | **nội bộ** |
| `system_prompt` | Text | NULL | **nội bộ** |
| `vision_analysis_style` | Text | NULL | **nội bộ** |
| `rag_collection_name` | String(255) | NULL | **nội bộ** — namespace pgvector |
| `communication_style` | JSONB | NULL | `{tone, max_sentences, use_medical_jargon}` |
| `voice_clone_id` | String(255) | NULL | ID giọng nói đã clone (TTS) |
| `avatar_config` | JSONB | NULL | cấu hình model 3D stream qua LiveKit |
| `is_active` | Boolean | default `True` | tắt để tạm ẩn twin khỏi danh sách bệnh nhân |
| `created_at` / `updated_at` | DateTime | default `now()` | |

Migration:
```bash
alembic revision --autogenerate -m "create doctor_digital_twins table"
alembic upgrade head
```

```python
# app/models/doctor_digital_twin.py
import uuid
from sqlalchemy import Column, String, Text, Boolean, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func
from app.db.database import Base

class DoctorDigitalTwin(Base):
    __tablename__ = "doctor_digital_twins"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    doctor_id = Column(UUID(as_uuid=True), ForeignKey("doctors.doctor_id", ondelete="CASCADE"), nullable=False, unique=True)
    twin_name = Column(String(255), nullable=False)
    base_model = Column(String(100), default="llama-3.2-vision")
    lora_adapter_path = Column(String(500), nullable=True)
    system_prompt = Column(Text, nullable=True)
    vision_analysis_style = Column(Text, nullable=True)
    rag_collection_name = Column(String(255), nullable=True)
    communication_style = Column(JSONB, nullable=True)
    voice_clone_id = Column(String(255), nullable=True)
    avatar_config = Column(JSONB, nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
```

### 6.3. Thiết kế API chi tiết

#### `POST /doctors/me/twin` — bác sĩ tạo twin (chỉ 1 lần)

**Quyền:** role `doctor`, và `doctors.approval_status = approved`.

**Request:**
```json
{
  "twin_name": "Dr. AI Lê Hoàng",
  "system_prompt": "Bạn là bác sĩ tận tâm, luôn hỏi kỹ triệu chứng và tiền sử trước khi tư vấn...",
  "communication_style": { "tone": "empathetic", "max_sentences": 3, "use_medical_jargon": false }
}
```
**Response `201 Created`:** đầy đủ field (kể cả nội bộ — vì đây là chính chủ bác sĩ xem twin của mình).

**Mã lỗi:** `403` (chưa được duyệt, hoặc không phải role `doctor`) · `400` (đã có twin rồi — mỗi bác sĩ chỉ 1 twin, dùng `PUT` để sửa).

#### `GET /doctors/me/twin` — bác sĩ xem twin của mình (đầy đủ field nội bộ)

#### `PUT /doctors/me/twin` — cập nhật cấu hình

Cho phép sửa mọi field kể cả `system_prompt`, `avatar_config`, `is_active` (bác sĩ tự bật/tắt twin của mình).

#### `GET /twins` — **bệnh nhân** duyệt danh sách twin đang hoạt động

**Query params:** `specialty` (lọc theo chuyên khoa của bác sĩ, tuỳ chọn).

**Response `200 OK`** (schema **public**, không có field nội bộ):
```json
[
  {
    "id": "t1a2...-uuid",
    "twin_name": "Dr. AI Lê Hoàng",
    "doctor_full_name": "BS. Lê Hoàng",
    "specialty": "General Medicine",
    "rating": 4.8,
    "avatar_config": { "model_url": "..." }
  }
]
```
Chỉ trả twin có `is_active = true` **và** `doctor.approval_status = approved`.

#### `GET /twins/{id}` — chi tiết public 1 twin (cùng schema như trên, không có `system_prompt`/`lora_adapter_path`/`rag_collection_name`).

### 6.4. Sequence Diagram

```
Bác sĩ tạo twin:
Client(Doctor) → api/twin.py → twin_service.create(doctor_id, data)
                                    ├─ doctor_repository.get_by_id(doctor_id) ── kiểm tra approval_status = approved
                                    ├─ twin_repository.get_by_doctor_id() ── kiểm tra chưa có twin
                                    └─ twin_repository.create()
                                             ↓ PostgreSQL (INSERT, UNIQUE doctor_id)
Client(Doctor) ◄── 201 {twin đầy đủ} ◄──┘

Bệnh nhân duyệt danh sách:
Client(Patient) → api/twin.py → twin_service.list_public(specialty)
                                    ↓
                              twin_repository.list_active(specialty)
                                    ↓ JOIN doctors WHERE is_active=true AND approval_status=approved
Client(Patient) ◄── 200 [TwinPublicOut] ◄──┘
```

### 6.5. Kiến trúc Service → Repository → Database

```
api/twin.py
    ↓ gọi
services/twin_service.py   (kiểm tra approval_status, chặn tạo trùng, chọn schema
                             Public/Private tuỳ endpoint gọi bởi doctor hay patient)
    ↓ gọi
repositories/twin_repository.py  → models/doctor_digital_twin.py → PostgreSQL
```

**Điểm thiết kế quan trọng — 2 schema output khác nhau cho cùng 1 bảng:**

```python
# app/schemas/twin.py
from pydantic import BaseModel
from uuid import UUID

class TwinCreate(BaseModel):
    twin_name: str
    system_prompt: str | None = None
    vision_analysis_style: str | None = None
    communication_style: dict | None = None
    voice_clone_id: str | None = None
    avatar_config: dict | None = None

class TwinUpdate(TwinCreate):
    is_active: bool | None = None

class TwinPrivateOut(BaseModel):
    """Trả cho chính bác sĩ sở hữu — đầy đủ field kể cả nội bộ."""
    id: UUID
    twin_name: str
    base_model: str
    lora_adapter_path: str | None
    system_prompt: str | None
    rag_collection_name: str | None
    communication_style: dict | None
    voice_clone_id: str | None
    avatar_config: dict | None
    is_active: bool

    class Config:
        from_attributes = True

class TwinPublicOut(BaseModel):
    """Trả cho bệnh nhân — KHÔNG có system_prompt/lora_adapter_path/rag_collection_name."""
    id: UUID
    twin_name: str
    doctor_full_name: str
    specialty: str
    rating: float
    avatar_config: dict | None

    class Config:
        from_attributes = True
```

> ⚠️ **Lưu ý bảo mật quan trọng:** tuyệt đối không dùng chung `TwinPrivateOut` cho endpoint `/twins` (public) — `system_prompt` và `rag_collection_name` là tài sản cạnh tranh của từng bác sĩ/phòng khám, lộ ra ngoài có thể bị sao chép "nhân cách AI".

**`repositories/twin_repository.py`**
```python
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.doctor_digital_twin import DoctorDigitalTwin
from app.models.doctor import Doctor, ApprovalStatus

class TwinRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_by_id(self, twin_id) -> DoctorDigitalTwin | None:
        result = await self.db.execute(select(DoctorDigitalTwin).where(DoctorDigitalTwin.id == twin_id))
        return result.scalar_one_or_none()

    async def get_by_doctor_id(self, doctor_id) -> DoctorDigitalTwin | None:
        result = await self.db.execute(select(DoctorDigitalTwin).where(DoctorDigitalTwin.doctor_id == doctor_id))
        return result.scalar_one_or_none()

    async def create(self, doctor_id, **kwargs) -> DoctorDigitalTwin:
        twin = DoctorDigitalTwin(doctor_id=doctor_id, **kwargs)
        self.db.add(twin)
        await self.db.commit()
        await self.db.refresh(twin)
        return twin

    async def update(self, twin: DoctorDigitalTwin, data: dict) -> DoctorDigitalTwin:
        for key, value in data.items():
            if value is not None:
                setattr(twin, key, value)
        await self.db.commit()
        await self.db.refresh(twin)
        return twin

    async def list_active(self, specialty: str | None = None) -> list[DoctorDigitalTwin]:
        query = (
            select(DoctorDigitalTwin)
            .join(Doctor, Doctor.doctor_id == DoctorDigitalTwin.doctor_id)
            .where(DoctorDigitalTwin.is_active == True, Doctor.approval_status == ApprovalStatus.approved)
        )
        if specialty:
            query = query.where(Doctor.specialty == specialty)
        result = await self.db.execute(query)
        return result.scalars().all()
```

**`services/twin_service.py`**
```python
from fastapi import HTTPException, status
from app.repositories.twin_repository import TwinRepository
from app.repositories.doctor_repository import DoctorRepository

class TwinService:
    def __init__(self, twin_repo: TwinRepository, doctor_repo: DoctorRepository):
        self.twin_repo = twin_repo
        self.doctor_repo = doctor_repo

    async def create(self, doctor_id, data: dict):
        doctor = await self.doctor_repo.get_by_id(doctor_id)
        if doctor.approval_status.value != "approved":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Doctor not approved yet")
        if await self.twin_repo.get_by_doctor_id(doctor_id):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Twin already exists, use PUT to update")
        return await self.twin_repo.create(doctor_id, **data)

    async def get_own(self, doctor_id):
        twin = await self.twin_repo.get_by_doctor_id(doctor_id)
        if not twin:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Twin not found")
        return twin

    async def update_own(self, doctor_id, data: dict):
        twin = await self.get_own(doctor_id)
        return await self.twin_repo.update(twin, data)

    async def list_public(self, specialty: str | None):
        return await self.twin_repo.list_active(specialty)
```

**`api/twin.py`**
```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.models.user import UserRole
from app.repositories.twin_repository import TwinRepository
from app.repositories.doctor_repository import DoctorRepository
from app.services.twin_service import TwinService
from app.schemas.twin import TwinCreate, TwinUpdate, TwinPrivateOut, TwinPublicOut

router = APIRouter(tags=["Digital Twin"])

def get_twin_service(db: AsyncSession = Depends(get_db)) -> TwinService:
    return TwinService(TwinRepository(db), DoctorRepository(db))

@router.post("/doctors/me/twin", response_model=TwinPrivateOut, status_code=201)
async def create_twin(payload: TwinCreate, current_user = Depends(require_role(UserRole.doctor)),
                       service: TwinService = Depends(get_twin_service)):
    return await service.create(current_user.id, payload.model_dump())

@router.get("/doctors/me/twin", response_model=TwinPrivateOut)
async def get_my_twin(current_user = Depends(require_role(UserRole.doctor)),
                       service: TwinService = Depends(get_twin_service)):
    return await service.get_own(current_user.id)

@router.put("/doctors/me/twin", response_model=TwinPrivateOut)
async def update_my_twin(payload: TwinUpdate, current_user = Depends(require_role(UserRole.doctor)),
                          service: TwinService = Depends(get_twin_service)):
    return await service.update_own(current_user.id, payload.model_dump(exclude_unset=True))

@router.get("/twins", response_model=list[TwinPublicOut])
async def list_twins(specialty: str | None = None, service: TwinService = Depends(get_twin_service)):
    return await service.list_public(specialty)
```

> `GET /twins` không có `require_role` — bệnh nhân đã đăng nhập role bất kỳ (hoặc thậm chí public, tuỳ chính sách marketing) đều xem được danh sách bác sĩ AI, tương tự trang "danh sách bác sĩ" của các app đặt lịch khám thông thường.

### 6.6. Kiểm thử bằng Swagger

1. Đăng ký + đăng nhập tài khoản `doctor` → thử `POST /doctors/me/twin` ngay → kỳ vọng `403` (`approval_status = pending`).
2. Update thủ công `approval_status = 'approved'` bằng SQL (vì API duyệt bác sĩ thuộc CMS/Sprint sau) → thử lại → `201`.
3. Gọi `POST /doctors/me/twin` lần 2 → `400` (đã có twin).
4. `GET /twins` (không cần login, hoặc login bằng patient) → thấy twin vừa tạo, **không** thấy `system_prompt`.
5. `PUT /doctors/me/twin` với `{"is_active": false}` → gọi lại `GET /twins` → twin biến mất khỏi danh sách.

### 6.7. Checklist hoàn thành Module Digital Twin

- [ ] Migration tạo `doctor_digital_twins`, đúng ràng buộc `UNIQUE(doctor_id)`.
- [ ] Chỉ bác sĩ `approved` mới tạo được twin.
- [ ] Mỗi bác sĩ chỉ tạo được 1 twin (`400` nếu tạo lần 2).
- [ ] `TwinPublicOut` không rò rỉ `system_prompt`/`lora_adapter_path`/`rag_collection_name` (test bằng cách so sánh response JSON, đảm bảo các key này hoàn toàn không xuất hiện).
- [ ] `is_active = false` khiến twin biến mất khỏi `GET /twins` nhưng vẫn còn trong DB (không xoá).

---
## 7. Sprint 4 — Upload ảnh + Vision

### 7.1. Mục tiêu
Bệnh nhân tải ảnh triệu chứng lâm sàng (da, vết thương, X-quang, kết quả xét nghiệm dạng ảnh...) lên, hệ thống lưu ảnh vào MinIO, gọi Llama Vision (theo đúng cấu hình `vision_analysis_style` của Digital Twin) để phân tích, và lưu kết quả structured output vào `medical_records`.

```
Upload ảnh → MinIO (lưu file) → Llama Vision (phân tích, dùng vision_analysis_style của twin)
           → JSON structured (ai_diagnosis_text + ai_result_metadata) → Lưu medical_records
```

> ✅ **Đã bổ sung liên kết dữ liệu:** `medical_records` giờ có thêm cột `chat_session_id` (nullable, `ON DELETE SET NULL`) — lưu đúng phiên chat AI đã dẫn tới bệnh án này, để truy vết ngược lại toàn bộ hội thoại gốc khi cần (audit, nghiên cứu, hoặc bác sĩ xem lại ngữ cảnh trước khi chẩn đoán ở Sprint 6). Đặt tên trùng với `appointments.chat_session_id` đã có từ Sprint 5 để nhất quán quy ước đặt tên trong toàn schema.

### 7.2. Thiết kế CSDL

Sprint này là nơi **đầu tiên** cần bảng `medical_records` hoạt động (schema đã chốt sẵn từ trước, giờ mới tạo migration):

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK | |
| `patient_id` | UUID | FK → `patients.patient_id`, NOT NULL, `ON DELETE RESTRICT` | |
| `doctor_id` | UUID | FK → `doctors.doctor_id`, NOT NULL, `ON DELETE RESTRICT` | bác sĩ sở hữu Twin đã phân tích (chưa phải bác sĩ *chẩn đoán chính thức* — việc đó ở Sprint 6) |
| `twin_id` | UUID | FK → `doctor_digital_twins.id`, NULL, `ON DELETE SET NULL` | Twin nào đã phân tích ảnh |
| `appointment_id` | UUID | FK → `appointments.id`, **UNIQUE**, NULL | NULL ở Sprint này (chưa gắn với lịch hẹn nào) |
| `chat_session_id` | UUID | FK → `chat_sessions.id`, NULL, `ON DELETE SET NULL` | **mới** — phiên chat AI đã dẫn tới bệnh án này |
| `ai_diagnosis_text` | Text | NULL | tóm tắt phân tích bằng văn bản |
| `ai_result_metadata` | JSONB | NULL | `{confidence, analyzed_images: [], key_symptoms: []}` |
| `doctor_diagnosis` | Text | NULL | để trống ở Sprint này — bác sĩ điền ở Sprint 6 |
| `prescription` | Text | NULL | |
| `created_at` / `updated_at` | DateTime | default `now()` | |
| `deleted_at` | DateTime | NULL | soft delete |

Migration:
```bash
alembic revision --autogenerate -m "create medical_records table with chat_session_id"
alembic upgrade head
```

```python
# app/models/medical_record.py
import uuid
from sqlalchemy import Column, Text, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func
from app.db.database import Base

class MedicalRecord(Base):
    __tablename__ = "medical_records"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.patient_id"), nullable=False, index=True)
    doctor_id = Column(UUID(as_uuid=True), ForeignKey("doctors.doctor_id"), nullable=False, index=True)
    twin_id = Column(UUID(as_uuid=True), ForeignKey("doctor_digital_twins.id", ondelete="SET NULL"), nullable=True)
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id"), unique=True, nullable=True)
    chat_session_id = Column(UUID(as_uuid=True), ForeignKey("chat_sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    ai_diagnosis_text = Column(Text, nullable=True)
    ai_result_metadata = Column(JSONB, nullable=True)
    doctor_diagnosis = Column(Text, nullable=True)
    prescription = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    deleted_at = Column(DateTime(timezone=True), nullable=True)
```

### 7.3. Cấu hình `.env` bổ sung (MinIO)

```env
# Sprint 4 - MinIO
MINIO_ENDPOINT=minio:9000
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin
MINIO_BUCKET_MEDICAL_IMAGES=medical-images
MINIO_USE_SSL=False
MINIO_PUBLIC_URL=http://localhost:9000
```

Thêm service `minio` vào `docker-compose.yml` (Sprint 0):
```yaml
  minio:
    image: minio/minio:latest
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: ${MINIO_ACCESS_KEY}
      MINIO_ROOT_PASSWORD: ${MINIO_SECRET_KEY}
    ports:
      - "9000:9000"
      - "9001:9001"
    volumes:
      - minio_data:/data
```
(nhớ thêm `minio_data:` vào mục `volumes:` ở cuối file).

### 7.4. Thiết kế API chi tiết

#### `POST /ai/upload-image`

**Quyền:** role `patient`.

**Request:** `multipart/form-data`
| Field | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `file` | File (jpeg/png) | ✅ | tối đa 10MB |
| `twin_id` | UUID | ✅ | Digital Twin nào phân tích (quyết định `vision_analysis_style`) |
| `chat_session_id` | UUID | ❌ | nếu truyền, sẽ **lưu trực tiếp** vào `medical_records.chat_session_id` (sau khi kiểm tra session thuộc đúng patient) |

**Response `201 Created`:**
```json
{
  "id": "m1a2...-uuid",
  "patient_id": "b3f1c2...-uuid",
  "doctor_id": "d1...-uuid",
  "twin_id": "t1a2...-uuid",
  "chat_session_id": "c1a2...-uuid",
  "ai_diagnosis_text": "Hình ảnh cho thấy dấu hiệu bất thường tại vùng khảo sát, nghi ngờ viêm cấp tính, cần bác sĩ đối chiếu thêm...",
  "ai_result_metadata": {
    "confidence": 0.78,
    "analyzed_images": ["http://localhost:9000/medical-images/uuid.jpg"],
    "key_symptoms": ["ban đỏ", "ranh giới rõ", "không có mủ"]
  },
  "created_at": "2026-07-20T10:00:00"
}
```
`chat_session_id` là `null` trong response nếu bệnh nhân upload ảnh độc lập (không qua chat).

**Mã lỗi:**
| Code | Trường hợp |
|---|---|
| `400` | File không phải ảnh, hoặc quá 10MB |
| `404` | `twin_id` không tồn tại/không active |
| `403` | `chat_session_id` được truyền nhưng không thuộc patient hiện tại |
| `502` | Llama Vision không phản hồi/timeout |

### 7.5. Sequence Diagram

```
Client(Patient) → api/ai.py → ai_service.upload_and_analyze(patient_id, twin_id, file, chat_session_id?)
                                  ├─ twin_repository.get_by_id(twin_id) ── kiểm tra tồn tại + is_active
                                  ├─ (nếu có chat_session_id) chat_repository.get_session() ── kiểm tra thuộc đúng patient
                                  ├─ storage_client.upload(file)                      → MinIO (PUT object)
                                  │        ↓ trả về image_url
                                  ├─ llama_client.analyze_image(image_url, twin.vision_analysis_style, twin.base_model)
                                  │        ↓ Llama Vision Server → trả JSON {confidence, key_symptoms, diagnosis_text}
                                  └─ medical_record_repository.create(
                                          patient_id, doctor_id=twin.doctor_id, twin_id, chat_session_id,
                                          ai_diagnosis_text, ai_result_metadata)
                                           ↓ PostgreSQL (INSERT)
Client(Patient) ◄── 201 {medical_record} ◄──┘
```

### 7.6. Kiến trúc Service → Repository → Database

```
api/ai.py (thêm route mới)
    ↓ gọi
services/ai_service.py (mở rộng — thêm upload_and_analyze())
    ├─ repositories/twin_repository.py         → models/doctor_digital_twin.py
    ├─ utils/storage_client.py                 → MinIO (ngoài PostgreSQL)
    ├─ utils/llama_client.py                   → Llama Vision Server (ngoài PostgreSQL)
    └─ repositories/medical_record_repository.py → models/medical_record.py → PostgreSQL
```

### 7.7. Code ví dụ

**`utils/storage_client.py`** — MinIO qua `boto3` (S3-compatible), chạy sync client trong threadpool để không block event loop

```python
import boto3, uuid, asyncio
from botocore.client import Config
from app.core.config import settings

_s3 = boto3.client(
    "s3",
    endpoint_url=f"{'https' if settings.MINIO_USE_SSL else 'http'}://{settings.MINIO_ENDPOINT}",
    aws_access_key_id=settings.MINIO_ACCESS_KEY,
    aws_secret_access_key=settings.MINIO_SECRET_KEY,
    config=Config(signature_version="s3v4"),
)

def _ensure_bucket():
    buckets = [b["Name"] for b in _s3.list_buckets()["Buckets"]]
    if settings.MINIO_BUCKET_MEDICAL_IMAGES not in buckets:
        _s3.create_bucket(Bucket=settings.MINIO_BUCKET_MEDICAL_IMAGES)

def _upload_sync(file_bytes: bytes, content_type: str) -> str:
    _ensure_bucket()
    key = f"{uuid.uuid4()}.jpg"
    _s3.put_object(
        Bucket=settings.MINIO_BUCKET_MEDICAL_IMAGES, Key=key,
        Body=file_bytes, ContentType=content_type,
    )
    return f"{settings.MINIO_PUBLIC_URL}/{settings.MINIO_BUCKET_MEDICAL_IMAGES}/{key}"

async def upload_medical_image(file_bytes: bytes, content_type: str) -> str:
    return await asyncio.to_thread(_upload_sync, file_bytes, content_type)
```

**`utils/llama_client.py`** — thêm hàm phân tích ảnh (không streaming, chờ JSON đầy đủ)

```python
import httpx, json
from app.core.config import settings

VISION_JSON_INSTRUCTION = (
    "Phân tích hình ảnh y tế này. Trả lời DUY NHẤT bằng JSON hợp lệ, "
    'đúng format: {"diagnosis_text": "...", "confidence": 0.0-1.0, "key_symptoms": ["..."]}'
)

async def analyze_image(image_url: str, vision_analysis_style: str | None, base_model: str) -> dict:
    system_prompt = VISION_JSON_INSTRUCTION
    if vision_analysis_style:
        system_prompt += f"\nHướng dẫn phân tích riêng: {vision_analysis_style}"

    payload = {
        "model": base_model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": [{"type": "image_url", "image_url": image_url}]},
        ],
        "stream": False,
    }
    async with httpx.AsyncClient(timeout=settings.LLAMA_TIMEOUT_SECONDS) as client:
        response = await client.post(settings.LLAMA_API_URL, json=payload)
        response.raise_for_status()
        raw_content = response.json()["message"]["content"]
        return json.loads(raw_content)  # kỳ vọng model trả đúng JSON theo instruction
```

> ⚠️ Model LLM đôi khi trả JSON kèm text thừa hoặc markdown fence — nên có bước `try/except` bọc `json.loads`, và nếu lỗi thì fallback: lưu `raw_content` nguyên văn vào `ai_diagnosis_text`, để `ai_result_metadata = None` thay vì crash toàn bộ request.

**`repositories/medical_record_repository.py`**
```python
from app.models.medical_record import MedicalRecord
from sqlalchemy.ext.asyncio import AsyncSession

class MedicalRecordRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create(self, **kwargs) -> MedicalRecord:
        record = MedicalRecord(**kwargs)
        self.db.add(record)
        await self.db.commit()
        await self.db.refresh(record)
        return record
```

**`services/ai_service.py`** — thêm phương thức mới (giữ nguyên các phương thức chat từ Sprint 3)

```python
from fastapi import HTTPException, status
from app.utils.storage_client import upload_medical_image
from app.utils.llama_client import analyze_image

class AIService:
    def __init__(self, chat_repo, twin_repo, record_repo=None):
        self.chat_repo = chat_repo
        self.twin_repo = twin_repo
        self.record_repo = record_repo
    # ... create_session(), send_message_stream() giữ nguyên từ Sprint 3

    async def upload_and_analyze(
        self, patient_id, twin_id, file_bytes: bytes, content_type: str, chat_session_id=None
    ):
        twin = await self.twin_repo.get_by_id(twin_id)
        if not twin or not twin.is_active:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Digital Twin not found or inactive")

        if chat_session_id:
            session = await self.chat_repo.get_session(chat_session_id)
            if not session or session.patient_id != patient_id:
                raise HTTPException(status.HTTP_403_FORBIDDEN, "Chat session not found or not yours")

        image_url = await upload_medical_image(file_bytes, content_type)

        try:
            result = await analyze_image(image_url, twin.vision_analysis_style, twin.base_model)
            diagnosis_text = result.get("diagnosis_text")
            metadata = {
                "confidence": result.get("confidence"),
                "analyzed_images": [image_url],
                "key_symptoms": result.get("key_symptoms", []),
            }
        except Exception:
            diagnosis_text = "Không thể phân tích tự động — cần bác sĩ xem trực tiếp."
            metadata = {"analyzed_images": [image_url]}

        return await self.record_repo.create(
            patient_id=patient_id,
            doctor_id=twin.doctor_id,
            twin_id=twin.id,
            chat_session_id=chat_session_id,
            ai_diagnosis_text=diagnosis_text,
            ai_result_metadata=metadata,
        )
```

**`api/ai.py`** — thêm route (giữ nguyên các route chat từ Sprint 3)
```python
from fastapi import UploadFile, File, Form

@router.post("/upload-image", status_code=201)
async def upload_image(
    file: UploadFile = File(...),
    twin_id: str = Form(...),
    chat_session_id: str | None = Form(None),
    current_user = Depends(require_role(UserRole.patient)),
    service: AIService = Depends(get_ai_service),
):
    if file.content_type not in ("image/jpeg", "image/png"):
        raise HTTPException(400, "Only JPEG/PNG images are supported")
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(400, "File too large (max 10MB)")
    return await service.upload_and_analyze(
        current_user.id, twin_id, content, file.content_type, chat_session_id
    )
```

### 7.8. Kiểm thử bằng Swagger

1. Chuẩn bị 1 twin đã tạo (Module Digital Twin, mục 6) và `is_active = true`.
2. `POST /ai/upload-image` với 1 ảnh triệu chứng mẫu + `twin_id` hợp lệ → kỳ vọng `201`, kiểm tra `ai_result_metadata.analyzed_images[0]` truy cập được (mở link, thấy đúng ảnh vừa upload).
3. Vào MinIO Console (`http://localhost:9001`) → xác nhận bucket `medical-images` có object mới.
4. Test với file `.pdf` giả dạng ảnh → kỳ vọng `400`.
5. Test với `twin_id` không tồn tại → kỳ vọng `404`.
6. Tạm cho Llama Vision server offline → kỳ vọng vẫn trả `201` với `ai_diagnosis_text` là câu fallback (không phải lỗi `502` cứng — tuỳ bạn chọn mức độ chịu lỗi; tài liệu này chọn "graceful degradation" để không mất ảnh đã upload).

### 7.9. Checklist hoàn thành Sprint 4

- [ ] Migration tạo `medical_records` thành công, đúng FK `ON DELETE RESTRICT`/`SET NULL` như thiết kế.
- [ ] MinIO chạy trong Docker Compose, bucket tự tạo nếu chưa có.
- [ ] `POST /ai/upload-image` lưu đúng ảnh vào MinIO và trả về URL truy cập được.
- [ ] Kết quả Llama Vision được parse đúng vào `ai_diagnosis_text`/`ai_result_metadata`.
- [ ] Có fallback khi Llama Vision trả JSON sai định dạng hoặc timeout (không làm mất dữ liệu ảnh đã upload).
- [ ] `doctor_id`/`twin_id` trong `medical_records` được gán đúng theo twin đã chọn (không phải nhập tay).
- [ ] `chat_session_id` được lưu đúng khi truyền lên, và bị chặn `403` nếu session đó không thuộc patient hiện tại.

---
## 8. Sprint 5 — Appointment

### 8.1. Mục tiêu
Bệnh nhân đặt lịch khám với bác sĩ (có thể tự động link tới phiên chat Digital Twin trước đó), bác sĩ xác nhận/từ chối/hoàn thành, cả hai bên nhận thông báo real-time qua WebSocket khi trạng thái thay đổi.

### 8.2. Thiết kế CSDL — bảng `appointments`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK, default `uuid4()` | |
| `patient_id` | UUID | FK → `patients.patient_id`, NOT NULL, `ON DELETE RESTRICT` | không cho xoá patient nếu còn appointment |
| `doctor_id` | UUID | FK → `doctors.doctor_id`, NOT NULL, `ON DELETE RESTRICT` | không cho xoá doctor nếu còn appointment |
| `twin_id` | UUID | FK → `doctor_digital_twins.id`, NULL, `ON DELETE SET NULL` | ghi nhận nếu phiên khám có Digital Twin hỗ trợ trước đó |
| `chat_session_id` | UUID | FK → `chat_sessions.id`, NULL, `ON DELETE SET NULL` | link tới phiên chat AI đã dẫn tới lịch hẹn này |
| `scheduled_at` | DateTime | NOT NULL | thời điểm hẹn khám |
| `duration_minutes` | Integer | NOT NULL, default `30` | thời lượng dự kiến |
| `reason` | String(500) | NULL | lý do khám, patient nhập khi đặt lịch |
| `status` | Enum(`pending`,`confirmed`,`completed`,`cancelled`) | NOT NULL, default `pending` | |
| `payment_status` | Enum(`free`,`unpaid`,`paid`) | NOT NULL, default `free` | |
| `cancel_reason` | String(500) | NULL | lý do huỷ (nếu có) |
| `created_at` / `updated_at` | DateTime | default `now()` | |

**Sơ đồ chuyển trạng thái `status` (state machine):**

```
                doctor confirms
   pending ─────────────────────► confirmed ─────────────► completed
      │                                │                  (doctor, sau khi khám xong)
      │ patient/doctor cancels         │ doctor cancels
      ▼                                ▼
  cancelled ◄─────────────────────  cancelled
```

Quy tắc: chỉ được huỷ khi đang ở `pending` hoặc `confirmed`; không được sửa trạng thái của lịch đã `completed`/`cancelled`.

**`payment_status`** là state machine **độc lập**, không phụ thuộc `status`:
```
free ──(nếu dịch vụ tính phí)──► unpaid ──(thanh toán thành công)──► paid
```
(Chi tiết cổng thanh toán nằm ngoài phạm vi 11 Sprint gốc — chỉ mô tả field ở đây để nhất quán schema; sẽ có Sprint Payment riêng nếu cần.)

Migration:
```bash
alembic revision --autogenerate -m "create appointments table"
alembic upgrade head
```

```python
# app/models/appointment.py
import uuid, enum
from sqlalchemy import Column, String, Integer, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class AppointmentStatus(str, enum.Enum):
    pending = "pending"
    confirmed = "confirmed"
    completed = "completed"
    cancelled = "cancelled"

class PaymentStatus(str, enum.Enum):
    free = "free"
    unpaid = "unpaid"
    paid = "paid"

class Appointment(Base):
    __tablename__ = "appointments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID(as_uuid=True), ForeignKey("patients.patient_id"), nullable=False, index=True)
    doctor_id = Column(UUID(as_uuid=True), ForeignKey("doctors.doctor_id"), nullable=False, index=True)
    twin_id = Column(UUID(as_uuid=True), ForeignKey("doctor_digital_twins.id", ondelete="SET NULL"), nullable=True)
    chat_session_id = Column(UUID(as_uuid=True), ForeignKey("chat_sessions.id", ondelete="SET NULL"), nullable=True)
    scheduled_at = Column(DateTime(timezone=True), nullable=False)
    duration_minutes = Column(Integer, nullable=False, default=30)
    reason = Column(String(500), nullable=True)
    status = Column(Enum(AppointmentStatus), nullable=False, default=AppointmentStatus.pending)
    payment_status = Column(Enum(PaymentStatus), nullable=False, default=PaymentStatus.free)
    cancel_reason = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
```

### 8.3. Thiết kế API chi tiết

#### `POST /appointments` — Patient đặt lịch

**Quyền:** role `patient`.

**Request:**
```json
{
  "doctor_id": "d1...-uuid",
  "chat_session_id": "c1a2...-uuid",
  "scheduled_at": "2026-07-25T09:00:00",
  "duration_minutes": 30,
  "reason": "Đau họng, sốt nhẹ 2 ngày nay"
}
```
`chat_session_id` là **tuỳ chọn** — nếu bệnh nhân đặt lịch ngay sau khi chat với Digital Twin, frontend truyền lên để backend tự động tra ra `twin_id` tương ứng gán vào appointment (không cần patient chọn lại twin thủ công).

**Response `201 Created`:** appointment object, `status: "pending"`, `payment_status: "free"`.

**Mã lỗi:**
| Code | Trường hợp |
|---|---|
| `403` | không phải role `patient` |
| `404` | `doctor_id` không tồn tại, hoặc `chat_session_id` không tồn tại/không thuộc patient hiện tại |
| `422` | `scheduled_at` ở quá khứ |

#### `GET /appointments` — danh sách lịch của user hiện tại

Tự lọc theo role: `patient` thấy lịch mình đặt, `doctor` thấy lịch được đặt với mình.

**Query params (tuỳ chọn):** `status`, `from_date`, `to_date`.

**Response `200 OK`:** danh sách appointment.

#### `GET /appointments/{id}` — chi tiết 1 lịch

**Response `200 OK`:** appointment object đầy đủ.
**Mã lỗi:** `403` (không phải patient/doctor của lịch này) · `404`.

#### `PUT /appointments/{id}/status` — cập nhật trạng thái

**Request:**
```json
{ "status": "confirmed" }
```
hoặc khi huỷ:
```json
{ "status": "cancelled", "cancel_reason": "Bác sĩ bận đột xuất" }
```

**Quy tắc phân quyền theo chuyển trạng thái:**
| Chuyển từ → sang | Ai được phép |
|---|---|
| `pending → confirmed` | chỉ `doctor` |
| `pending/confirmed → cancelled` | `patient` hoặc `doctor` (của chính lịch đó) |
| `confirmed → completed` | chỉ `doctor` |

**Mã lỗi:** `400` (chuyển trạng thái không hợp lệ, vd `completed → confirmed`) · `403` (không đúng vai trò/không phải chủ lịch) · `404`.

#### `DELETE /appointments/{id}` — huỷ lịch (chỉ khi còn `pending`)

**Response `204 No Content`.**
**Mã lỗi:** `400` (lịch đã `confirmed`/`completed` — phải dùng `PUT .../status` với `cancelled` kèm lý do thay vì xoá) · `403` · `404`.

> Phân biệt `DELETE` và `PUT .../status = cancelled`: `DELETE` dùng cho lịch **chưa ai xác nhận** (patient đặt nhầm, xoá luôn); `PUT status=cancelled` dùng khi **đã confirmed** (cần giữ lại lịch sử + lý do huỷ, không xoá khỏi CSDL).

### 8.4. Sequence Diagram

```
Patient đặt lịch (có link chat session):
Client(Patient) → api/appointment.py → appointment_service.create()
                                          ├─ (nếu có chat_session_id) chat_repository.get_session()
                                          │        → kiểm tra thuộc đúng patient, lấy twin_id
                                          ├─ appointment_repository.create(twin_id=..., status=pending)
                                          │        ↓ PostgreSQL (INSERT)
                                          └─ notification_manager.send_to_user(doctor_id, event)
                                                     ↓
                                          websocket/appointment_socket.py
                                                     ↓ (nếu doctor đang online)
                                          Client(Doctor) ◄── {"event": "new_appointment", ...}

Client(Patient) ◄── 201 {appointment} ◄──┘


Doctor xác nhận:
Client(Doctor) → api/appointment.py → appointment_service.update_status(confirmed)
                                          ├─ kiểm tra quyền + state machine hợp lệ
                                          ├─ appointment_repository.update_status()
                                          │        ↓ PostgreSQL (UPDATE)
                                          └─ notification_manager.send_to_user(patient_id, event)
                                                     ↓
                                          Client(Patient) ◄── {"event": "appointment_confirmed", ...}

Client(Doctor) ◄── 200 {appointment} ◄──┘
```

### 8.5. Kiến trúc Service → Repository → Database + WebSocket

```
api/appointment.py
    ↓ gọi
services/appointment_service.py   (kiểm tra state machine, phân quyền theo role, resolve twin_id từ chat_session_id)
    ├─ gọi repositories/appointment_repository.py → models/appointment.py → PostgreSQL
    ├─ gọi repositories/chat_repository.py (đã có từ Sprint 3) → tra chat_session
    └─ gọi websocket/manager.py → đẩy realtime tới client đang connect
```

**`websocket/manager.py`** — quản lý kết nối theo `user_id`:

```python
from fastapi import WebSocket

class ConnectionManager:
    def __init__(self):
        self.active_connections: dict[str, list[WebSocket]] = {}

    async def connect(self, user_id: str, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.setdefault(user_id, []).append(websocket)

    def disconnect(self, user_id: str, websocket: WebSocket):
        if user_id in self.active_connections:
            self.active_connections[user_id].remove(websocket)
            if not self.active_connections[user_id]:
                del self.active_connections[user_id]

    async def send_to_user(self, user_id: str, message: dict):
        for ws in self.active_connections.get(user_id, []):
            await ws.send_json(message)

manager = ConnectionManager()
```

**`websocket/appointment_socket.py`** — endpoint WebSocket, xác thực bằng token qua query param:

```python
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query
from app.websocket.manager import manager
from app.core.security import decode_access_token

router = APIRouter()

@router.websocket("/ws/appointments")
async def appointment_ws(websocket: WebSocket, token: str = Query(...)):
    try:
        payload = decode_access_token(token)
        user_id = payload["sub"]
    except Exception:
        await websocket.close(code=4401)
        return

    await manager.connect(user_id, websocket)
    try:
        while True:
            await websocket.receive_text()  # giữ kết nối sống, không cần xử lý input
    except WebSocketDisconnect:
        manager.disconnect(user_id, websocket)
```

Đăng ký trong `main.py`: `app.include_router(appointment_socket.router)`.

### 8.6. Code ví dụ

**`schemas/appointment.py`**
```python
from pydantic import BaseModel
from datetime import datetime
from uuid import UUID

class AppointmentCreate(BaseModel):
    doctor_id: UUID
    chat_session_id: UUID | None = None
    scheduled_at: datetime
    duration_minutes: int = 30
    reason: str | None = None

class AppointmentStatusUpdate(BaseModel):
    status: str
    cancel_reason: str | None = None

class AppointmentOut(BaseModel):
    id: UUID
    patient_id: UUID
    doctor_id: UUID
    twin_id: UUID | None
    chat_session_id: UUID | None
    scheduled_at: datetime
    duration_minutes: int
    reason: str | None
    status: str
    payment_status: str
    cancel_reason: str | None
    created_at: datetime

    class Config:
        from_attributes = True
```

**`repositories/appointment_repository.py`**
```python
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.appointment import Appointment

class AppointmentRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create(self, **kwargs) -> Appointment:
        appt = Appointment(**kwargs)
        self.db.add(appt)
        await self.db.commit()
        await self.db.refresh(appt)
        return appt

    async def get_by_id(self, appointment_id) -> Appointment | None:
        result = await self.db.execute(select(Appointment).where(Appointment.id == appointment_id))
        return result.scalar_one_or_none()

    async def list_for_user(self, user_id, role: str) -> list[Appointment]:
        column = Appointment.patient_id if role == "patient" else Appointment.doctor_id
        result = await self.db.execute(select(Appointment).where(column == user_id))
        return result.scalars().all()

    async def update_status(self, appt: Appointment, status: str, cancel_reason: str | None = None) -> Appointment:
        appt.status = status
        if cancel_reason:
            appt.cancel_reason = cancel_reason
        await self.db.commit()
        await self.db.refresh(appt)
        return appt

    async def delete(self, appt: Appointment):
        await self.db.delete(appt)
        await self.db.commit()

    async def get_upcoming(self, patient_id, limit: int = 5) -> list[Appointment]:
        """Dùng cho patient_service.get_dashboard() ở Sprint 2."""
        from datetime import datetime
        result = await self.db.execute(
            select(Appointment)
            .where(Appointment.patient_id == patient_id,
                   Appointment.scheduled_at >= datetime.utcnow(),
                   Appointment.status.in_(["pending", "confirmed"]))
            .order_by(Appointment.scheduled_at)
            .limit(limit)
        )
        return result.scalars().all()
```

**`services/appointment_service.py`**
```python
from fastapi import HTTPException, status
from app.repositories.appointment_repository import AppointmentRepository
from app.websocket.manager import manager

VALID_TRANSITIONS = {
    "pending": {"confirmed", "cancelled"},
    "confirmed": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}

class AppointmentService:
    def __init__(self, repo: AppointmentRepository, chat_repo=None):
        self.repo = repo
        self.chat_repo = chat_repo  # ChatRepository từ Sprint 3, dùng để tra twin_id theo chat_session_id

    async def create(self, patient_id, data: dict):
        chat_session_id = data.get("chat_session_id")
        twin_id = None
        if chat_session_id and self.chat_repo:
            session = await self.chat_repo.get_session(chat_session_id)
            if not session or session.patient_id != patient_id:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Chat session not found")
            twin_id = session.twin_id

        appt = await self.repo.create(patient_id=patient_id, twin_id=twin_id, **data)
        await manager.send_to_user(str(appt.doctor_id), {
            "event": "new_appointment", "appointment_id": str(appt.id)
        })
        return appt

    async def get_owned(self, appointment_id, current_user):
        appt = await self.repo.get_by_id(appointment_id)
        if not appt:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found")
        if current_user.id not in (appt.patient_id, appt.doctor_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        return appt

    async def update_status(self, appointment_id, current_user, new_status: str, cancel_reason: str | None):
        appt = await self.get_owned(appointment_id, current_user)

        if new_status not in VALID_TRANSITIONS.get(appt.status.value, set()):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Cannot move from {appt.status.value} to {new_status}")

        if new_status in ("confirmed", "completed") and current_user.role.value != "doctor":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only doctor can perform this action")

        updated = await self.repo.update_status(appt, new_status, cancel_reason)

        notify_target = appt.patient_id if current_user.role.value == "doctor" else appt.doctor_id
        await manager.send_to_user(str(notify_target), {
            "event": f"appointment_{new_status}", "appointment_id": str(appt.id)
        })
        return updated

    async def delete(self, appointment_id, current_user):
        appt = await self.get_owned(appointment_id, current_user)
        if appt.status.value != "pending":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only pending appointments can be deleted")
        await self.repo.delete(appt)
```

**`api/appointment.py`**
```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.chat_repository import ChatRepository
from app.services.appointment_service import AppointmentService
from app.schemas.appointment import AppointmentCreate, AppointmentStatusUpdate, AppointmentOut

router = APIRouter(prefix="/appointments", tags=["Appointment"])

def get_appointment_service(db: AsyncSession = Depends(get_db)) -> AppointmentService:
    return AppointmentService(AppointmentRepository(db), ChatRepository(db))

@router.post("", response_model=AppointmentOut, status_code=201)
async def create_appointment(payload: AppointmentCreate,
                              current_user = Depends(get_current_user),
                              service: AppointmentService = Depends(get_appointment_service)):
    return await service.create(current_user.id, payload.model_dump())

@router.get("", response_model=list[AppointmentOut])
async def list_appointments(current_user = Depends(get_current_user),
                             service: AppointmentService = Depends(get_appointment_service)):
    return await service.repo.list_for_user(current_user.id, current_user.role.value)

@router.get("/{appointment_id}", response_model=AppointmentOut)
async def get_appointment(appointment_id, current_user = Depends(get_current_user),
                           service: AppointmentService = Depends(get_appointment_service)):
    return await service.get_owned(appointment_id, current_user)

@router.put("/{appointment_id}/status", response_model=AppointmentOut)
async def update_status(appointment_id, payload: AppointmentStatusUpdate,
                         current_user = Depends(get_current_user),
                         service: AppointmentService = Depends(get_appointment_service)):
    return await service.update_status(appointment_id, current_user, payload.status, payload.cancel_reason)

@router.delete("/{appointment_id}", status_code=204)
async def delete_appointment(appointment_id, current_user = Depends(get_current_user),
                              service: AppointmentService = Depends(get_appointment_service)):
    await service.delete(appointment_id, current_user)
```

Đăng ký router trong `main.py`:
```python
from app.api import appointment
app.include_router(appointment.router, prefix=settings.API_V1_PREFIX)
```

### 8.7. Kiểm thử

**Swagger** (đủ cho phần REST API):
1. Đăng nhập bằng tài khoản `patient` → `POST /appointments` với `doctor_id` hợp lệ → kỳ vọng `201`, `status: pending`.
2. Đăng nhập bằng `doctor` tương ứng → `GET /appointments` → thấy lịch vừa được đặt.
3. `PUT /appointments/{id}/status` với `{"status": "confirmed"}` bằng tài khoản `doctor` → `200`.
4. Thử `PUT .../status` với `{"status": "confirmed"}` lần nữa (đã confirmed rồi) → kỳ vọng `400` (state machine chặn).
5. Đăng nhập bằng `patient` khác, gọi `GET /appointments/{id}` của người khác → kỳ vọng `403`.
6. `POST /appointments` kèm `chat_session_id` hợp lệ (đã tạo ở Sprint 3) → kiểm tra `twin_id` trong response được tự động gán đúng theo twin của session đó.
7. Thử xoá 1 `doctor` (bằng script/SQL) đang có appointment → kỳ vọng lỗi từ CSDL (`ON DELETE RESTRICT` chặn) — xác nhận đúng ý đồ "không cho xoá bác sĩ còn lịch hẹn".

**WebSocket** (dùng Postman WebSocket request hoặc thư viện `websocat`):
```bash
websocat "ws://localhost:8000/ws/appointments?token=<doctor_access_token>"
```
Mở kết nối này cho tài khoản `doctor`, sau đó ở tab khác thực hiện bước 1 (patient đặt lịch) → kỳ vọng thấy `{"event": "new_appointment", ...}` xuất hiện ngay trên kết nối WebSocket của doctor.

### 8.8. Checklist hoàn thành Sprint 5

- [ ] Migration tạo `appointments` thành công, đúng các cột & FK trỏ đúng `patients`/`doctors`/`doctor_digital_twins`/`chat_sessions`.
- [ ] `POST /appointments` tạo lịch `pending`, bắn WebSocket tới đúng `doctor_id`.
- [ ] `POST /appointments` với `chat_session_id` tự động gán đúng `twin_id` (tra qua `chat_repository.get_session()`).
- [ ] State machine chặn đúng các chuyển trạng thái không hợp lệ (`400`).
- [ ] Phân quyền đúng: chỉ `doctor` được `confirm`/`complete`; cả hai bên được `cancel`.
- [ ] `GET /appointments` lọc đúng theo role đang đăng nhập.
- [ ] WebSocket đẩy thông báo real-time khi trạng thái đổi, test bằng `websocat`/Postman WS thành công.
- [ ] Thử xoá `doctor`/`patient` đang có appointment → bị CSDL chặn (`ON DELETE RESTRICT`).
- [ ] (Việc còn nợ) Cập nhật lại `patient_service.get_dashboard()` ở Sprint 2 để dùng `appointment_repository.get_upcoming()` thật thay vì stub.

---
## 9. Sprint 6 — Doctor

### 9.1. Mục tiêu
Bác sĩ xem lịch làm việc, xem hồ sơ/bệnh án bệnh nhân (kể cả kết quả AI đã phân tích ở Sprint 3/4), và nhập chẩn đoán chính thức. Đồng thời bổ sung **API duyệt bác sĩ cho admin** — trả nợ kỹ thuật đã ghi ở cuối tài liệu (trước Sprint này phải sửa `approval_status` bằng SQL tay).

### 9.2. Thiết kế CSDL
Không tạo bảng mới — dùng lại `doctors`, `appointments`, `medical_records`, `admins`, `admin_audit_logs` đã có sẵn trong `database-schema-v2.sql`. Sprint này là nơi **đầu tiên thực sự ghi dữ liệu** vào `medical_records.doctor_diagnosis`/`prescription` và `admin_audit_logs`.

```python
# app/models/admin.py  (chưa có model trước đó — bổ sung ở Sprint này)
from sqlalchemy import Column, String, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class Admin(Base):
    __tablename__ = "admins"

    admin_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    full_name = Column(String(255), nullable=False)
    department = Column(String(100), nullable=True)
    phone_number = Column(String(20), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
```

```python
# app/models/admin_audit_log.py
import uuid
from sqlalchemy import Column, String, Text, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class AdminAuditLog(Base):
    __tablename__ = "admin_audit_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    admin_id = Column(UUID(as_uuid=True), ForeignKey("admins.admin_id", ondelete="CASCADE"), nullable=False, index=True)
    action = Column(String(100), nullable=False)
    target_table = Column(String(100), nullable=True)
    target_id = Column(UUID(as_uuid=True), nullable=True)
    description = Column(Text, nullable=True)
    ip_address = Column(String(45), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
```

Không cần migration mới (bảng đã tồn tại từ `database-schema-v2.sql`) — chỉ cần chắc chắn 2 model trên có trong `app/models/__init__.py` để Alembic autogenerate không báo "bảng lạ" ở lần chạy tiếp theo.

### 9.3. Thiết kế API chi tiết

Nhóm 1 — dành cho **doctor** (yêu cầu `Authorization`, role `doctor`, `approval_status = approved`):

#### `GET /doctor/dashboard`

**Response `200 OK`:**
```json
{
  "today_appointments": 5,
  "in_progress": 1,
  "completed_today": 2,
  "pending_patients": 2
}
```
- `today_appointments`: tổng lịch hẹn có `scheduled_at` trong ngày hôm nay (mọi status).
- `in_progress`: `status = confirmed` và `scheduled_at` đã tới nhưng chưa `completed`.
- `completed_today`: `status = completed`, hoàn thành trong hôm nay.
- `pending_patients`: `status = pending` (bệnh nhân đang chờ bác sĩ xác nhận).

#### `GET /doctor/appointments`

**Query params (tuỳ chọn):** `status`, `date` (mặc định hôm nay nếu không truyền).

**Response `200 OK`:** danh sách appointment (cùng schema `AppointmentOut` từ Sprint 5) — thực chất gọi lại `appointment_repository.list_for_user(doctor_id, role="doctor")` đã có sẵn, chỉ thêm bộ lọc theo ngày cho tiện UI lịch làm việc bác sĩ.

#### `GET /doctor/patient/{id}`

Xem hồ sơ 1 bệnh nhân — **chỉ khi** bác sĩ đã/đang có ít nhất 1 appointment với bệnh nhân đó (không cho xem hồ sơ bệnh nhân bất kỳ).

**Response `200 OK`:**
```json
{
  "patient": {
    "patient_id": "b3f1c2...-uuid",
    "full_name": "Nguyen Van A",
    "date_of_birth": "1995-06-20",
    "gender": "male",
    "blood_type": "O+",
    "medical_history": "Dị ứng penicillin"
  },
  "medical_records": [
    {
      "id": "m1a2...-uuid",
      "ai_diagnosis_text": "...",
      "doctor_diagnosis": null,
      "created_at": "2026-07-20T10:00:00"
    }
  ],
  "appointment_history": [
    { "id": "a1...-uuid", "scheduled_at": "2026-07-25T09:00:00", "status": "confirmed" }
  ]
}
```

**Mã lỗi:** `403` (bác sĩ chưa từng có appointment với bệnh nhân này) · `404` (không tồn tại `patient_id`).

#### `POST /doctor/diagnose`

**Request:**
```json
{
  "appointment_id": "a1...-uuid",
  "diagnosis": "Viêm họng cấp do virus, khuyến nghị nghỉ ngơi, uống nhiều nước, tái khám nếu sốt trên 3 ngày",
  "prescription": "Hydrocortisone 1% bôi 2 lần/ngày x 7 ngày"
}
```

**Response `200 OK`:** `medical_record` đã cập nhật (`doctor_diagnosis`, `prescription` không còn `null`), và `appointment.status` chuyển sang `completed`.

**Mã lỗi:**
| Code | Trường hợp |
|---|---|
| `403` | `appointment.doctor_id` không phải bác sĩ hiện tại |
| `400` | `appointment.status != "confirmed"` (chưa xác nhận hoặc đã hoàn thành/huỷ — dùng lại state machine Sprint 5) |
| `404` | `appointment_id` không tồn tại |

Nhóm 2 — dành cho **admin** (bổ sung để trả nợ kỹ thuật):

#### `PUT /admin/doctors/{id}/approve`

**Quyền:** role `admin`/`super_admin`.

**Response `200 OK`:** `doctor` với `approval_status = "approved"`. Đồng thời ghi 1 dòng vào `admin_audit_logs` (`action = "APPROVE_DOCTOR"`).

**Mã lỗi:** `404` (`doctor_id` không tồn tại) · `400` (đã `approved` rồi).

### 9.4. Sequence Diagram

```
Bác sĩ nhập chẩn đoán:
Client(Doctor) → api/doctor.py → doctor_service.diagnose(doctor_id, appointment_id, diagnosis, prescription)
                                    ├─ appointment_repository.get_by_id() ── kiểm tra thuộc doctor, status=confirmed
                                    ├─ medical_record_repository.get_by_appointment_id()
                                    │        │
                                    │        ├─ nếu CÓ (đã tạo từ Sprint 4 qua AI) → update doctor_diagnosis/prescription
                                    │        └─ nếu KHÔNG có (khám trực tiếp, không qua AI) → tạo mới medical_record
                                    ├─ appointment_repository.update_status(completed)
                                    └─ notification_manager.send_to_user(patient_id, event="diagnosis_ready")
Client(Doctor) ◄── 200 {medical_record} ◄──┘

Admin duyệt bác sĩ:
Client(Admin) → api/admin.py → admin_service.approve_doctor(admin_id, doctor_id)
                                    ├─ doctor_repository.update(approval_status=approved)
                                    └─ admin_repository.log_action(admin_id, "APPROVE_DOCTOR", target_id=doctor_id)
Client(Admin) ◄── 200 {doctor} ◄──┘
```

### 9.5. Kiến trúc Service → Repository → Database

```
api/doctor.py                              api/admin.py
    ↓                                            ↓
services/doctor_service.py                 services/admin_service.py
    ├─ appointment_repository.py                ├─ doctor_repository.py
    ├─ patient_repository.py                    └─ admin_repository.py (audit log)
    └─ medical_record_repository.py
```

### 9.6. Code ví dụ

**`schemas/doctor.py`**
```python
from pydantic import BaseModel
from uuid import UUID
from datetime import datetime

class DoctorDashboardOut(BaseModel):
    today_appointments: int
    in_progress: int
    completed_today: int
    pending_patients: int

class PatientSummaryOut(BaseModel):
    patient_id: UUID
    full_name: str
    date_of_birth: str | None
    gender: str | None
    blood_type: str | None
    medical_history: str | None

class MedicalRecordSummaryOut(BaseModel):
    id: UUID
    ai_diagnosis_text: str | None
    doctor_diagnosis: str | None
    created_at: datetime

class PatientDetailOut(BaseModel):
    patient: PatientSummaryOut
    medical_records: list[MedicalRecordSummaryOut]
    appointment_history: list[dict]

class DiagnoseRequest(BaseModel):
    appointment_id: UUID
    diagnosis: str
    prescription: str | None = None
```

**`repositories/medical_record_repository.py`** (mở rộng thêm so với Sprint 4)
```python
from sqlalchemy import select
from app.models.medical_record import MedicalRecord

class MedicalRecordRepository:
    def __init__(self, db):
        self.db = db

    async def create(self, **kwargs) -> MedicalRecord:
        record = MedicalRecord(**kwargs)
        self.db.add(record)
        await self.db.commit()
        await self.db.refresh(record)
        return record

    async def get_by_appointment_id(self, appointment_id) -> MedicalRecord | None:
        result = await self.db.execute(select(MedicalRecord).where(MedicalRecord.appointment_id == appointment_id))
        return result.scalar_one_or_none()

    async def list_by_patient(self, patient_id) -> list[MedicalRecord]:
        result = await self.db.execute(
            select(MedicalRecord).where(MedicalRecord.patient_id == patient_id).order_by(MedicalRecord.created_at.desc())
        )
        return result.scalars().all()

    async def update(self, record: MedicalRecord, data: dict) -> MedicalRecord:
        for k, v in data.items():
            if v is not None:
                setattr(record, k, v)
        await self.db.commit()
        await self.db.refresh(record)
        return record
```

**`repositories/appointment_repository.py`** — mở rộng thêm 3 hàm cho Sprint 6 (bổ sung vào class `AppointmentRepository` đã viết ở Sprint 5, không tạo file mới)

```python
from sqlalchemy import select, func as sa_func
from datetime import datetime, date
from app.models.appointment import Appointment

class AppointmentRepository:
    # ... create(), get_by_id(), list_for_user(), update_status(), delete(), get_upcoming()
    # đã viết đầy đủ ở Sprint 5 — đây là 3 hàm bổ sung riêng cho Sprint 6

    async def get_doctor_dashboard_stats(self, doctor_id) -> dict:
        today = date.today()
        base = select(Appointment).where(Appointment.doctor_id == doctor_id)

        today_result = await self.db.execute(
            base.where(sa_func.date(Appointment.scheduled_at) == today)
        )
        today_appointments = today_result.scalars().all()

        in_progress = sum(1 for a in today_appointments if a.status.value == "confirmed")
        completed_today = sum(1 for a in today_appointments if a.status.value == "completed")

        pending_result = await self.db.execute(
            base.where(Appointment.status == "pending")
        )
        pending_patients = len(pending_result.scalars().all())

        return {
            "today_appointments": len(today_appointments),
            "in_progress": in_progress,
            "completed_today": completed_today,
            "pending_patients": pending_patients,
        }

    async def exists_between(self, doctor_id, patient_id) -> bool:
        result = await self.db.execute(
            select(Appointment.id).where(
                Appointment.doctor_id == doctor_id, Appointment.patient_id == patient_id
            ).limit(1)
        )
        return result.scalar_one_or_none() is not None

    async def list_between(self, doctor_id, patient_id) -> list[Appointment]:
        result = await self.db.execute(
            select(Appointment)
            .where(Appointment.doctor_id == doctor_id, Appointment.patient_id == patient_id)
            .order_by(Appointment.scheduled_at.desc())
        )
        return result.scalars().all()
```

**`repositories/admin_repository.py`** — **mới**, dùng cho ghi/đọc `admin_audit_logs`

```python
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.admin_audit_log import AdminAuditLog

class AdminRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def log_action(self, admin_id, action: str, target_table: str | None = None,
                          target_id=None, description: str | None = None, ip_address: str | None = None):
        log = AdminAuditLog(
            admin_id=admin_id, action=action, target_table=target_table,
            target_id=target_id, description=description, ip_address=ip_address,
        )
        self.db.add(log)
        await self.db.commit()
        await self.db.refresh(log)
        return log

    async def list_logs(self, limit: int = 50) -> list[AdminAuditLog]:
        result = await self.db.execute(
            select(AdminAuditLog).order_by(AdminAuditLog.created_at.desc()).limit(limit)
        )
        return result.scalars().all()
```

**`services/doctor_service.py`**
```python
from fastapi import HTTPException, status
from app.websocket.manager import manager

class DoctorService:
    def __init__(self, appointment_repo, patient_repo, record_repo):
        self.appointment_repo = appointment_repo
        self.patient_repo = patient_repo
        self.record_repo = record_repo

    async def get_dashboard(self, doctor_id):
        return await self.appointment_repo.get_doctor_dashboard_stats(doctor_id)

    async def get_patient_detail(self, doctor_id, patient_id):
        has_relation = await self.appointment_repo.exists_between(doctor_id, patient_id)
        if not has_relation:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "No appointment history with this patient")
        patient = await self.patient_repo.get_by_id(patient_id)
        if not patient:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Patient not found")
        records = await self.record_repo.list_by_patient(patient_id)
        history = await self.appointment_repo.list_between(doctor_id, patient_id)
        return patient, records, history

    async def diagnose(self, doctor_id, appointment_id, diagnosis: str, prescription: str | None):
        appt = await self.appointment_repo.get_by_id(appointment_id)
        if not appt or appt.doctor_id != doctor_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        if appt.status.value != "confirmed":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Appointment must be confirmed before diagnosing")

        record = await self.record_repo.get_by_appointment_id(appointment_id)
        if record:
            record = await self.record_repo.update(record, {"doctor_diagnosis": diagnosis, "prescription": prescription})
        else:
            record = await self.record_repo.create(
                patient_id=appt.patient_id, doctor_id=doctor_id, appointment_id=appointment_id,
                chat_session_id=appt.chat_session_id,  # kế thừa từ appointment nếu có (Sprint 5)
                doctor_diagnosis=diagnosis, prescription=prescription,
            )

        await self.appointment_repo.update_status(appt, "completed")
        await manager.send_to_user(str(appt.patient_id), {"event": "diagnosis_ready", "appointment_id": str(appt.id)})
        return record
```

**`services/admin_service.py`**
```python
from fastapi import HTTPException, status

class AdminService:
    def __init__(self, doctor_repo, admin_repo):
        self.doctor_repo = doctor_repo
        self.admin_repo = admin_repo

    async def approve_doctor(self, admin_id, doctor_id):
        doctor = await self.doctor_repo.get_by_id(doctor_id)
        if not doctor:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Doctor not found")
        if doctor.approval_status.value == "approved":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Doctor already approved")

        updated = await self.doctor_repo.update(doctor, {"approval_status": "approved"})
        await self.admin_repo.log_action(
            admin_id, action="APPROVE_DOCTOR", target_table="doctors", target_id=doctor_id,
            description=f"Approved doctor {doctor.full_name}",
        )
        return updated
```

**`api/doctor.py`**
```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.models.user import UserRole
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.patient_repository import PatientRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.doctor_service import DoctorService
from app.schemas.doctor import DiagnoseRequest

router = APIRouter(prefix="/doctor", tags=["Doctor"])

def get_doctor_service(db: AsyncSession = Depends(get_db)) -> DoctorService:
    return DoctorService(
        AppointmentRepository(db), PatientRepository(db), MedicalRecordRepository(db)
    )

@router.get("/dashboard")
async def dashboard(current_user = Depends(require_role(UserRole.doctor)),
                     service: DoctorService = Depends(get_doctor_service)):
    return await service.get_dashboard(current_user.id)

@router.get("/patient/{patient_id}")
async def patient_detail(patient_id, current_user = Depends(require_role(UserRole.doctor)),
                          service: DoctorService = Depends(get_doctor_service)):
    patient, records, history = await service.get_patient_detail(current_user.id, patient_id)
    return {"patient": patient, "medical_records": records, "appointment_history": history}

@router.post("/diagnose")
async def diagnose(payload: DiagnoseRequest, current_user = Depends(require_role(UserRole.doctor)),
                    service: DoctorService = Depends(get_doctor_service)):
    return await service.diagnose(current_user.id, payload.appointment_id, payload.diagnosis, payload.prescription)
```

**`api/admin.py`**
```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import require_role
from app.models.user import UserRole
from app.repositories.doctor_repository import DoctorRepository
from app.repositories.admin_repository import AdminRepository
from app.services.admin_service import AdminService

router = APIRouter(prefix="/admin", tags=["Admin"])

def get_admin_service(db: AsyncSession = Depends(get_db)) -> AdminService:
    return AdminService(DoctorRepository(db), AdminRepository(db))

@router.put("/doctors/{doctor_id}/approve")
async def approve_doctor(doctor_id,
                          current_user = Depends(require_role(UserRole.admin, UserRole.super_admin)),
                          service: AdminService = Depends(get_admin_service)):
    return await service.approve_doctor(current_user.id, doctor_id)
```

> `require_role(...)` (viết ở Sprint 1) đã nhận nhiều role cùng lúc — nhớ kiểm tra lại chữ ký hàm cho phép `*roles` (đã đúng như code gốc ở Sprint 1, mục 3.6 phần `core/dependencies.py`).

### 9.7. Kiểm thử bằng Swagger

1. Đăng ký 1 doctor mới → `GET /doctor/dashboard` → kỳ vọng `403` (chưa `approved`, `require_role` chỉ chặn role, chưa chặn approval — cần thêm check trong service hoặc dependency riêng nếu muốn chặn sớm hơn; ở bản này chặn tại tầng `POST /doctors/me/twin` của Module Digital Twin, doctor vẫn xem được dashboard rỗng).
2. Dùng tài khoản `admin` (tạo bằng SQL seed) → `PUT /admin/doctors/{id}/approve` → `200`, kiểm tra `admin_audit_logs` có dòng mới.
3. Patient đặt lịch với doctor đó (Sprint 5), doctor xác nhận (`confirmed`).
4. `GET /doctor/patient/{id}` với patient chưa từng đặt lịch → `403`. Với patient đã đặt lịch → `200`.
5. `POST /doctor/diagnose` → `200`, kiểm tra `appointments.status = completed` và `medical_records.doctor_diagnosis` đã có giá trị.
6. Gọi lại `POST /doctor/diagnose` lần 2 cho cùng `appointment_id` → `400` (đã `completed`, không còn `confirmed`).

### 9.8. Checklist hoàn thành Sprint 6

- [ ] `GET /doctor/dashboard` trả đúng 4 số liệu theo đúng định nghĩa ở mục 9.3.
- [ ] `GET /doctor/patient/{id}` chặn đúng bác sĩ chưa từng khám bệnh nhân đó (`403`).
- [ ] `POST /doctor/diagnose` xử lý đúng cả 2 trường hợp: đã có `medical_record` từ AI (Sprint 4) và chưa có (khám trực tiếp).
- [ ] `appointment.status` tự chuyển `completed` sau khi chẩn đoán — đúng state machine đã định nghĩa ở Sprint 5.
- [ ] `PUT /admin/doctors/{id}/approve` hoạt động, ghi đúng `admin_audit_logs`.
- [ ] `AppointmentRepository.get_doctor_dashboard_stats()`, `exists_between()`, `list_between()` trả đúng dữ liệu (test riêng từng hàm hoặc qua API).
- [ ] `AdminRepository.log_action()` ghi đúng dòng `admin_audit_logs`; `list_logs()` sẵn sàng dùng cho `GET /admin/audit-logs` nếu làm sau này (chưa có route, xem "nợ kỹ thuật" cuối tài liệu).
- [ ] Bác sĩ `pending`/`rejected` không tạo được Digital Twin (đã có từ Module Digital Twin) và — tuỳ bạn quyết định — có thể cân nhắc chặn luôn việc nhận appointment mới nếu muốn chặt chẽ hơn.

---
## 10. Sprint 7 — Medical Record

### 10.1. Mục tiêu
Hoàn thiện Electronic Medical Record: bệnh nhân và bác sĩ tra cứu lại các hồ sơ bệnh án đã có (tạo từ AI ở Sprint 4, hoặc từ bác sĩ chẩn đoán ở Sprint 6), và bác sĩ chỉnh sửa lại chẩn đoán/đơn thuốc nếu cần (vd sửa lỗi chính tả, bổ sung thông tin sau khi có thêm kết quả xét nghiệm).

### 10.2. Thiết kế CSDL

Không tạo bảng mới — dùng lại `medical_records` đã có đầy đủ từ Sprint 4 (tạo bảng) và Sprint 6 (bác sĩ ghi `doctor_diagnosis`/`prescription`). Nhắc lại đầy đủ cấu trúc để tiện tra cứu khi code Sprint này:

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | UUID | PK |
| `patient_id` | UUID | FK → `patients.patient_id` |
| `doctor_id` | UUID | FK → `doctors.doctor_id` |
| `twin_id` | UUID | FK → `doctor_digital_twins.id`, nullable |
| `appointment_id` | UUID | FK → `appointments.id`, UNIQUE, nullable |
| `chat_session_id` | UUID | FK → `chat_sessions.id`, nullable |
| `ai_diagnosis_text` | Text | do AI sinh ra (Sprint 4) — **không cho sửa qua Sprint này**, chỉ đọc |
| `ai_result_metadata` | JSONB | do AI sinh ra — chỉ đọc |
| `doctor_diagnosis` | Text | bác sĩ ghi (Sprint 6) — **sửa được ở Sprint này** |
| `prescription` | Text | bác sĩ ghi — **sửa được ở Sprint này** |
| `deleted_at` | DateTime | soft delete — **quy ước quan trọng cho Sprint này:** mọi query đều phải lọc `deleted_at IS NULL`, không bao giờ xoá cứng dữ liệu y tế |

> ⚠️ **Quy tắc quan trọng:** `ai_diagnosis_text`/`ai_result_metadata` là kết quả AI đã sinh ra tại thời điểm phân tích — **không cho phép sửa** qua API (kể cả bác sĩ), để giữ tính toàn vẹn lịch sử ("AI đã nói gì tại thời điểm đó" phải bất biến). Nếu bác sĩ không đồng ý với AI, họ ghi ý kiến của mình vào `doctor_diagnosis` — đó là trường dành cho việc đó.

### 10.3. Thiết kế API chi tiết

#### `GET /medical-records`

**Quyền:** role `patient` hoặc `doctor` (tự lọc theo role, giống cách `GET /appointments` đã làm ở Sprint 5).

- `patient`: trả về các bệnh án của chính mình (`patient_id = current_user.id`).
- `doctor`: trả về các bệnh án mình đã/đang chẩn đoán (`doctor_id = current_user.id`).

**Query params (tuỳ chọn):** `from_date`, `to_date` (lọc theo `created_at`).

**Response `200 OK`:**
```json
[
  {
    "id": "m1a2...-uuid",
    "patient_id": "b3f1c2...-uuid",
    "doctor_id": "d1...-uuid",
    "ai_diagnosis_text": "Hình ảnh cho thấy dấu hiệu bất thường...",
    "doctor_diagnosis": "Viêm họng cấp do virus...",
    "created_at": "2026-07-20T10:00:00"
  }
]
```
(Danh sách chỉ trả tóm tắt — không có `ai_result_metadata` đầy đủ, xem chi tiết qua `GET /medical-records/{id}`.)

#### `GET /medical-records/{id}`

**Quyền:** chỉ `patient_id` hoặc `doctor_id` của đúng bệnh án đó mới xem được.

**Response `200 OK`:** đầy đủ mọi field, kể cả `ai_result_metadata` (JSON đầy đủ), `twin_id`, `appointment_id`, `chat_session_id`.

**Mã lỗi:** `403` (không phải chủ bệnh án) · `404` (không tồn tại, hoặc đã bị soft-delete).

#### `PUT /medical-records/{id}`

**Quyền:** chỉ `doctor_id` của đúng bệnh án đó (không cho bác sĩ khác sửa bệnh án không phải mình phụ trách; **patient không được sửa**).

**Request:**
```json
{
  "doctor_diagnosis": "Viêm họng cấp do virus, đã tái khám ngày 2, tiến triển tốt",
  "prescription": "Ngưng kháng sinh, tiếp tục súc họng nước muối"
}
```
(Chỉ nhận `doctor_diagnosis`/`prescription` — mọi field khác của `medical_records` **không** cho sửa qua endpoint này.)

**Response `200 OK`:** bệnh án đầy đủ sau khi cập nhật.

**Mã lỗi:** `403` (không phải role `doctor`, hoặc không phải bác sĩ phụ trách bệnh án này) · `404` (không tồn tại/đã xoá mềm) · `422` (cả 2 field đều rỗng — không có gì để sửa).

### 10.4. Sequence Diagram

```
Tra cứu danh sách + chi tiết:
Client → api/medical_record.py → medical_record_service.list_for_user(current_user)
                                      ↓
                                medical_record_repository.list_for_user(user_id, role)
                                      ↓ WHERE deleted_at IS NULL
Client ◄── 200 [MedicalRecordSummary] ◄──┘

Client → api/medical_record.py → medical_record_service.get_detail(record_id, current_user)
                                      ├─ medical_record_repository.get_by_id(record_id)
                                      └─ kiểm tra current_user.id ∈ {record.patient_id, record.doctor_id}
Client ◄── 200 {medical_record đầy đủ} ◄──┘

Bác sĩ sửa chẩn đoán:
Client(Doctor) → api/medical_record.py → medical_record_service.update(record_id, doctor_id, data)
                                              ├─ medical_record_repository.get_by_id(record_id)
                                              ├─ kiểm tra record.doctor_id == current_doctor_id
                                              └─ medical_record_repository.update(record, data)
                                                       ↓ PostgreSQL (UPDATE — chỉ doctor_diagnosis/prescription)
Client(Doctor) ◄── 200 {medical_record đã cập nhật} ◄──┘
```

### 10.5. Kiến trúc Service → Repository → Database

```
api/medical_record.py
    ↓ gọi
services/medical_record_service.py   (kiểm tra quyền sở hữu, chặn sửa field AI-only)
    ↓ gọi
repositories/medical_record_repository.py   (đã có create()/get_by_appointment_id()/list_by_patient()/update()
                                              từ Sprint 4 và Sprint 6 — Sprint này bổ sung thêm get_by_id(),
                                              list_by_doctor(), và sửa list_by_patient() để lọc deleted_at)
    ↓ dùng
models/medical_record.py → PostgreSQL
```

### 10.6. Code ví dụ

**`schemas/medical_record.py`**
```python
from pydantic import BaseModel, model_validator
from datetime import datetime
from uuid import UUID

class MedicalRecordSummaryOut(BaseModel):
    id: UUID
    patient_id: UUID
    doctor_id: UUID
    ai_diagnosis_text: str | None
    doctor_diagnosis: str | None
    created_at: datetime

    class Config:
        from_attributes = True

class MedicalRecordDetailOut(BaseModel):
    id: UUID
    patient_id: UUID
    doctor_id: UUID
    twin_id: UUID | None
    appointment_id: UUID | None
    chat_session_id: UUID | None
    ai_diagnosis_text: str | None
    ai_result_metadata: dict | None
    doctor_diagnosis: str | None
    prescription: str | None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

class MedicalRecordUpdate(BaseModel):
    doctor_diagnosis: str | None = None
    prescription: str | None = None

    @model_validator(mode="after")
    def at_least_one_field(self):
        if self.doctor_diagnosis is None and self.prescription is None:
            raise ValueError("At least one of doctor_diagnosis or prescription must be provided")
        return self
```

**`repositories/medical_record_repository.py`** — bổ sung thêm vào class đã viết ở Sprint 4/6

```python
from sqlalchemy import select
from app.models.medical_record import MedicalRecord

class MedicalRecordRepository:
    # ... create(), get_by_appointment_id(), update() đã viết ở Sprint 4/6 — giữ nguyên

    async def get_by_id(self, record_id) -> MedicalRecord | None:
        result = await self.db.execute(
            select(MedicalRecord).where(MedicalRecord.id == record_id, MedicalRecord.deleted_at.is_(None))
        )
        return result.scalar_one_or_none()

    async def list_by_patient(self, patient_id) -> list[MedicalRecord]:
        # Sửa lại so với Sprint 4/6: thêm điều kiện lọc deleted_at
        result = await self.db.execute(
            select(MedicalRecord)
            .where(MedicalRecord.patient_id == patient_id, MedicalRecord.deleted_at.is_(None))
            .order_by(MedicalRecord.created_at.desc())
        )
        return result.scalars().all()

    async def list_by_doctor(self, doctor_id) -> list[MedicalRecord]:
        result = await self.db.execute(
            select(MedicalRecord)
            .where(MedicalRecord.doctor_id == doctor_id, MedicalRecord.deleted_at.is_(None))
            .order_by(MedicalRecord.created_at.desc())
        )
        return result.scalars().all()
```

> ⚠️ `list_by_patient()` đã được **định nghĩa từ Sprint 4** nhưng **chưa lọc `deleted_at`** — bản trên đây là bản sửa đúng, ghi đè lại hàm cũ. Nếu bạn code tuần tự theo tài liệu, nhớ cập nhật lại hàm này khi tới Sprint 7 thay vì để 2 phiên bản khác nhau tồn tại song song.

**`services/medical_record_service.py`**
```python
from fastapi import HTTPException, status
from app.repositories.medical_record_repository import MedicalRecordRepository

class MedicalRecordService:
    def __init__(self, repo: MedicalRecordRepository):
        self.repo = repo

    async def list_for_user(self, current_user):
        if current_user.role.value == "patient":
            return await self.repo.list_by_patient(current_user.id)
        elif current_user.role.value == "doctor":
            return await self.repo.list_by_doctor(current_user.id)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only patient or doctor can list medical records")

    async def get_detail(self, record_id, current_user):
        record = await self.repo.get_by_id(record_id)
        if not record:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Medical record not found")
        if current_user.id not in (record.patient_id, record.doctor_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your medical record")
        return record

    async def update(self, record_id, current_user, data: dict):
        record = await self.repo.get_by_id(record_id)
        if not record:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Medical record not found")
        if current_user.role.value != "doctor" or record.doctor_id != current_user.id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the responsible doctor can edit this record")
        return await self.repo.update(record, data)
```

**`api/medical_record.py`**
```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.medical_record_service import MedicalRecordService
from app.schemas.medical_record import MedicalRecordSummaryOut, MedicalRecordDetailOut, MedicalRecordUpdate

router = APIRouter(prefix="/medical-records", tags=["Medical Record"])

def get_medical_record_service(db: AsyncSession = Depends(get_db)) -> MedicalRecordService:
    return MedicalRecordService(MedicalRecordRepository(db))

@router.get("", response_model=list[MedicalRecordSummaryOut])
async def list_medical_records(current_user = Depends(get_current_user),
                                service: MedicalRecordService = Depends(get_medical_record_service)):
    return await service.list_for_user(current_user)

@router.get("/{record_id}", response_model=MedicalRecordDetailOut)
async def get_medical_record(record_id, current_user = Depends(get_current_user),
                              service: MedicalRecordService = Depends(get_medical_record_service)):
    return await service.get_detail(record_id, current_user)

@router.put("/{record_id}", response_model=MedicalRecordDetailOut)
async def update_medical_record(record_id, payload: MedicalRecordUpdate,
                                 current_user = Depends(get_current_user),
                                 service: MedicalRecordService = Depends(get_medical_record_service)):
    return await service.update(record_id, current_user, payload.model_dump(exclude_unset=True))
```

Đăng ký router trong `main.py`:
```python
from app.api import medical_record
app.include_router(medical_record.router, prefix=settings.API_V1_PREFIX)
```

### 10.7. Kiểm thử bằng Swagger

1. Đăng nhập `patient` đã có bệnh án (từ Sprint 4/6) → `GET /medical-records` → thấy đúng danh sách của mình.
2. `GET /medical-records/{id}` → `200`, thấy đầy đủ `ai_result_metadata`.
3. Đăng nhập `patient` khác → `GET /medical-records/{id}` của người kia → `403`.
4. Đăng nhập `doctor` phụ trách → `PUT /medical-records/{id}` sửa `prescription` → `200`, kiểm tra `ai_diagnosis_text` **không đổi** (chỉ `prescription` đổi).
5. Đăng nhập `doctor` khác (không phụ trách bệnh án này) → `PUT /medical-records/{id}` → `403`.
6. Patient thử gọi `PUT /medical-records/{id}` → `403` (không phải doctor).
7. Gửi `PUT` với body rỗng `{}` → `422` (validator `at_least_one_field` chặn).

### 10.8. Checklist hoàn thành Sprint 7

- [ ] `GET /medical-records` lọc đúng theo role (patient thấy bệnh án của mình, doctor thấy bệnh án mình phụ trách).
- [ ] `GET /medical-records/{id}` chặn đúng người không liên quan (`403`).
- [ ] `PUT /medical-records/{id}` chỉ cho đúng bác sĩ phụ trách sửa, và chỉ sửa được `doctor_diagnosis`/`prescription` — không đụng được `ai_diagnosis_text`/`ai_result_metadata`.
- [ ] Toàn bộ query (`list_by_patient`, `list_by_doctor`, `get_by_id`) đều lọc `deleted_at IS NULL` — đã sửa lại `list_by_patient()` so với bản viết vội ở Sprint 4.
- [ ] Validator chặn `PUT` với body rỗng (`422`).

---
## 11. Sprint 8 — Video Call

### 11.1. Mục tiêu
Bệnh nhân và bác sĩ gọi video trực tiếp cho 1 lịch hẹn đã `confirmed`, dùng LiveKit (self-hosted) làm SFU server. Backend chịu trách nhiệm: tạo phòng, cấp token truy cập (không cho frontend tự sinh token — bảo mật), và ghi lại lịch sử cuộc gọi.

### 11.2. Thiết kế CSDL — bảng `video_call_logs`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK | |
| `appointment_id` | UUID | FK → `appointments.id`, NOT NULL | **không** UNIQUE — 1 appointment có thể có nhiều dòng log nếu gọi lại nhiều lần (rớt mạng, gọi lại...) |
| `room_id` | String(255) | NOT NULL | tên phòng LiveKit, quy ước `appointment-{appointment_id}` |
| `status` | Enum(`completed`,`missed`,`rejected`) | NULL | **quan trọng:** để `NULL` trong lúc cuộc gọi đang diễn ra, chỉ set giá trị khi cuộc gọi **kết thúc** — cột này lưu *kết quả cuối*, không phải trạng thái real-time |
| `started_at` | DateTime | NULL | set khi người đầu tiên join |
| `ended_at` | DateTime | NULL | set khi gọi `POST /video/end` |
| `duration_seconds` | Integer | NULL | tính = `ended_at - started_at` |
| `created_at` | DateTime | default `now()` | |

> **Quy ước xác định cuộc gọi đang diễn ra:** `started_at IS NOT NULL AND ended_at IS NULL` — không dựa vào cột `status` (vì cột đó chỉ có 3 giá trị kết thúc, không có giá trị "đang gọi").

Migration:
```bash
alembic revision --autogenerate -m "create video_call_logs table"
alembic upgrade head
```

```python
# app/models/video_call_log.py
import uuid, enum
from sqlalchemy import Column, String, Integer, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class VideoCallStatus(str, enum.Enum):
    completed = "completed"
    missed = "missed"
    rejected = "rejected"

class VideoCallLog(Base):
    __tablename__ = "video_call_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    appointment_id = Column(UUID(as_uuid=True), ForeignKey("appointments.id"), nullable=False, index=True)
    room_id = Column(String(255), nullable=False)
    status = Column(Enum(VideoCallStatus), nullable=True)  # NULL = đang diễn ra
    started_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    duration_seconds = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
```

### 11.3. Cấu hình `.env` bổ sung (LiveKit)

```env
# Sprint 8 - LiveKit
LIVEKIT_URL=ws://livekit:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=devsecret_doi_thanh_chuoi_dai_it_nhat_32_ky_tu
```

Thêm service `livekit` vào `docker-compose.yml` (chạy chế độ dev, đủ cho local/demo khóa luận — production cần cấu hình TURN/TLS đầy đủ hơn):
```yaml
  livekit:
    image: livekit/livekit-server:latest
    command: --dev --bind 0.0.0.0
    environment:
      LIVEKIT_KEYS: "${LIVEKIT_API_KEY}: ${LIVEKIT_API_SECRET}"
    ports:
      - "7880:7880"       # HTTP/WebSocket signaling
      - "7881:7881"       # RTC TCP fallback
      - "50000-50100:50000-50100/udp"   # RTP media
```

Cài SDK:
```bash
pip install livekit-api
```

### 11.4. Thiết kế API chi tiết

Tất cả API yêu cầu `Authorization: Bearer <token>`; quyền: `patient_id` hoặc `doctor_id` của đúng appointment đó.

#### `GET /video/room/{appointment_id}` — xem trạng thái phòng (không tạo token)

**Response `200 OK`:**
```json
{
  "room_name": "appointment-a1a2...-uuid",
  "call_state": "not_started",
  "started_at": null,
  "ended_at": null
}
```
`call_state` ∈ `not_started` | `ongoing` | `ended`. Dùng để frontend hiển thị đúng nút ("Tham gia cuộc gọi" / "Đang diễn ra" / "Đã kết thúc").

**Mã lỗi:** `403` (không phải patient/doctor của appointment) · `404` (appointment không tồn tại).

#### `POST /video/join`

**Request:**
```json
{ "appointment_id": "a1a2...-uuid" }
```

**Response `200 OK`:**
```json
{
  "room_name": "appointment-a1a2...-uuid",
  "livekit_url": "ws://localhost:7880",
  "token": "eyJhbGciOi..."
}
```
Frontend dùng `livekit_url` + `token` để kết nối trực tiếp tới LiveKit qua LiveKit Client SDK (JS/Flutter) — **không đi qua backend** cho phần media, backend chỉ cấp "vé vào cửa".

**Mã lỗi:**
| Code | Trường hợp |
|---|---|
| `403` | không phải patient/doctor của appointment |
| `400` | `appointment.status != "confirmed"` (chưa xác nhận, đã huỷ, hoặc đã hoàn thành) |
| `404` | appointment không tồn tại |
| `502` | LiveKit server không phản hồi |

#### `POST /video/end`

**Request:**
```json
{ "appointment_id": "a1a2...-uuid" }
```

**Response `200 OK`:**
```json
{
  "room_name": "appointment-a1a2...-uuid",
  "status": "completed",
  "started_at": "2026-08-01T09:00:00",
  "ended_at": "2026-08-01T09:22:30",
  "duration_seconds": 1350
}
```

**Mã lỗi:** `403` · `404` · `400` (không có cuộc gọi nào đang diễn ra cho appointment này).

### 11.5. Sequence Diagram

```
Tham gia cuộc gọi (người đầu tiên join):
Client → api/video.py → video_service.join(appointment_id, current_user)
                             ├─ appointment_repository.get_by_id() ── kiểm tra quyền + status=confirmed
                             ├─ video_call_repository.get_ongoing(appointment_id) ── chưa có log nào đang mở
                             ├─ livekit_client.ensure_room(room_name)         → LiveKit (tạo phòng nếu chưa có)
                             ├─ video_call_repository.create(appointment_id, room_id, started_at=now())
                             └─ livekit_client.generate_token(room_name, user_id)
Client ◄── 200 {room_name, livekit_url, token} ◄──┘

Người thứ hai join (phòng đã tồn tại):
Client → api/video.py → video_service.join(appointment_id, current_user)
                             ├─ video_call_repository.get_ongoing(appointment_id) ── ĐÃ có log đang mở
                             │        (không tạo log mới, không tạo lại phòng)
                             └─ livekit_client.generate_token(room_name, user_id)
Client ◄── 200 {room_name, livekit_url, token} ◄──┘

Kết thúc cuộc gọi:
Client → api/video.py → video_service.end(appointment_id, current_user)
                             ├─ video_call_repository.get_ongoing(appointment_id)
                             └─ video_call_repository.end_call(log, status="completed", ended_at=now())
                                      ↓ PostgreSQL (UPDATE — set status, ended_at, duration_seconds)
Client ◄── 200 {call summary} ◄──┘
```

### 11.6. Kiến trúc Service → Repository → Database

```
api/video.py
    ↓ gọi
services/video_service.py   (kiểm tra quyền, kiểm tra state của appointment, điều phối LiveKit + DB)
    ├─ repositories/appointment_repository.py (đã có từ Sprint 5)
    ├─ repositories/video_call_repository.py  → models/video_call_log.py → PostgreSQL
    └─ utils/livekit_client.py                → LiveKit Server (HTTP/gRPC, ngoài PostgreSQL)
```

### 11.7. Code ví dụ

**`utils/livekit_client.py`**
```python
from livekit import api
from app.core.config import settings

def _room_service() -> api.RoomServiceClient:
    return api.RoomServiceClient(
        settings.LIVEKIT_URL.replace("ws://", "http://").replace("wss://", "https://"),
        settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET,
    )

async def ensure_room(room_name: str):
    """Tạo phòng nếu chưa có — idempotent, LiveKit tự bỏ qua nếu đã tồn tại."""
    async with _room_service() as svc:
        await svc.create_room(api.CreateRoomRequest(name=room_name))

def generate_token(room_name: str, identity: str, display_name: str) -> str:
    token = (
        api.AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)
        .with_identity(identity)
        .with_name(display_name)
        .with_grants(api.VideoGrants(room_join=True, room=room_name))
    )
    return token.to_jwt()

async def close_room(room_name: str):
    async with _room_service() as svc:
        await svc.delete_room(api.DeleteRoomRequest(room=room_name))
```

**`repositories/video_call_repository.py`**
```python
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.video_call_log import VideoCallLog

class VideoCallRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_ongoing(self, appointment_id) -> VideoCallLog | None:
        result = await self.db.execute(
            select(VideoCallLog).where(
                VideoCallLog.appointment_id == appointment_id,
                VideoCallLog.started_at.is_not(None),
                VideoCallLog.ended_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def get_latest(self, appointment_id) -> VideoCallLog | None:
        result = await self.db.execute(
            select(VideoCallLog)
            .where(VideoCallLog.appointment_id == appointment_id)
            .order_by(VideoCallLog.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def create(self, appointment_id, room_id: str, started_at) -> VideoCallLog:
        log = VideoCallLog(appointment_id=appointment_id, room_id=room_id, started_at=started_at)
        self.db.add(log)
        await self.db.commit()
        await self.db.refresh(log)
        return log

    async def end_call(self, log: VideoCallLog, status: str, ended_at) -> VideoCallLog:
        log.status = status
        log.ended_at = ended_at
        log.duration_seconds = int((ended_at - log.started_at).total_seconds())
        await self.db.commit()
        await self.db.refresh(log)
        return log
```

**`services/video_service.py`**
```python
from datetime import datetime
from fastapi import HTTPException, status
from app.utils.livekit_client import ensure_room, generate_token, close_room

class VideoService:
    def __init__(self, appointment_repo, video_repo):
        self.appointment_repo = appointment_repo
        self.video_repo = video_repo

    async def _get_authorized_appointment(self, appointment_id, current_user):
        appt = await self.appointment_repo.get_by_id(appointment_id)
        if not appt:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found")
        if current_user.id not in (appt.patient_id, appt.doctor_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        return appt

    async def get_room_status(self, appointment_id, current_user):
        appt = await self._get_authorized_appointment(appointment_id, current_user)
        room_name = f"appointment-{appt.id}"
        log = await self.video_repo.get_ongoing(appointment_id)
        if log:
            call_state = "ongoing"
        else:
            latest = await self.video_repo.get_latest(appointment_id)
            call_state = "ended" if latest else "not_started"
        return {
            "room_name": room_name,
            "call_state": call_state,
            "started_at": log.started_at if log else None,
            "ended_at": None,
        }

    async def join(self, appointment_id, current_user):
        appt = await self._get_authorized_appointment(appointment_id, current_user)
        if appt.status.value != "confirmed":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Appointment is not confirmed")

        room_name = f"appointment-{appt.id}"
        log = await self.video_repo.get_ongoing(appointment_id)
        if not log:
            await ensure_room(room_name)
            log = await self.video_repo.create(appointment_id, room_name, started_at=datetime.utcnow())

        token = generate_token(room_name, str(current_user.id), current_user.email)
        return {"room_name": room_name, "livekit_url": settings_livekit_url(), "token": token}

    async def end(self, appointment_id, current_user):
        await self._get_authorized_appointment(appointment_id, current_user)
        log = await self.video_repo.get_ongoing(appointment_id)
        if not log:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "No ongoing call for this appointment")

        updated = await self.video_repo.end_call(log, status="completed", ended_at=datetime.utcnow())
        await close_room(log.room_id)
        return {
            "room_name": updated.room_id, "status": updated.status.value,
            "started_at": updated.started_at, "ended_at": updated.ended_at,
            "duration_seconds": updated.duration_seconds,
        }


def settings_livekit_url() -> str:
    from app.core.config import settings
    return settings.LIVEKIT_URL
```

**`api/video.py`**
```python
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.video_call_repository import VideoCallRepository
from app.services.video_service import VideoService

router = APIRouter(prefix="/video", tags=["Video Call"])

class JoinRequest(BaseModel):
    appointment_id: str

def get_video_service(db: AsyncSession = Depends(get_db)) -> VideoService:
    return VideoService(AppointmentRepository(db), VideoCallRepository(db))

@router.get("/room/{appointment_id}")
async def room_status(appointment_id: str, current_user = Depends(get_current_user),
                       service: VideoService = Depends(get_video_service)):
    return await service.get_room_status(appointment_id, current_user)

@router.post("/join")
async def join_call(payload: JoinRequest, current_user = Depends(get_current_user),
                     service: VideoService = Depends(get_video_service)):
    return await service.join(payload.appointment_id, current_user)

@router.post("/end")
async def end_call(payload: JoinRequest, current_user = Depends(get_current_user),
                    service: VideoService = Depends(get_video_service)):
    return await service.end(payload.appointment_id, current_user)
```

Đăng ký router trong `main.py`:
```python
from app.api import video
app.include_router(video.router, prefix=settings.API_V1_PREFIX)
```

### 11.8. Kiểm thử bằng Swagger

1. Patient + doctor đã có appointment `confirmed` (Sprint 5).
2. `GET /video/room/{appointment_id}` bằng patient → `call_state: "not_started"`.
3. `POST /video/join` bằng patient → `200`, lưu `token` + `room_name`.
4. `POST /video/join` bằng doctor (cùng appointment) → `200`, **kiểm tra không tạo thêm dòng mới** trong `video_call_logs` (query DB, chỉ có 1 dòng `started_at` khác NULL, `ended_at` vẫn NULL).
5. `GET /video/room/{appointment_id}` → giờ `call_state: "ongoing"`.
6. Dán `token` + `livekit_url` vào [LiveKit Meet demo](https://meet.livekit.io) (trỏ Custom server) để xác nhận token hợp lệ, join được phòng thật.
7. `POST /video/end` bằng 1 trong 2 bên → `200`, kiểm tra `duration_seconds` tính đúng.
8. Gọi lại `POST /video/end` lần 2 → `400` (không còn cuộc gọi nào đang diễn ra).
9. Patient khác (không thuộc appointment) gọi `POST /video/join` → `403`.

### 11.9. Checklist hoàn thành Sprint 8

- [ ] Migration tạo `video_call_logs` thành công.
- [ ] `POST /video/join` không tạo phòng/log trùng khi người thứ 2 join cùng appointment.
- [ ] Token LiveKit sinh ra hợp lệ, join được phòng thật (test qua LiveKit Meet hoặc SDK thật).
- [ ] `appointment.status != "confirmed"` bị chặn `400` khi gọi `/video/join`.
- [ ] `POST /video/end` tính đúng `duration_seconds`, đóng đúng phòng LiveKit (`close_room`).
- [ ] `GET /video/room/{appointment_id}` trả đúng `call_state` ở cả 3 trạng thái: `not_started`/`ongoing`/`ended`.

---
## 12. Sprint 9 — Notification

### 12.1. Mục tiêu
Hợp nhất 3 kênh thông báo thành **1 điểm gọi duy nhất**: lưu lịch sử vào CSDL, đẩy real-time qua WebSocket (đã có hạ tầng từ Sprint 5 — `websocket/manager.py`), và đẩy push notification ra điện thoại qua Firebase Cloud Messaging khi app không mở. Từ Sprint này, các sprint trước gọi `notification_service.notify()` thay vì gọi thẳng `manager.send_to_user()`.

### 12.2. Thiết kế CSDL

#### Bảng `notifications` (đã có sẵn từ `database-schema-v2.sql`, chưa có model — bổ sung ở Sprint này)

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK | |
| `user_id` | UUID | FK → `users.id`, NOT NULL | nhận cho cả patient/doctor/admin |
| `title` | String(255) | NOT NULL | |
| `content` | Text | NULL | |
| `type` | Enum(`APPOINTMENT`,`CHAT`,`SYSTEM`) | NULL | |
| `data` | JSONB | NULL | payload để deep-link trên mobile, vd `{"appointment_id": "..."}` |
| `is_read` | Boolean | default `false` | |
| `created_at` | DateTime | default `now()` | |

#### Bảng `device_tokens` — **mới**, cần cho push Firebase

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | UUID | PK | |
| `user_id` | UUID | FK → `users.id`, NOT NULL | |
| `fcm_token` | String(500) | NOT NULL, UNIQUE | token thiết bị do Firebase SDK sinh ra ở app mobile |
| `platform` | String(20) | NULL | `ios` / `android` / `web` |
| `created_at` / `updated_at` | DateTime | default `now()` | |

> Bảng này **không có trong DBML gốc** bạn đưa — mình bổ sung vì không thể gửi push Firebase nếu không lưu được token thiết bị của từng user. Nếu bạn không cần push mobile thật (chỉ cần WebSocket + lưu lịch sử), có thể bỏ qua toàn bộ phần Firebase ở mục 12.7 mà vẫn dùng được 2 API chính.

Migration:
```bash
alembic revision --autogenerate -m "create notifications, device_tokens tables"
alembic upgrade head
```

```python
# app/models/notification.py
import uuid, enum
from sqlalchemy import Column, String, Text, Boolean, DateTime, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func
from app.db.database import Base

class NotificationType(str, enum.Enum):
    APPOINTMENT = "APPOINTMENT"
    CHAT = "CHAT"
    SYSTEM = "SYSTEM"

class Notification(Base):
    __tablename__ = "notifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    content = Column(Text, nullable=True)
    type = Column(Enum(NotificationType), nullable=True)
    data = Column(JSONB, nullable=True)
    is_read = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
```

```python
# app/models/device_token.py
import uuid
from sqlalchemy import Column, String, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class DeviceToken(Base):
    __tablename__ = "device_tokens"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    fcm_token = Column(String(500), nullable=False, unique=True)
    platform = Column(String(20), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
```

### 12.3. Cấu hình `.env` bổ sung (Firebase)

```env
# Sprint 9 - Firebase Cloud Messaging
FIREBASE_CREDENTIALS_PATH=/app/secrets/firebase-service-account.json
```

Cài SDK:
```bash
pip install firebase-admin
```

> File `firebase-service-account.json` tải từ Firebase Console (Project Settings → Service Accounts → Generate new private key) — **không commit lên Git**, mount vào container qua Docker volume.

### 12.4. Thiết kế API chi tiết

Tất cả API yêu cầu `Authorization: Bearer <token>`, dùng chung cho mọi role.

#### `GET /notifications`

**Query params (tuỳ chọn):** `is_read` (lọc đã đọc/chưa đọc), `limit` (mặc định 20), `offset`.

**Response `200 OK`:**
```json
[
  {
    "id": "n1a2...-uuid",
    "title": "Lịch hẹn đã được xác nhận",
    "content": "Bác sĩ Lê Hoàng đã xác nhận lịch hẹn ngày 25/07",
    "type": "APPOINTMENT",
    "data": { "appointment_id": "a1a2...-uuid" },
    "is_read": false,
    "created_at": "2026-07-20T10:00:00"
  }
]
```

#### `PUT /notifications/read`

**Request** — đánh dấu 1 thông báo cụ thể **hoặc** tất cả:
```json
{ "notification_id": "n1a2...-uuid" }
```
hoặc
```json
{ "mark_all": true }
```

**Response `200 OK`:**
```json
{ "updated_count": 1 }
```

**Mã lỗi:** `404` (`notification_id` không tồn tại hoặc không thuộc user hiện tại) · `422` (thiếu cả 2 field).

#### `POST /notifications/device-token` — **mới**, đăng ký token để nhận push

**Request:**
```json
{ "fcm_token": "d3vic3t0k3n...", "platform": "android" }
```

**Response `201 Created`:** token đã lưu (upsert — nếu token đã tồn tại của user khác, chuyển quyền sở hữu sang user hiện tại, vì 1 thiết bị có thể đổi tài khoản đăng nhập).

### 12.5. WebSocket real-time — tổng quát hoá từ Sprint 5

Sprint 5 đã tạo `websocket/manager.py` (`ConnectionManager`, khoá theo `user_id`) và endpoint `/ws/appointments`. Từ Sprint này, **đổi tên/tổng quát hoá thành `/ws/notifications`** — dùng chung cho mọi loại sự kiện (appointment, chat, hệ thống...), không riêng appointment nữa. Code endpoint giữ nguyên logic xác thực JWT qua query param như Sprint 5 đã viết, chỉ đổi path và đổi tên router.

```python
# app/websocket/notification_socket.py
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query
from app.websocket.manager import manager
from app.core.security import decode_access_token

router = APIRouter()

@router.websocket("/ws/notifications")
async def notification_ws(websocket: WebSocket, token: str = Query(...)):
    try:
        payload = decode_access_token(token)
        user_id = payload["sub"]
    except Exception:
        await websocket.close(code=4401)
        return

    await manager.connect(user_id, websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(user_id, websocket)
```

> `websocket/appointment_socket.py` (Sprint 5) có thể **xoá bỏ** — mọi sự kiện appointment giờ đi qua `/ws/notifications` chung. Cập nhật `main.py`: bỏ `app.include_router(appointment_socket.router)`, thay bằng `app.include_router(notification_socket.router)`.

### 12.6. Kiến trúc Service → Repository → Database (điểm tập trung `notify()`)

```
Bất kỳ service nào cần báo cho user (appointment_service, doctor_service, ai_service...)
    ↓ gọi
services/notification_service.py   (HÀM DUY NHẤT: notify())
    ├─ repositories/notification_repository.py   → models/notification.py     → PostgreSQL (lưu lịch sử)
    ├─ websocket/manager.py                       → đẩy realtime nếu user đang online
    └─ repositories/device_token_repository.py    → utils/firebase_client.py  → Firebase (push nếu có token)
```

**Đây là thay đổi quan trọng cần áp dụng ngược lại các Sprint trước:** `appointment_service.create()`/`update_status()` (Sprint 5) và `doctor_service.diagnose()` (Sprint 6) hiện đang gọi thẳng `manager.send_to_user()` — từ Sprint 9 trở đi, đổi các lời gọi đó thành `notification_service.notify()` để mọi thông báo đều được lưu lịch sử và có thể push mobile, không chỉ real-time khi đang mở app. Chi tiết sửa nằm ở mục 12.9.

### 12.7. Code ví dụ

**`utils/firebase_client.py`**
```python
import asyncio
import firebase_admin
from firebase_admin import credentials, messaging
from app.core.config import settings

_app = None

def init_firebase():
    global _app
    if _app is None:
        cred = credentials.Certificate(settings.FIREBASE_CREDENTIALS_PATH)
        _app = firebase_admin.initialize_app(cred)

def _send_sync(fcm_token: str, title: str, body: str, data: dict | None):
    message = messaging.Message(
        notification=messaging.Notification(title=title, body=body),
        data={k: str(v) for k, v in (data or {}).items()},
        token=fcm_token,
    )
    return messaging.send(message)

async def send_push(fcm_token: str, title: str, body: str, data: dict | None = None) -> bool:
    try:
        await asyncio.to_thread(_send_sync, fcm_token, title, body, data)
        return True
    except Exception:
        # Token hết hạn/không hợp lệ — không nên làm fail cả request gốc (vd đặt lịch thành công
        # nhưng push lỗi thì appointment vẫn phải tạo được). Log lại và trả False.
        return False
```

Gọi `init_firebase()` 1 lần lúc khởi động app:
```python
# app/main.py — bổ sung
from app.utils.firebase_client import init_firebase

@app.on_event("startup")
async def startup():
    init_firebase()
```

**`schemas/notification.py`**
```python
from pydantic import BaseModel, model_validator
from datetime import datetime
from uuid import UUID

class NotificationOut(BaseModel):
    id: UUID
    title: str
    content: str | None
    type: str | None
    data: dict | None
    is_read: bool
    created_at: datetime

    class Config:
        from_attributes = True

class MarkReadRequest(BaseModel):
    notification_id: UUID | None = None
    mark_all: bool = False

    @model_validator(mode="after")
    def require_one(self):
        if not self.notification_id and not self.mark_all:
            raise ValueError("Provide notification_id or mark_all=true")
        return self

class DeviceTokenIn(BaseModel):
    fcm_token: str
    platform: str | None = None
```

**`repositories/notification_repository.py`**
```python
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.notification import Notification

class NotificationRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create(self, user_id, title: str, content: str | None, type_: str | None, data: dict | None) -> Notification:
        notif = Notification(user_id=user_id, title=title, content=content, type=type_, data=data)
        self.db.add(notif)
        await self.db.commit()
        await self.db.refresh(notif)
        return notif

    async def list_for_user(self, user_id, is_read: bool | None, limit: int, offset: int) -> list[Notification]:
        query = select(Notification).where(Notification.user_id == user_id)
        if is_read is not None:
            query = query.where(Notification.is_read == is_read)
        query = query.order_by(Notification.created_at.desc()).limit(limit).offset(offset)
        result = await self.db.execute(query)
        return result.scalars().all()

    async def get_by_id(self, notification_id, user_id) -> Notification | None:
        result = await self.db.execute(
            select(Notification).where(Notification.id == notification_id, Notification.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def mark_read(self, notification_id, user_id) -> int:
        result = await self.db.execute(
            update(Notification)
            .where(Notification.id == notification_id, Notification.user_id == user_id)
            .values(is_read=True)
        )
        await self.db.commit()
        return result.rowcount

    async def mark_all_read(self, user_id) -> int:
        result = await self.db.execute(
            update(Notification).where(Notification.user_id == user_id, Notification.is_read == False).values(is_read=True)
        )
        await self.db.commit()
        return result.rowcount
```

**`repositories/device_token_repository.py`**
```python
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.device_token import DeviceToken

class DeviceTokenRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def upsert(self, user_id, fcm_token: str, platform: str | None) -> DeviceToken:
        result = await self.db.execute(select(DeviceToken).where(DeviceToken.fcm_token == fcm_token))
        existing = result.scalar_one_or_none()
        if existing:
            existing.user_id = user_id  # thiết bị đổi tài khoản đăng nhập
            existing.platform = platform
        else:
            existing = DeviceToken(user_id=user_id, fcm_token=fcm_token, platform=platform)
            self.db.add(existing)
        await self.db.commit()
        await self.db.refresh(existing)
        return existing

    async def get_token_for_user(self, user_id) -> str | None:
        result = await self.db.execute(select(DeviceToken.fcm_token).where(DeviceToken.user_id == user_id))
        return result.scalar_one_or_none()
```

**`services/notification_service.py`** — điểm gọi trung tâm

```python
from app.websocket.manager import manager
from app.utils.firebase_client import send_push

class NotificationService:
    def __init__(self, notif_repo, device_repo):
        self.notif_repo = notif_repo
        self.device_repo = device_repo

    async def notify(self, user_id, title: str, content: str | None, type_: str | None, data: dict | None = None):
        """Hàm DUY NHẤT các service khác gọi để báo cho 1 user — lưu DB, đẩy WS, đẩy push."""
        notif = await self.notif_repo.create(user_id, title, content, type_, data)

        await manager.send_to_user(str(user_id), {
            "event": "notification",
            "id": str(notif.id), "title": title, "content": content, "type": type_, "data": data,
        })

        fcm_token = await self.device_repo.get_token_for_user(user_id)
        if fcm_token:
            await send_push(fcm_token, title, content or "", data)

        return notif

    async def list_for_user(self, user_id, is_read: bool | None, limit: int, offset: int):
        return await self.notif_repo.list_for_user(user_id, is_read, limit, offset)

    async def mark_read(self, user_id, notification_id, mark_all: bool):
        if mark_all:
            count = await self.notif_repo.mark_all_read(user_id)
        else:
            notif = await self.notif_repo.get_by_id(notification_id, user_id)
            if not notif:
                from fastapi import HTTPException, status
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Notification not found")
            count = await self.notif_repo.mark_read(notification_id, user_id)
        return count

    async def register_device(self, user_id, fcm_token: str, platform: str | None):
        return await self.device_repo.upsert(user_id, fcm_token, platform)
```

**`api/notification.py`**
```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.repositories.notification_repository import NotificationRepository
from app.repositories.device_token_repository import DeviceTokenRepository
from app.services.notification_service import NotificationService
from app.schemas.notification import NotificationOut, MarkReadRequest, DeviceTokenIn

router = APIRouter(prefix="/notifications", tags=["Notification"])

def get_notification_service(db: AsyncSession = Depends(get_db)) -> NotificationService:
    return NotificationService(NotificationRepository(db), DeviceTokenRepository(db))

@router.get("", response_model=list[NotificationOut])
async def list_notifications(is_read: bool | None = None, limit: int = 20, offset: int = 0,
                              current_user = Depends(get_current_user),
                              service: NotificationService = Depends(get_notification_service)):
    return await service.list_for_user(current_user.id, is_read, limit, offset)

@router.put("/read")
async def mark_read(payload: MarkReadRequest, current_user = Depends(get_current_user),
                     service: NotificationService = Depends(get_notification_service)):
    count = await service.mark_read(current_user.id, payload.notification_id, payload.mark_all)
    return {"updated_count": count}

@router.post("/device-token", status_code=201)
async def register_device_token(payload: DeviceTokenIn, current_user = Depends(get_current_user),
                                 service: NotificationService = Depends(get_notification_service)):
    return await service.register_device(current_user.id, payload.fcm_token, payload.platform)
```

Đăng ký router trong `main.py`:
```python
from app.api import notification
app.include_router(notification.router, prefix=settings.API_V1_PREFIX)
```

### 12.8. Sequence Diagram

```
Bất kỳ sự kiện nào cần báo user (vd doctor xác nhận lịch hẹn):
appointment_service.update_status() → notification_service.notify(patient_id, title, content, type="APPOINTMENT", data)
                                            ├─ notification_repository.create()        → PostgreSQL (INSERT, lưu lịch sử)
                                            ├─ manager.send_to_user(patient_id, ...)    → WebSocket (nếu app đang mở)
                                            └─ device_token_repository.get_token_for_user()
                                                     │ nếu có token
                                                     ▼
                                               firebase_client.send_push()               → Firebase → điện thoại (nếu app đang đóng)

Bệnh nhân xem lại lịch sử thông báo:
Client → api/notification.py → notification_service.list_for_user(patient_id)
                                     ↓
                               notification_repository.list_for_user()
Client ◄── 200 [NotificationOut] ◄──┘
```

### 12.9. Áp dụng lại vào các Sprint trước (bắt buộc để hệ thống nhất quán)

Sửa 3 chỗ đã gọi thẳng `manager.send_to_user()` ở các sprint trước, đổi thành gọi `notification_service.notify()` (inject thêm `NotificationService` vào các service này):

| Sprint | File | Trước | Sau |
|---|---|---|---|
| 5 | `appointment_service.create()` | `manager.send_to_user(doctor_id, {"event": "new_appointment", ...})` | `notification_service.notify(doctor_id, "Lịch hẹn mới", f"Bệnh nhân vừa đặt lịch lúc {scheduled_at}", "APPOINTMENT", {"appointment_id": str(appt.id)})` |
| 5 | `appointment_service.update_status()` | `manager.send_to_user(notify_target, {"event": f"appointment_{new_status}", ...})` | `notification_service.notify(notify_target, f"Lịch hẹn đã {new_status}", ..., "APPOINTMENT", {...})` |
| 6 | `doctor_service.diagnose()` | `manager.send_to_user(patient_id, {"event": "diagnosis_ready", ...})` | `notification_service.notify(patient_id, "Kết quả chẩn đoán đã sẵn sàng", diagnosis[:100], "APPOINTMENT", {"appointment_id": ...})` |

Không lặp lại toàn bộ code 3 hàm này — chỉ cần thay dòng gọi `manager.send_to_user(...)` bằng `await self.notification_service.notify(...)`, và thêm `notification_service` vào `__init__` của `AppointmentService`/`DoctorService` (inject qua factory `get_appointment_service()`/`get_doctor_service()` ở `api/appointment.py`/`api/doctor.py`).

### 12.10. Kiểm thử bằng Swagger

1. `POST /notifications/device-token` với 1 token giả (vd `"test-token-123"`) → `201`.
2. Đặt 1 lịch hẹn (Sprint 5) → kiểm tra DB có dòng mới trong `notifications` cho đúng `doctor_id`, `type = "APPOINTMENT"`.
3. `GET /notifications` bằng doctor đó → thấy thông báo vừa tạo, `is_read: false`.
4. `PUT /notifications/read` với `{"notification_id": "..."}` → `200`, gọi lại `GET /notifications?is_read=false` → không còn thấy thông báo đó.
5. `PUT /notifications/read` với `{"mark_all": true}` → tất cả `is_read = true`.
6. Test push thật: dùng app mobile thật lấy FCM token đăng ký qua bước 1, kiểm tra điện thoại nhận được push khi có sự kiện (yêu cầu cấu hình Firebase project thật, không test được qua Swagger thuần).
7. Test graceful degradation: đăng ký token giả không hợp lệ → thực hiện 1 hành động tạo thông báo → xác nhận API gốc (vd đặt lịch) vẫn trả `201` bình thường dù push thất bại (không raise exception ra ngoài).

### 12.11. Checklist hoàn thành Sprint 9

- [ ] Migration tạo `notifications` (model), `device_tokens` (bảng mới) thành công.
- [ ] `POST /notifications/device-token` upsert đúng — 1 token gắn được với user mới nếu đổi tài khoản trên cùng thiết bị.
- [ ] `GET /notifications` hỗ trợ lọc `is_read` và phân trang.
- [ ] `PUT /notifications/read` xử lý đúng cả 2 trường hợp: 1 ID cụ thể và `mark_all`.
- [ ] `/ws/notifications` thay thế `/ws/appointments` (Sprint 5) — 1 socket dùng chung cho mọi loại thông báo.
- [ ] Đã sửa lại `appointment_service.create()`, `update_status()` (Sprint 5) và `doctor_service.diagnose()` (Sprint 6) để gọi `notification_service.notify()` thay vì `manager.send_to_user()` trực tiếp (mục 12.9).
- [ ] Push Firebase thất bại (token hết hạn/sai) **không** làm fail request gốc (test ở bước 7 mục 12.10).

---
## 13. Sprint 10 — Dashboard

### 13.1. Mục tiêu
Hoàn thiện 2 dashboard đã thiết kế khung sẵn ở các sprint trước:
- **Patient:** `GET /patients/dashboard` (Sprint 2) — hiện vẫn là **stub trả rỗng**, đây là sprint trả nợ kỹ thuật đã track từ đầu tài liệu.
- **Doctor:** `GET /doctor/dashboard` (Sprint 6) — **đã hoàn chỉnh** từ Sprint 6 với đúng 4 chỉ số theo yêu cầu gốc (`ca hôm nay`, `đang khám`, `hoàn thành`, `bệnh nhân chờ`). Sprint này chỉ rà soát lại, không cần sửa.

Không có endpoint mới — cả 2 API đã tồn tại, Sprint này chỉ **thay code thật vào chỗ còn thiếu**.

### 13.2. Thiết kế CSDL
Không tạo bảng mới, không migration. Chỉ bổ sung thêm query vào các repository đã có (`appointments`, `medical_records`).

### 13.3. Thiết kế API chi tiết

#### `GET /patients/dashboard` (hoàn thiện — endpoint đã có từ Sprint 2)

**Response `200 OK`:**
```json
{
  "total_visits": 3,
  "upcoming_appointments": [
    {
      "id": "a1...-uuid",
      "doctor_name": "BS. Lê Hoàng",
      "scheduled_at": "2026-08-05T09:00:00",
      "status": "confirmed"
    }
  ],
  "latest_ai_result": {
    "medical_record_id": "m1a2...-uuid",
    "ai_diagnosis_text": "Hình ảnh cho thấy dấu hiệu bất thường tại vùng khảo sát...",
    "created_at": "2026-07-20T10:00:00"
  },
  "latest_prescription": {
    "medical_record_id": "m0a1...-uuid",
    "prescription": "Ngưng kháng sinh, tiếp tục súc họng nước muối",
    "created_at": "2026-07-15T14:00:00"
  }
}
```
- `total_visits`: đếm số `appointments` có `status = "completed"` của patient này.
- `upcoming_appointments`: tái sử dụng `appointment_repository.get_upcoming()` đã viết từ Sprint 5.
- `latest_ai_result`: bệnh án **gần nhất** có `ai_diagnosis_text IS NOT NULL` (có thể khác bệnh án có đơn thuốc gần nhất).
- `latest_prescription`: bệnh án **gần nhất** có `prescription IS NOT NULL`.

Cả 2 field cuối đều có thể là `null` nếu bệnh nhân chưa từng có kết quả tương ứng.

#### `GET /doctor/dashboard` (đã hoàn chỉnh từ Sprint 6 — liệt lại để đối chiếu đủ yêu cầu)

Response không đổi so với Sprint 6, mục 9.3:
```json
{
  "today_appointments": 5,
  "in_progress": 1,
  "completed_today": 2,
  "pending_patients": 2
}
```
Đối chiếu đúng 4 mục theo đề cương gốc: `today_appointments` = "Ca hôm nay", `in_progress` = "Đang khám", `completed_today` = "Hoàn thành", `pending_patients` = "Bệnh nhân chờ". Không cần code thêm.

### 13.4. Sequence Diagram

```
Patient xem dashboard:
Client(Patient) → api/patient.py → patient_service.get_dashboard(current_user)
                                        ├─ appointment_repository.count_completed(patient_id)
                                        ├─ appointment_repository.get_upcoming(patient_id)          [đã có từ Sprint 5]
                                        ├─ medical_record_repository.get_latest_with_ai_result(patient_id)
                                        └─ medical_record_repository.get_latest_with_prescription(patient_id)
                                                 ↓ 4 query song song (asyncio.gather) → gộp vào PatientDashboardOut
Client(Patient) ◄── 200 {dashboard đầy đủ} ◄──┘
```

### 13.5. Kiến trúc Service → Repository → Database

```
api/patient.py
    ↓ gọi
services/patient_service.py   (get_dashboard() — bỏ stub, gọi 4 query thật song song)
    ├─ repositories/appointment_repository.py     (đã có từ Sprint 5, bổ sung count_completed())
    └─ repositories/medical_record_repository.py  (đã có từ Sprint 4/6/7, bổ sung 2 hàm lấy bản ghi gần nhất)
```

### 13.6. Code ví dụ

**`repositories/appointment_repository.py`** — bổ sung 1 hàm vào class đã có từ Sprint 5

```python
from sqlalchemy import select, func as sa_func
from app.models.appointment import Appointment

class AppointmentRepository:
    # ... create(), get_by_id(), list_for_user(), update_status(), delete(), get_upcoming(),
    #     get_doctor_dashboard_stats(), exists_between(), list_between() đã viết ở Sprint 5/6

    async def count_completed(self, patient_id) -> int:
        result = await self.db.execute(
            select(sa_func.count()).select_from(Appointment).where(
                Appointment.patient_id == patient_id, Appointment.status == "completed"
            )
        )
        return result.scalar_one()
```

**`repositories/medical_record_repository.py`** — bổ sung 2 hàm vào class đã có từ Sprint 4/6/7

```python
from sqlalchemy import select
from app.models.medical_record import MedicalRecord

class MedicalRecordRepository:
    # ... create(), get_by_id(), get_by_appointment_id(), list_by_patient(), list_by_doctor(),
    #     update() đã viết ở Sprint 4/6/7

    async def get_latest_with_ai_result(self, patient_id) -> MedicalRecord | None:
        result = await self.db.execute(
            select(MedicalRecord)
            .where(
                MedicalRecord.patient_id == patient_id,
                MedicalRecord.ai_diagnosis_text.is_not(None),
                MedicalRecord.deleted_at.is_(None),
            )
            .order_by(MedicalRecord.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def get_latest_with_prescription(self, patient_id) -> MedicalRecord | None:
        result = await self.db.execute(
            select(MedicalRecord)
            .where(
                MedicalRecord.patient_id == patient_id,
                MedicalRecord.prescription.is_not(None),
                MedicalRecord.deleted_at.is_(None),
            )
            .order_by(MedicalRecord.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()
```

**`schemas/patient.py`** — thay thế `PatientDashboardOut` cũ (bản stub ở Sprint 2)

```python
from pydantic import BaseModel
from datetime import datetime
from uuid import UUID

class UpcomingAppointmentOut(BaseModel):
    id: UUID
    doctor_name: str
    scheduled_at: datetime
    status: str

class LatestAiResultOut(BaseModel):
    medical_record_id: UUID
    ai_diagnosis_text: str
    created_at: datetime

class LatestPrescriptionOut(BaseModel):
    medical_record_id: UUID
    prescription: str
    created_at: datetime

class PatientDashboardOut(BaseModel):
    total_visits: int
    upcoming_appointments: list[UpcomingAppointmentOut]
    latest_ai_result: LatestAiResultOut | None
    latest_prescription: LatestPrescriptionOut | None
```

**`services/patient_service.py`** — thay thế hoàn toàn hàm `get_dashboard()` stub viết ở Sprint 2

```python
import asyncio
from app.schemas.patient import (
    PatientDashboardOut, UpcomingAppointmentOut, LatestAiResultOut, LatestPrescriptionOut
)

class PatientService:
    def __init__(self, patient_repo, user_repo, appointment_repo, record_repo):
        self.patient_repo = patient_repo
        self.user_repo = user_repo
        self.appointment_repo = appointment_repo   # MỚI — inject ở Sprint này
        self.record_repo = record_repo             # MỚI — inject ở Sprint này
    # ... get_profile(), update_profile() giữ nguyên từ Sprint 2

    async def get_dashboard(self, current_user) -> PatientDashboardOut:
        total_visits, upcoming, ai_record, rx_record = await asyncio.gather(
            self.appointment_repo.count_completed(current_user.id),
            self.appointment_repo.get_upcoming(current_user.id),
            self.record_repo.get_latest_with_ai_result(current_user.id),
            self.record_repo.get_latest_with_prescription(current_user.id),
        )

        return PatientDashboardOut(
            total_visits=total_visits,
            upcoming_appointments=[
                UpcomingAppointmentOut(
                    id=a.id, doctor_name=a.doctor.full_name if hasattr(a, "doctor") else "",
                    scheduled_at=a.scheduled_at, status=a.status.value,
                )
                for a in upcoming
            ],
            latest_ai_result=LatestAiResultOut(
                medical_record_id=ai_record.id, ai_diagnosis_text=ai_record.ai_diagnosis_text,
                created_at=ai_record.created_at,
            ) if ai_record else None,
            latest_prescription=LatestPrescriptionOut(
                medical_record_id=rx_record.id, prescription=rx_record.prescription,
                created_at=rx_record.created_at,
            ) if rx_record else None,
        )
```

> ⚠️ `doctor_name` cần join sang bảng `doctors` — nếu `appointment_repository.get_upcoming()` (viết ở Sprint 5) chưa `.options(joinedload(Appointment.doctor))` thì `a.doctor` sẽ lazy-load (gây lỗi trong async SQLAlchemy nếu không await đúng cách). Cách an toàn: sửa lại `get_upcoming()` thêm `.options(selectinload(Appointment.doctor))` và khai báo `relationship("Doctor")` trong `models/appointment.py` — hoặc đơn giản hơn, join thủ công bằng 1 câu query riêng lấy `full_name` theo `doctor_id`. Tài liệu chọn cách gợi ý dùng `selectinload` vì gọn hơn, nhưng đây là điểm cần code thật cẩn thận, không phải chỉ copy-paste.

**`api/patient.py`** — cập nhật factory inject thêm 2 repository mới

```python
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.medical_record_repository import MedicalRecordRepository

def get_patient_service(db: AsyncSession = Depends(get_db)) -> PatientService:
    return PatientService(
        PatientRepository(db), UserRepository(db),
        AppointmentRepository(db), MedicalRecordRepository(db),
    )
# 3 route get_me()/update_me()/dashboard() giữ nguyên như Sprint 2, không đổi
```

### 13.7. Kiểm thử bằng Swagger

1. Chuẩn bị 1 patient đã có: 2 appointment `completed`, 1 appointment `confirmed` sắp tới, 1 `medical_record` có `ai_diagnosis_text`, 1 `medical_record` khác có `prescription`.
2. `GET /patients/dashboard` → kiểm tra `total_visits: 2`, `upcoming_appointments` có đúng 1 phần tử, `latest_ai_result`/`latest_prescription` khớp đúng bản ghi mới nhất tương ứng.
3. Patient mới toanh (chưa có gì) → `GET /patients/dashboard` → `total_visits: 0`, `upcoming_appointments: []`, `latest_ai_result: null`, `latest_prescription: null` (không lỗi 500).
4. `GET /doctor/dashboard` → xác nhận lại 4 số liệu đúng như đã test ở Sprint 6 (không cần test lại chi tiết, chỉ retest nhanh để chắc chắn không có sprint nào sau đó làm hỏng).

### 13.8. Checklist hoàn thành Sprint 10

- [ ] `patient_service.get_dashboard()` không còn là stub — trả dữ liệu thật từ `AppointmentRepository`/`MedicalRecordRepository`.
- [ ] 4 query trong dashboard chạy song song (`asyncio.gather`), không tuần tự từng cái một (tối ưu latency).
- [ ] Patient chưa có dữ liệu gì vẫn nhận response hợp lệ (không lỗi `500` vì `None`).
- [ ] `GET /doctor/dashboard` (Sprint 6) vẫn hoạt động đúng — không bị ảnh hưởng bởi thay đổi ở Sprint này.
- [ ] Đã xử lý đúng vấn đề lazy-load `doctor.full_name` trong `upcoming_appointments` (mục 13.6, dùng `selectinload` hoặc join thủ công).

---
## 14. Phụ lục A — Kiến trúc hệ thống & ERD mức logic

### 14.1. Sơ đồ kiến trúc hệ thống — `system-architecture-v2.drawio`

Cập nhật so với bản trước:
- Thêm client **Back-office / CMS** (Admin Web/Mobile) — dùng để duyệt bác sĩ (`approval_status`), xem `admin_audit_logs`.
- Thêm dịch vụ ngoài **Lipsync & TTS** — nhận text từ Llama Server, sinh giọng nói (theo `voice_clone_id` của từng Digital Twin) + đồng bộ khẩu hình.
- Thêm luồng **Llama Server ↔ LiveKit**: khi bệnh nhân "gọi video" với Digital Twin (không phải bác sĩ thật), avatar 3D (`avatar_config`) được điều khiển bởi Llama Server và stream qua LiveKit.

### 14.2. ERD mức logic — `database-erd-v2.drawio` / `database-schema-v2.sql`

13 bảng, phân nhóm:
- **Auth & Profile:** `users` (auth thuần) → `patients`/`doctors`/`admins` (shared PK, 1-1).
- **Digital Twin:** `doctor_digital_twins` (1-1 với `doctors`).
- **Chat:** `chat_sessions` → `chat_messages` → `message_attachments`.
- **Khám bệnh:** `appointments` → `video_call_logs`; `medical_records` (liên kết trực tiếp `chat_session_id`, `twin_id`, `appointment_id`).
- **Hệ thống:** `notifications`, `admin_audit_logs`.

Quan hệ đầy đủ:
```
users ──1:1── patients / doctors / admins
doctors ──1:1── doctor_digital_twins
patients ──1:n── chat_sessions ──1:n── chat_messages ──1:n── message_attachments
chat_sessions ──n:1── doctor_digital_twins (nullable)
patients ──1:n── appointments ──n:1── doctors
appointments ──n:1── doctor_digital_twins (nullable), ──n:1── chat_sessions (nullable)
appointments ──1:1── video_call_logs
patients ──1:n── medical_records ──n:1── doctors, ──n:1── doctor_digital_twins (nullable), ──1:1── appointments (nullable), ──n:1── chat_sessions (nullable)
users ──1:n── notifications
admins ──1:n── admin_audit_logs
```

> `medical_records` trong `database-schema-v2.sql` đã là thiết kế **đầy đủ** (không còn "sơ bộ" như bản trước), gồm cả `chat_session_id` để truy vết chính xác phiên chat gốc — tuy nhiên **API CRUD đầy đủ** cho bảng này (`GET/PUT /medical-records/{id}`...) vẫn thuộc Sprint 7, chưa viết chương riêng.

Import vào draw.io: *File → Import from → Device* → chọn `.drawio`. Import SQL vào drawdb.app: *Import → SQL* → chọn `database-schema-v2.sql`.

---
## Ghi chú cuối tài liệu

Nền yêu cầu điều chỉnh lịch giữa bác sĩ, lễ tân và bệnh nhân (ĐC-01): xem [hợp đồng API, quyền và migration](appointment-change-requests.md). Gửi/tiếp nhận/rút/từ chối yêu cầu chưa thay đổi lịch chính thức; xác nhận phương án thuộc ĐC-02.

Đã hoàn thành toàn bộ 11 sprint (0–10) và Module Digital Twin. Nếu sau này mở rộng thêm sprint mới (CMS đầy đủ, thanh toán, Payment, Analytics...), báo mình để bổ sung tiếp vào đúng vị trí trong file này, giữ nguyên format (Mục tiêu → Thiết kế CSDL → API chi tiết → Sequence Diagram → Code mẫu → Kiểm thử → Checklist).

**Nợ kỹ thuật còn lại (có chủ đích, không phải thiếu sót) — nên đọc qua trước khi nộp khóa luận:**
1. CMS/Admin hiện mới có đúng 1 API (`PUT /admin/doctors/{id}/approve`, Sprint 6) — chưa có API từ chối bác sĩ (`reject`), chưa có `GET /admin/audit-logs` (dù `AdminRepository.list_logs()` đã sẵn sàng từ Sprint 6, chỉ thiếu route), chưa có giao diện Back-office đầy đủ.
2. (Sprint 6, mục 9.7) Bác sĩ chưa `approved` hiện vẫn gọi được `GET /doctor/dashboard` (trả số liệu rỗng) vì `require_role` chỉ kiểm tra role, chưa kiểm tra `approval_status` — cân nhắc thêm dependency `require_approved_doctor` nếu muốn chặt chẽ hơn.
3. (Sprint 7, mục 10.6) `list_by_patient()` trong `MedicalRecordRepository` đã được viết 2 lần (Sprint 4 và Sprint 7) với nội dung khác nhau (Sprint 7 có lọc `deleted_at`, Sprint 4 thì không) — khi code thật, đảm bảo chỉ giữ **1 bản** (bản Sprint 7), không copy-paste chồng 2 hàm trùng tên.
4. (Sprint 9, mục 12.9) Đã thiết kế việc chuyển `appointment_service`/`doctor_service` sang gọi `notification_service.notify()` — nếu code tuần tự, nhớ áp dụng đúng bảng đối chiếu ở mục 12.9 khi quay lại sửa 2 file đó, đừng để sót lời gọi `manager.send_to_user()` cũ.
5. (Sprint 10, mục 13.6) Cần xử lý lazy-load `doctor.full_name` trong `upcoming_appointments` bằng `selectinload` hoặc join thủ công — nếu bỏ qua, code sẽ lỗi khi chạy async SQLAlchemy.
