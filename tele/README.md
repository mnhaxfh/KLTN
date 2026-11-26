# Telehealth AI — Hướng dẫn cài đặt & chạy

Dự án gồm hai phần chính:

| Thư mục | Mô tả |
|---------|-------|
| `backend/` | FastAPI — REST API, WebSocket, AI chat, Video call (LiveKit) |
| `frontend/` | React (Vite + pnpm workspaces) — Patient App & Doctor/Admin App |

---

## Phạm vi chức năng Tele đang mở

- Bệnh nhân: trang chủ, đặt lịch, lịch hẹn, hồ sơ cá nhân, cuộc gọi và chi tiết bệnh án.
- Bác sĩ: lịch hẹn, lịch làm việc, thông tin bệnh nhân, cuộc gọi và chi tiết bệnh án.
- Lễ tân: quản lý lịch hẹn và lịch bác sĩ. Quản trị tài khoản thực hiện tại dentAI.
- Các trang dashboard cũ, Chat AI/phân tích ảnh độc lập, danh sách bệnh án và admin Tele đã đóng ở router. URL cũ chuyển về trang đang hoạt động; mã trang giữ lại để phát triển sau.
- API AI chat/upload/extract mặc định đóng (`TELE_LEGACY_AI_ENABLED=false`). API duyệt bác sĩ/tạo lễ tân tại Tele mặc định đóng (`TELE_LOCAL_ADMIN_ENABLED=false`). Bật biến chỉ mở API, không tự khôi phục giao diện; cần review trước khi bật.
- GET danh sách bác sĩ cho lễ tân, lịch sử AI dentAI khi đặt lịch, LiveKit và tóm tắt transcript vẫn hoạt động.
- Bác sĩ đọc hồ sơ của lịch hẹn được phân công ở trạng thái confirmed/completed. Lịch sử dentAI chưa gắn lịch hẹn chỉ chia sẻ trong lúc có lịch confirmed; hồ sơ riêng của bác sĩ khác không tự động được chia sẻ. Chi tiết, danh sách và ảnh/PDF dùng cùng quy tắc. Chỉnh sửa vẫn chỉ dành cho bác sĩ phụ trách.

Kiểm thử backend: `python -m unittest discover -s tests -v` trong `backend/`, với các biến cấu hình kiểm thử. Đặt `ACCOUNT_LOCK_TEST_DATABASE_URL` tới PostgreSQL kiểm thử riêng để chạy kiểm tra quyền thực tế; mỗi test tạo và xóa schema riêng. Kiểm thử LiveKit cần `LIVEKIT_LOCK_TEST_URL` và server riêng có `room.auto_create=false`.

---

## Yêu cầu hệ thống

| Công cụ | Phiên bản tối thiểu |
|---------|-------------------|
| Docker + Docker Compose | 24+ |
| Ollama | mới nhất (chạy trên host) |

---

## Chạy bằng Docker Compose

Toàn bộ stack (PostgreSQL + MinIO + LiveKit + Backend + Agent Worker + 2 Frontend) khởi động bằng 1 lệnh.

### Bước 1 — Chuẩn bị file môi trường

```bash
# Copy file mẫu
cp .env.example .env
```

Mở `.env` và chỉnh các giá trị bắt buộc:

| Biến | Ghi chú |
|------|---------|
| `POSTGRES_PASSWORD` | Đặt password bất kỳ |
| `SECRET_KEY` | Chạy `python -c "import secrets; print(secrets.token_hex(32))"` để sinh |
| `LIVEKIT_API_SECRET` | Phải >= 32 ký tự, **khớp chính xác** với `backend/livekit.yaml` |
| `INTERNAL_API_SECRET` | Secret nội bộ giữa backend và agent-worker |

> **Chạy trên máy có IP cụ thể hoặc deploy lên server?**
> Cần đổi thêm 3 biến để frontend gọi đúng địa chỉ và backend cho phép CORS:
> ```env
> # Ví dụ máy có IP 192.168.1.100
> VITE_API_BASE_URL=http://192.168.1.100:8000/api/v1
> VITE_WS_BASE_URL=ws://192.168.1.100:8000
> VITE_LIVEKIT_URL=ws://192.168.1.100:7880
> CORS_ORIGINS=http://192.168.1.100:5173,http://192.168.1.100:5174
> ```

### Bước 2 — Firebase credentials

Đặt file `firebase-service-account.json` vào:
```
backend/secrets/firebase-service-account.json
```

Lấy từ Firebase Console → Project Settings → Service Accounts → **Generate new private key**.

### Bước 3 — Cài Ollama + model AI (chạy trên máy host)

Ollama không chạy trong Docker — cần cài và chạy trên máy host:

```bash
# Tải Ollama: https://ollama.com/download

# Kéo các model cần thiết
ollama pull llama3.2
ollama pull qwen2.5:3b
```

Trong file `.env` địa chỉ đã được cấu hình sẵn:
```env
LLAMA_API_URL=http://host.docker.internal:11434/api/chat
```

> **Linux:** `host.docker.internal` không tự resolve — cần thêm vào service `backend` trong `docker-compose.yml`:
> ```yaml
> extra_hosts:
>   - "host.docker.internal:host-gateway"
> ```

### Bước 4 — Model ASR tiếng Việt (cho Agent Worker)

Tải và đặt vào `backend/models/`:

```
backend/
  models/
    sherpa-zipformer-vi/    ← https://github.com/k2-fsa/sherpa-onnx/releases
    silero_vad.onnx         ← https://github.com/snakers4/silero-vad
```

### Bước 5 — Khởi động

```bash
docker compose up --build
```

Lần đầu build mất vài phút. Các lần sau nhanh hơn nhờ layer cache.

### Bước 6 — Migration database (chỉ lần đầu)

```bash
docker compose exec backend alembic upgrade head
```

### Bước 7 — Tạo tài khoản admin đầu tiên

```bash
docker compose exec backend python create_user.py
```

---

## Truy cập

| Service | URL |
|---------|-----|
| Patient App | http://localhost:5173 |
| Doctor / Admin App | http://localhost:5174 |
| Backend API docs | http://localhost:8000/docs |
| MinIO Console | http://localhost:9001 |

MinIO login: user `minioadmin` / password theo `MINIO_SECRET_KEY` trong `.env`

---

## Dừng

```bash
docker compose down        # giữ data volumes (DB, MinIO)
docker compose down -v     # xóa luôn data
```

---

## Cấu trúc thư mục

```
tele/
├── docker-compose.yml       ← orchestrate toàn bộ stack
├── .env.example             ← template biến môi trường
├── .gitignore
│
├── backend/
│   ├── app/
│   │   ├── api/             # FastAPI routers
│   │   ├── core/            # Config, security, dependencies
│   │   ├── db/              # Database session
│   │   ├── middleware/      # Logging middleware
│   │   ├── models/          # SQLAlchemy ORM models
│   │   ├── repositories/    # DB access layer
│   │   ├── schemas/         # Pydantic schemas
│   │   ├── services/        # Business logic
│   │   ├── utils/           # Helpers (datetime, livekit, llama, firebase...)
│   │   └── websocket/       # WebSocket handlers
│   ├── alembic/             # Database migrations
│   ├── agent-worker/        # LiveKit audio agent (ASR tiếng Việt)
│   │   ├── agent_worker.py
│   │   ├── Dockerfile
│   │   └── requirements-agents.txt
│   ├── secrets/             # ← KHÔNG commit (gitignore)
│   │   └── firebase-service-account.json
│   ├── models/              # ← KHÔNG commit (gitignore)
│   │   ├── sherpa-zipformer-vi/
│   │   └── silero_vad.onnx
│   ├── Dockerfile
│   ├── livekit.yaml
│   ├── requirements.txt
│   └── alembic.ini
│
└── frontend/
    ├── apps/
    │   ├── patient-app/        # App bệnh nhân — port 5173
    │   │   ├── src/
    │   │   ├── Dockerfile
    │   │   └── nginx.conf
    │   └── doctor-admin-app/   # App bác sĩ / lễ tân / admin — port 5174
    │       ├── src/
    │       ├── Dockerfile
    │       └── nginx.conf
    ├── packages/
    │   ├── api-client/         # Shared Axios API client
    │   ├── ui/                 # Shared UI components (shadcn/ui + Tailwind)
    │   └── types/              # Shared TypeScript types
    ├── package.json
    ├── pnpm-workspace.yaml
    └── pnpm-lock.yaml
```

---

## Lưu ý bảo mật

- Không commit `.env`, `backend/secrets/`, `backend/models/` lên git — đã có trong `.gitignore`
- Đổi tất cả secret mặc định (`minioadmin`, `devkey`, `change_me_...`) trước khi deploy
- `LIVEKIT_API_SECRET` phải khớp chính xác giữa `backend/livekit.yaml` và `.env`
