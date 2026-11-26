> **Tài liệu lưu trữ lịch sử:** các sprint bên dưới mô tả Tele độc lập trước khi
> tích hợp dentAI. Một số trang đăng nhập, dashboard, chat/AI và quản trị cũ đã
> được ngừng sử dụng và dọn khỏi frontend. Không dùng ví dụ mở route hoặc tải
> MinIO trực tiếp trong tài liệu này để triển khai giao diện hiện tại.
>
> Nền tảng hiện tại: [UI_FOUNDATION.md](UI_FOUNDATION.md).
> Ma trận role và kiểm thử cuối: [REGRESSION_UI_REVIEW.md](REGRESSION_UI_REVIEW.md).

# Frontend Developer Guide
## Patient App & Doctor/Admin App (React + TypeScript + Vite)

> Tài liệu song hành với `backend-developer-guide.md` — cùng cấu trúc, cùng tinh thần: mỗi Sprint có Mục tiêu → Cấu trúc/Code → Tích hợp API backend → Kiểm thử → Checklist.
>
> **Quyết định công nghệ đã chốt:** 2 web app riêng biệt — **Patient App** và **Doctor/Admin App** — dùng **React + TypeScript + Vite**, trong 1 monorepo dùng chung code (api-client, types, UI components).
>
> **Trạng thái:** Sprint 0 (hoàn thành) → Sprint 1 (hoàn thành) → Sprint 2 (hoàn thành — Profile + Dashboard) → Sprint 3 (hoàn thành — AI Chat) → Sprint 4 (hoàn thành — Upload ảnh + Phân tích AI Vision) → Sprint 5 (hoàn thành — Appointment + WebSocket) → Sprint 6 (hoàn thành — Doctor Dashboard + Chẩn đoán + Duyệt bác sĩ) → **Sprint 7 (Medical Record) — tạm bỏ qua, làm sau** → Sprint 8 (hoàn thành — Video Call/LiveKit).
>
> Demo được ngay: **AI Chat** (Sprint 3) và **Video Call** (Sprint 8).

---

## Mục lục

1. [Tổng quan kiến trúc](#1-tổng-quan-kiến-trúc)
2. [Sprint 0 — Khởi tạo dự án](#2-sprint-0--khởi-tạo-dự-án)
3. [Sprint 1 — Authentication](#3-sprint-1--authentication)
4. [Sprint 2 — Patient (Profile + Dashboard)](#4-sprint-2--patient-profile--dashboard)
5. [Sprint 3 — AI Chat](#5-sprint-3--ai-chat)
6. [Sprint 4 — Upload ảnh & phân tích AI Vision](#6-sprint-4--upload-ảnh--phân-tích-ai-vision)
7. [Sprint 5 — Appointment (đặt lịch khám)](#7-sprint-5--appointment-đặt-lịch-khám)
8. [Sprint 6 — Doctor Dashboard, Chẩn đoán & Duyệt bác sĩ (Admin)](#8-sprint-6--doctor-dashboard-chẩn-đoán--duyệt-bác-sĩ-admin)
9. *(Sprint 7 — Medical Record: tạm bỏ qua, sẽ bổ sung sau)*
10. [Sprint 8 — Video Call (LiveKit)](#9-sprint-8--video-call-livekit)

---

## 1. Tổng quan kiến trúc

### 1.1. Cấu trúc monorepo

```
frontend/
├── apps/
│   ├── patient-app/            # Vite + React + TS — bệnh nhân dùng
│   └── doctor-admin-app/       # Vite + React + TS — bác sĩ + admin dùng
│
├── packages/
│   ├── api-client/             # axios instance, interceptor, hàm gọi API theo domain
│   ├── ui/                     # component dùng chung (Button, Input, Modal, ChatBubble...)
│   └── types/                  # type TypeScript SINH TỰ ĐỘNG từ OpenAPI backend
│
├── pnpm-workspace.yaml
└── package.json
```

**Vì sao tách `doctor-admin-app` riêng thay vì gộp chung 1 app:** vai trò khác nhau hoàn toàn (bệnh nhân chat/đặt lịch vs bác sĩ chẩn đoán/admin duyệt), tách app giúp: (1) bundle nhỏ hơn cho từng bên, (2) không lộ code/route quản trị trong app bệnh nhân, (3) deploy độc lập (bác sĩ/admin có thể cần domain riêng, bảo mật khác).

### 1.2. Vì sao dùng packages dùng chung thay vì copy-paste 2 lần

| Package | Lý do tách riêng |
|---|---|
| `types` | Sinh tự động từ `openapi.json` của backend — đổi 1 lần, cả 2 app đều cập nhật, không lệch type tay |
| `api-client` | Logic gọi API (JWT header, xử lý lỗi 401, base URL) giống hệt nhau ở 2 app |
| `ui` | Design system theo DESIGN.md — dựng 1 lần, dùng lại (Button, Card, ChatBubble...) |

### 1.3. Stack chi tiết
Mọi giao diện phải tuân theo DESIGN.md. Cấm dùng class màu Tailwind thô, chỉ dùng token và component từ @app/ui.
| Việc | Chọn | Ghi chú |
|---|---|---|
| Build tool | Vite | |
| Ngôn ngữ | TypeScript | |
| Routing | React Router v6 | |
| Server state | TanStack Query | cache, loading/error tự động cho mọi API call |
| Local/auth state | Zustand | lưu JWT + user hiện tại |
| Form | React Hook Form + Zod | Zod schema đối chiếu Pydantic backend |
| UI | Tailwind CSS + shadcn/ui | khớp các template AI chat bạn tham khảo trên GitHub |
| HTTP | axios | interceptor tự gắn `Authorization: Bearer` |
| SSE (chat) | `@microsoft/fetch-event-source` | `EventSource` gốc không hỗ trợ POST + header, không dùng được |
| WebSocket | native `WebSocket` + hook tự viết | tự reconnect, token qua query param |
| Video call | `livekit-client` | SDK chính chủ LiveKit |

### 1.4. Luồng dữ liệu tổng quát

```
Component (React)
    ↓ gọi hook
hooks/useXxx.ts (bọc TanStack Query: useQuery/useMutation)
    ↓ gọi hàm
packages/api-client/xxxApi.ts (hàm gọi API thuần, nhận/trả type từ packages/types)
    ↓ dùng
axios instance (đã gắn interceptor JWT)
    ↓ HTTP
Backend FastAPI
```

**Quy tắc:** Component **không bao giờ** gọi `axios` trực tiếp — luôn qua hook. Hook **không bao giờ** biết chi tiết `fetch`/`axios` — luôn qua `api-client`. Giữ đúng tinh thần phân lớp như backend (`api → service → repository`).

---
## 2. Sprint 0 — Khởi tạo dự án

### 2.1. Mục tiêu
Dựng khung monorepo chạy được cả 2 app, có Tailwind + shadcn/ui, TanStack Query, routing rỗng, và **type sinh tự động từ backend** — nền tảng bắt buộc phải xong trước khi build bất kỳ màn hình nào.

### 2.2. Khởi tạo monorepo

```bash
mkdir frontend && cd frontend
pnpm init
```

`pnpm-workspace.yaml`:
```yaml
packages:
  - "apps/*"
  - "packages/*"
```

Tạo 2 app:
```bash
pnpm create vite apps/patient-app --template react-ts
pnpm create vite apps/doctor-admin-app --template react-ts
```

Tạo 3 package dùng chung (mỗi package chỉ cần `package.json` + `src/index.ts` rỗng ban đầu):
```bash
mkdir -p packages/api-client/src packages/ui/src packages/types
```

`packages/api-client/package.json`:
```json
{
  "name": "@app/api-client",
  "version": "0.0.1",
  "main": "src/index.ts",
  "types": "src/index.ts",
  "dependencies": {
    "axios": "^1.7.0",
    "@app/types": "workspace:*"
  }
}
```

Ở mỗi app, thêm dependency workspace:
```bash
pnpm --filter patient-app add @app/api-client @app/types @app/ui
pnpm --filter doctor-admin-app add @app/api-client @app/types @app/ui
```

### 2.3. Sinh type tự động từ backend (làm ngay, trước khi code bất kỳ page nào)

```bash
pnpm add -Dw openapi-typescript
```

`packages/types/package.json`:
```json
{
  "name": "@app/types",
  "version": "0.0.1",
  "main": "api.ts",
  "types": "api.ts",
  "scripts": {
    "codegen": "openapi-typescript http://localhost:8000/openapi.json -o ./api.ts"
  }
}
```

Chạy `pnpm --filter @app/types codegen` mỗi khi backend đổi schema — **đừng gõ tay lại type**, đây là nguồn lệch dữ liệu phổ biến nhất giữa frontend/backend khi làm một mình.

### 2.4. Cài Tailwind + shadcn/ui (mỗi app)

```bash
cd apps/patient-app
pnpm add -D tailwindcss postcss autoprefixer
pnpm dlx tailwindcss init -p
pnpm dlx shadcn@latest init
```

Lặp lại tương tự cho `doctor-admin-app`. Component shadcn tải về nằm trực tiếp trong `src/components/ui/` của từng app (đặc thù shadcn — không phải thư viện cài qua npm, mà là code copy vào project) — nếu muốn dùng chung giữa 2 app, copy thủ công sang `packages/ui/src/` và import từ đó thay vì tải riêng ở mỗi app.

### 2.5. Cấu hình `.env` (mỗi app)

```env
# apps/patient-app/.env
VITE_API_BASE_URL=http://localhost:8000/api/v1
VITE_WS_BASE_URL=ws://localhost:8000
VITE_LIVEKIT_URL=ws://localhost:7880
```

### 2.6. `packages/api-client/src/axiosInstance.ts`

```typescript
import axios from "axios";

export function createApiClient(baseURL: string) {
  const instance = axios.create({ baseURL });

  instance.interceptors.request.use((config) => {
    const token = localStorage.getItem("access_token");
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  });

  instance.interceptors.response.use(
    (res) => res,
    (error) => {
      if (error.response?.status === 401) {
        localStorage.removeItem("access_token");
        window.location.href = "/login";
      }
      return Promise.reject(error);
    }
  );

  return instance;
}
```

Mỗi app tự khởi tạo instance với `VITE_API_BASE_URL` của mình:
```typescript
// apps/patient-app/src/api.ts
import { createApiClient } from "@app/api-client";
export const api = createApiClient(import.meta.env.VITE_API_BASE_URL);
```

### 2.7. Routing rỗng + TanStack Query Provider

```bash
pnpm --filter patient-app add react-router-dom @tanstack/react-query zustand
```

```tsx
// apps/patient-app/src/main.tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import "./index.css";

const queryClient = new QueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>
);
```

```tsx
// apps/patient-app/src/App.tsx
import { Routes, Route } from "react-router-dom";

function App() {
  return (
    <Routes>
      <Route path="/" element={<div>Patient App running</div>} />
    </Routes>
  );
}

export default App;
```

### 2.8. Kiểm thử

1. `pnpm --filter patient-app dev` → mở `http://localhost:5173` → thấy "Patient App running".
2. `pnpm --filter doctor-admin-app dev` (chạy port khác, Vite tự chọn) → thấy tương tự.
3. `pnpm --filter @app/types codegen` (backend đang chạy) → kiểm tra `packages/types/api.ts` sinh ra có type `components["schemas"]["UserOut"]` khớp với `schemas/auth.py` bên backend.
4. Test axios: tạm gọi `api.get("/")` (endpoint `GET /` gốc từ Sprint 0 backend) trong `useEffect`, console log ra `{"message": "Backend Running"}` — xác nhận CORS + kết nối OK.

⚠️ **Nhớ bật CORS ở backend** (chưa có trong tài liệu backend trước đó) — thêm vào `app/main.py`:
```python
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:5174"],  # 2 app dev server
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

### 2.9. Checklist hoàn thành Sprint 0

- [ ] Cả 2 app chạy `pnpm dev` được, không lỗi.
- [ ] `packages/types` sinh type thành công từ `openapi.json` backend.
- [ ] `packages/api-client` gọi thử được `GET /` backend, không dính lỗi CORS.
- [ ] Tailwind + shadcn/ui hoạt động ở cả 2 app (test 1 component `<Button>` render đúng style).
- [ ] `.env` mỗi app có đủ `VITE_API_BASE_URL`, `VITE_WS_BASE_URL`, `VITE_LIVEKIT_URL`.

---
## 3. Sprint 1 — Authentication

### 3.1. Mục tiêu
Đăng ký (Patient App: role cố định `patient`; Doctor/Admin App: role `doctor`, biết chờ admin duyệt), đăng nhập, lưu JWT, tự động gắn header, bảo vệ route theo role, tự đăng xuất khi token hết hạn (401).

### 3.2. Lưu JWT ở đâu — quyết định và đánh đổi

Dùng `localStorage`, khớp với thiết kế backend (JWT thuần, không có refresh token, hết hạn sau `ACCESS_TOKEN_EXPIRE_MINUTES = 60`).

> ⚠️ **Đánh đổi cần biết:** `localStorage` dễ bị đọc nếu site dính lỗi XSS (khác với cookie `httpOnly` an toàn hơn). Với quy mô khóa luận và thời hạn token ngắn (60 phút), đây là lựa chọn hợp lý — không cần httpOnly cookie + CSRF token phức tạp. Nếu triển khai thật/production sau này, nên chuyển sang cookie `httpOnly` + backend thêm cơ chế refresh token.

### 3.3. Auth store (Zustand) — dùng chung qua `packages/api-client`

```typescript
// packages/api-client/src/authStore.ts
import { create } from "zustand";
import type { components } from "@app/types/api";

type MeOut = components["schemas"]["MeOut"];

interface AuthState {
  user: MeOut | null;
  isAuthenticated: boolean;
  setAuth: (user: MeOut, token: string) => void;
  logout: () => void;
  hydrate: () => void; // đọc lại từ localStorage lúc reload trang
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,

  setAuth: (user, token) => {
    localStorage.setItem("access_token", token);
    localStorage.setItem("user", JSON.stringify(user));
    set({ user, isAuthenticated: true });
  },

  logout: () => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("user");
    set({ user: null, isAuthenticated: false });
  },

  hydrate: () => {
    const token = localStorage.getItem("access_token");
    const userStr = localStorage.getItem("user");
    if (token && userStr) {
      set({ user: JSON.parse(userStr), isAuthenticated: true });
    }
  },
}));
```

Gọi `hydrate()` 1 lần lúc app khởi động (trong `App.tsx`, `useEffect` rỗng dependency) — để F5 lại trang không bị văng ra `/login`.

### 3.4. `authApi.ts` — hàm gọi API thuần (dùng chung 2 app)

```typescript
// packages/api-client/src/authApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type UserRegister = components["schemas"]["UserRegister"];
type UserOut = components["schemas"]["UserOut"];
type MeOut = components["schemas"]["MeOut"];
type Token = components["schemas"]["Token"];

export function createAuthApi(api: AxiosInstance) {
  return {
    register: (data: UserRegister) =>
      api.post<UserOut>("/auth/register", data).then((r) => r.data),

    login: (email: string, password: string) => {
      // Backend nhận application/x-www-form-urlencoded, field "username" (không phải "email")
      const form = new URLSearchParams();
      form.append("username", email);
      form.append("password", password);
      return api
        .post<Token>("/auth/login", form, {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        })
        .then((r) => r.data);
    },

    me: () => api.get<MeOut>("/auth/me").then((r) => r.data),
  };
}
```

> ⚠️ Lỗi rất hay gặp: `POST /auth/login` bên backend dùng `OAuth2PasswordRequestForm` (form-urlencoded, field tên `username`) — **không phải JSON, không phải field `email`**. Gửi sai định dạng sẽ ra lỗi `422` khó hiểu nếu không để ý điểm này.
>
> `MeOut` (khác `UserOut` dùng cho response đăng ký) có thêm field `approval_status: string | null` — chỉ khác `null` khi `role === "doctor"`. Đây là field auth store cần lưu lại để quyết định điều hướng ở `doctor-admin-app` (mục 3.11).

### 3.5. Patient App — hook & trang Login/Register

```typescript
// apps/patient-app/src/hooks/useAuth.ts
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { createAuthApi, useAuthStore } from "@app/api-client";

const authApi = createAuthApi(api);

export function useLogin() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);

  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      authApi.login(email, password),
    onSuccess: async (token) => {
      localStorage.setItem("access_token", token.access_token); // để authApi.me() gọi được ngay
      const user = await authApi.me();
      setAuth(user, token.access_token);
      navigate("/dashboard"); // Patient App chỉ dành cho role patient — không cần rẽ nhánh
    },
  });
}

export function useRegisterPatient() {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (data: { email: string; password: string; full_name: string }) =>
      authApi.register({ ...data, role: "patient" }),
    onSuccess: () => navigate("/login"),
  });
}
```

**`packages/ui/src/LoginForm.tsx`** — component thuần, **dùng chung cho cả 2 app** (chỉ khác hook gọi nó)

```tsx
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

const schema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z.string().min(6, "Mật khẩu tối thiểu 6 ký tự"),
});
export type LoginFormData = z.infer<typeof schema>;

export function LoginForm({
  onSubmit,
  isPending,
  isError,
  title = "Đăng nhập",
}: {
  onSubmit: (data: LoginFormData) => void;
  isPending: boolean;
  isError: boolean;
  title?: string;
}) {
  const { register, handleSubmit, formState: { errors } } = useForm<LoginFormData>({
    resolver: zodResolver(schema),
  });

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="max-w-sm mx-auto mt-20 space-y-4">
      <h1 className="text-xl font-semibold">{title}</h1>
      <input {...register("email")} placeholder="Email" className="w-full border rounded p-2" />
      {errors.email && <p className="text-red-500 text-sm">{errors.email.message}</p>}

      <input {...register("password")} type="password" placeholder="Mật khẩu" className="w-full border rounded p-2" />
      {errors.password && <p className="text-red-500 text-sm">{errors.password.message}</p>}

      {isError && <p className="text-red-500 text-sm">Sai email hoặc mật khẩu</p>}

      <button type="submit" disabled={isPending} className="w-full bg-blue-600 text-white rounded p-2">
        {isPending ? "Đang đăng nhập..." : "Đăng nhập"}
      </button>
    </form>
  );
}
```

**`apps/patient-app/src/pages/LoginPage.tsx`** — chỉ còn là lớp mỏng nối hook với form dùng chung

```tsx
import { LoginForm } from "@app/ui";
import { useLogin } from "../hooks/useAuth";

export default function LoginPage() {
  const login = useLogin();
  return (
    <LoginForm
      onSubmit={(data) => login.mutate(data)}
      isPending={login.isPending}
      isError={login.isError}
    />
  );
}
```

### 3.6. Bảo vệ route theo role — `RequireAuth` (dùng chung 2 app)

```tsx
// packages/ui/src/RequireAuth.tsx
import { Navigate } from "react-router-dom";
import { useAuthStore } from "@app/api-client";

export function RequireAuth({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: string[];
}) {
  const { user, isAuthenticated } = useAuthStore();

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (allowedRoles && user && !allowedRoles.includes(user.role)) {
    return <Navigate to="/unauthorized" replace />;
  }
  return <>{children}</>;
}
```

Dùng trong router (Patient App):
```tsx
// apps/patient-app/src/App.tsx
<Routes>
  <Route path="/login" element={<LoginPage />} />
  <Route path="/register" element={<RegisterPage />} />
  <Route
    path="/dashboard"
    element={
      <RequireAuth allowedRoles={["patient"]}>
        <DashboardPage />
      </RequireAuth>
    }
  />
</Routes>
```

### 3.7. Doctor/Admin App — khác biệt so với Patient App

3 điểm khác biệt bắt buộc phải xử lý riêng, **không copy nguyên patient sang được**:

1. **Register cố định `role: "doctor"`** — app này không cho chọn role (admin không có form đăng ký công khai, đúng rule backend Sprint 1 chặn `422`).
2. **Sau khi đăng nhập, phải rẽ nhánh theo `approval_status`** — không phải cứ đăng nhập thành công là vào được dashboard (khác hẳn Patient App).
3. **`RequireAuth` cần thêm điều kiện chặn bác sĩ chưa duyệt** vào thẳng URL dashboard (gõ tay địa chỉ), không chỉ chặn lúc login.

**`apps/doctor-admin-app/src/hooks/useAuth.ts`**

```typescript
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { createAuthApi, useAuthStore } from "@app/api-client";

const authApi = createAuthApi(api);

export function useLogin() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);

  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      authApi.login(email, password),
    onSuccess: async (token) => {
      localStorage.setItem("access_token", token.access_token);
      const user = await authApi.me();
      setAuth(user, token.access_token);

      if (user.role === "doctor" && user.approval_status !== "approved") {
        navigate("/pending-approval");
      } else if (user.role === "doctor") {
        navigate("/doctor/dashboard");
      } else {
        navigate("/admin/dashboard"); // admin / super_admin
      }
    },
  });
}

export function useRegisterDoctor() {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (data: { email: string; password: string; full_name: string }) =>
      authApi.register({ ...data, role: "doctor" }),
    onSuccess: () => navigate("/pending-approval-notice"), // trang tĩnh: "đăng ký thành công, chờ admin duyệt"
  });
}
```

**`apps/doctor-admin-app/src/pages/LoginPage.tsx`** — tái dùng `LoginForm` dùng chung, chỉ đổi hook

```tsx
import { LoginForm } from "@app/ui";
import { useLogin } from "../hooks/useAuth";

export default function LoginPage() {
  const login = useLogin();
  return (
    <LoginForm
      onSubmit={(data) => login.mutate(data)}
      isPending={login.isPending}
      isError={login.isError}
      title="Đăng nhập (Bác sĩ / Quản trị viên)"
    />
  );
}
```

**`apps/doctor-admin-app/src/pages/PendingApprovalPage.tsx`** — trang tĩnh, không có ở Patient App

```tsx
import { useAuthStore } from "@app/api-client";

export default function PendingApprovalPage() {
  const user = useAuthStore((s) => s.user);
  const isRejected = user?.approval_status === "rejected";

  return (
    <div className="max-w-md mx-auto mt-20 text-center space-y-3">
      <h1 className="text-xl font-semibold">
        {isRejected ? "Hồ sơ không được duyệt" : "Hồ sơ đang chờ duyệt"}
      </h1>
      <p className="text-gray-600">
        {isRejected
          ? "Hồ sơ bác sĩ của bạn đã bị từ chối. Vui lòng liên hệ quản trị viên."
          : "Tài khoản bác sĩ của bạn đang chờ admin xác nhận. Vui lòng quay lại sau."}
      </p>
    </div>
  );
}
```

**Router Doctor/Admin App** — `RequireAuth` chặn thêm điều kiện `approval_status` ngay ở route guard (không chỉ ở lúc login), để chặn cả trường hợp gõ thẳng URL:

```tsx
// apps/doctor-admin-app/src/App.tsx
import { RequireAuth } from "@app/ui";
import { useAuthStore } from "@app/api-client";
import { Navigate, Routes, Route } from "react-router-dom";

function RequireApprovedDoctor({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (user?.role === "doctor" && user.approval_status !== "approved") {
    return <Navigate to="/pending-approval" replace />;
  }
  return <>{children}</>;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/pending-approval" element={<PendingApprovalPage />} />
      <Route
        path="/doctor/dashboard"
        element={
          <RequireAuth allowedRoles={["doctor"]}>
            <RequireApprovedDoctor>
              <DoctorDashboardPage />
            </RequireApprovedDoctor>
          </RequireAuth>
        }
      />
      <Route
        path="/admin/dashboard"
        element={
          <RequireAuth allowedRoles={["admin", "super_admin"]}>
            <AdminDashboardPage />
          </RequireAuth>
        }
      />
    </Routes>
  );
}
```

### 3.8. Kiểm thử

1. `POST /auth/register` (Patient App) → thấy user mới trong DB, chuyển về `/login`.
2. Đăng nhập sai mật khẩu (cả 2 app) → hiện thông báo lỗi, không crash trắng trang.
3. Đăng nhập đúng (Patient App) → vào `/dashboard`, F5 lại trang → **vẫn còn đăng nhập** (nhờ `hydrate()`).
4. Sửa tay JWT trong localStorage thành chuỗi rác → gọi 1 API bất kỳ → tự động bị logout + đá về `/login` (nhờ interceptor 401).
5. Đăng ký tài khoản `doctor` (Doctor/Admin App) → đăng nhập → thấy trang "đang chờ duyệt", **không** vào được `/doctor/dashboard`.
6. Ở bước 5, thử gõ thẳng URL `/doctor/dashboard` trên thanh địa chỉ → vẫn bị đá về `/pending-approval` (nhờ `RequireApprovedDoctor`, không chỉ chặn lúc login).
7. Duyệt bác sĩ đó bằng `PUT /admin/doctors/{id}/approve` (Postman/Swagger, cần tài khoản admin) → đăng nhập lại bằng bác sĩ đó → vào thẳng `/doctor/dashboard`.

### 3.9. Checklist hoàn thành Sprint 1

- [ ] Đăng ký/đăng nhập chạy được ở cả 2 app, đúng field `username` (không phải `email`) khi gọi `/auth/login`.
- [ ] Token lưu `localStorage`, tự gắn header mọi request qua interceptor.
- [ ] F5 lại trang không bị mất phiên đăng nhập.
- [ ] Token hỏng/hết hạn tự động logout + redirect `/login`.
- [ ] `RequireAuth` chặn đúng theo `allowedRoles` ở từng app.
- [ ] Doctor/Admin App: bác sĩ chưa `approved` bị chặn cả lúc login lẫn khi gõ thẳng URL dashboard.
- [ ] `LoginForm` dùng chung ở `packages/ui` — không có 2 bản code trùng nhau giữa 2 app.

---
## 4. Sprint 2 — Patient (Profile + Dashboard)

### 4.1. Mục tiêu
Trang hồ sơ cá nhân (xem/sửa) và Dashboard cho Patient App. Backend đã hoàn thiện đầy đủ cả 2 (Sprint 2 + Sprint 10 trong `backend-developer-guide.md`) — Sprint này chỉ là **tích hợp**, không có gì phải chờ backend làm thêm.

### 4.2. API tích hợp

| Endpoint | Dùng ở | Ghi chú |
|---|---|---|
| `GET /patients/me` | ProfilePage (xem) | trả `PatientProfileOut` |
| `PUT /patients/me` | ProfilePage (sửa) | nhận `PatientProfileUpdate`, chỉ gửi field đã đổi |
| `GET /patients/dashboard` | DashboardPage | trả `PatientDashboardOut` (đã hoàn thiện thật ở Sprint 10 backend — không còn stub) |

### 4.3. `patientApi.ts`

```typescript
// packages/api-client/src/patientApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type PatientProfileOut = components["schemas"]["PatientProfileOut"];
type PatientProfileUpdate = components["schemas"]["PatientProfileUpdate"];
type PatientDashboardOut = components["schemas"]["PatientDashboardOut"];

export function createPatientApi(api: AxiosInstance) {
  return {
    getProfile: () => api.get<PatientProfileOut>("/patients/me").then((r) => r.data),

    updateProfile: (data: PatientProfileUpdate) =>
      api.put<PatientProfileOut>("/patients/me", data).then((r) => r.data),

    getDashboard: () => api.get<PatientDashboardOut>("/patients/dashboard").then((r) => r.data),
  };
}
```

### 4.4. Hooks

```typescript
// apps/patient-app/src/hooks/usePatient.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createPatientApi } from "@app/api-client";
import type { components } from "@app/types/api";

type PatientProfileUpdate = components["schemas"]["PatientProfileUpdate"];

const patientApi = createPatientApi(api);

export function usePatientProfile() {
  return useQuery({ queryKey: ["patient", "profile"], queryFn: patientApi.getProfile });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: PatientProfileUpdate) => patientApi.updateProfile(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patient", "profile"] });
    },
  });
}

export function usePatientDashboard() {
  return useQuery({ queryKey: ["patient", "dashboard"], queryFn: patientApi.getDashboard });
}
```

> `invalidateQueries` sau khi sửa profile — TanStack Query tự gọi lại `GET /patients/me`, không cần tự set state tay. Đây là lý do chọn TanStack Query thay vì tự viết `useState` + `useEffect` cho mọi API call.

### 4.5. `ProfilePage.tsx` — xem + sửa trong cùng 1 trang (toggle edit mode)

```tsx
// apps/patient-app/src/pages/ProfilePage.tsx
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { usePatientProfile, useUpdateProfile } from "../hooks/usePatient";

const schema = z.object({
  phone_number: z.string().optional(),
  date_of_birth: z.string().optional(), // input type="date" trả về string "YYYY-MM-DD"
  gender: z.string().optional(),
  address: z.string().optional(),
  blood_type: z.string().optional(),
  medical_history: z.string().optional(),
});
type FormData = z.infer<typeof schema>;

export default function ProfilePage() {
  const { data: profile, isLoading } = usePatientProfile();
  const updateProfile = useUpdateProfile();
  const [editing, setEditing] = useState(false);

  const { register, handleSubmit, reset } = useForm<FormData>({ resolver: zodResolver(schema) });

  if (isLoading) return <div>Đang tải...</div>;
  if (!profile) return null;

  const startEdit = () => {
    reset({
      phone_number: profile.phone_number ?? "",
      date_of_birth: profile.date_of_birth ?? "",
      gender: profile.gender ?? "",
      address: profile.address ?? "",
      blood_type: profile.blood_type ?? "",
      medical_history: profile.medical_history ?? "",
    });
    setEditing(true);
  };

  const onSubmit = (data: FormData) => {
    updateProfile.mutate(data, { onSuccess: () => setEditing(false) });
  };

  if (!editing) {
    return (
      <div className="max-w-lg mx-auto mt-10 space-y-2">
        <h1 className="text-xl font-semibold">{profile.full_name}</h1>
        <p className="text-gray-500">{profile.email}</p>
        <p>SĐT: {profile.phone_number ?? "Chưa cập nhật"}</p>
        <p>Ngày sinh: {profile.date_of_birth ?? "Chưa cập nhật"}</p>
        <p>Nhóm máu: {profile.blood_type ?? "Chưa cập nhật"}</p>
        <p>Tiền sử bệnh: {profile.medical_history ?? "Chưa cập nhật"}</p>
        <button onClick={startEdit} className="bg-blue-600 text-white rounded px-4 py-2">
          Chỉnh sửa
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="max-w-lg mx-auto mt-10 space-y-3">
      <input {...register("phone_number")} placeholder="Số điện thoại" className="w-full border rounded p-2" />
      <input {...register("date_of_birth")} type="date" className="w-full border rounded p-2" />
      <input {...register("gender")} placeholder="Giới tính" className="w-full border rounded p-2" />
      <input {...register("address")} placeholder="Địa chỉ" className="w-full border rounded p-2" />
      <input {...register("blood_type")} placeholder="Nhóm máu" className="w-full border rounded p-2" />
      <textarea {...register("medical_history")} placeholder="Tiền sử bệnh" className="w-full border rounded p-2" />

      <div className="flex gap-2">
        <button type="submit" disabled={updateProfile.isPending} className="bg-blue-600 text-white rounded px-4 py-2">
          {updateProfile.isPending ? "Đang lưu..." : "Lưu"}
        </button>
        <button type="button" onClick={() => setEditing(false)} className="border rounded px-4 py-2">
          Huỷ
        </button>
      </div>
    </form>
  );
}
```

### 4.6. `DashboardPage.tsx`

```tsx
// apps/patient-app/src/pages/DashboardPage.tsx
import { Link } from "react-router-dom";
import { usePatientDashboard } from "../hooks/usePatient";

export default function DashboardPage() {
  const { data, isLoading } = usePatientDashboard();

  if (isLoading) return <div>Đang tải...</div>;
  if (!data) return null;

  return (
    <div className="max-w-2xl mx-auto mt-10 space-y-6">
      <div className="grid grid-cols-2 gap-4">
        <div className="border rounded p-4">
          <p className="text-gray-500 text-sm">Số lần khám</p>
          <p className="text-2xl font-semibold">{data.total_visits}</p>
        </div>
      </div>

      <section>
        <h2 className="font-semibold mb-2">Lịch sắp tới</h2>
        {data.upcoming_appointments.length === 0 ? (
          <p className="text-gray-500">Chưa có lịch hẹn nào sắp tới.</p>
        ) : (
          <ul className="space-y-2">
            {data.upcoming_appointments.map((a) => (
              <li key={a.id} className="border rounded p-3">
                <p className="font-medium">{a.doctor_name}</p>
                <p className="text-sm text-gray-500">
                  {new Date(a.scheduled_at).toLocaleString("vi-VN")} — {a.status}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.latest_ai_result && (
        <section className="border rounded p-4 bg-blue-50">
          <h2 className="font-semibold mb-1">Kết quả AI gần nhất</h2>
          <p className="text-sm">{data.latest_ai_result.ai_diagnosis_text}</p>
          <Link
            to={`/medical-records/${data.latest_ai_result.medical_record_id}`}
            className="text-blue-600 text-sm underline"
          >
            Xem chi tiết
          </Link>
        </section>
      )}

      {data.latest_prescription && (
        <section className="border rounded p-4 bg-green-50">
          <h2 className="font-semibold mb-1">Đơn thuốc gần nhất</h2>
          <p className="text-sm">{data.latest_prescription.prescription}</p>
        </section>
      )}
    </div>
  );
}
```

### 4.7. Layout chung — thêm Navbar (cần từ Sprint này vì đã có >1 trang)

```tsx
// apps/patient-app/src/layouts/AppLayout.tsx
import { Link, Outlet } from "react-router-dom";
import { useAuthStore } from "@app/api-client";

export default function AppLayout() {
  const { user, logout } = useAuthStore();

  return (
    <div>
      <nav className="border-b p-4 flex justify-between items-center">
        <div className="flex gap-4">
          <Link to="/dashboard">Dashboard</Link>
          <Link to="/profile">Hồ sơ</Link>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-500">{user?.full_name}</span>
          <button onClick={logout} className="text-sm text-red-600">Đăng xuất</button>
        </div>
      </nav>
      <Outlet />
    </div>
  );
}
```

Cập nhật router — bọc các route cần đăng nhập trong `AppLayout`:
```tsx
// apps/patient-app/src/App.tsx
<Routes>
  <Route path="/login" element={<LoginPage />} />
  <Route path="/register" element={<RegisterPage />} />

  <Route element={<RequireAuth allowedRoles={["patient"]}><AppLayout /></RequireAuth>}>
    <Route path="/dashboard" element={<DashboardPage />} />
    <Route path="/profile" element={<ProfilePage />} />
  </Route>
</Routes>
```

> Đổi cách dùng `RequireAuth` một chút so với Sprint 1: thay vì bọc từng route lẻ, bọc quanh `<AppLayout />` làm route cha (nested routes của React Router v6) — 1 lần kiểm tra quyền cho toàn bộ nhóm route con, không phải lặp lại `RequireAuth` ở mỗi route.

### 4.8. Kiểm thử

1. Đăng nhập patient mới (chưa cập nhật hồ sơ) → `/profile` → mọi field hiện "Chưa cập nhật".
2. Bấm "Chỉnh sửa", điền `phone_number`, `blood_type` → Lưu → quay lại view mode, thấy dữ liệu mới ngay (không cần F5, nhờ `invalidateQueries`).
3. `/dashboard` với patient chưa có appointment/medical_record nào → hiện đúng trạng thái rỗng ("Chưa có lịch hẹn nào sắp tới"), **không** crash trắng trang (khớp với backend đã xử lý `None` an toàn ở Sprint 10).
4. Đặt lịch hẹn (cần Sprint 5 frontend sau này) rồi quay lại `/dashboard` → thấy xuất hiện trong "Lịch sắp tới".
5. Bấm "Đăng xuất" ở Navbar → về `/login`, thử gõ thẳng URL `/dashboard` → bị đá về `/login` (RequireAuth vẫn hoạt động dù đứng ở layout cha).

### 4.9. Checklist hoàn thành Sprint 2

- [ ] `ProfilePage` xem/sửa hoạt động đúng, sửa xong tự cập nhật UI không cần F5.
- [ ] `DashboardPage` xử lý đúng cả 2 trường hợp: có dữ liệu và rỗng hoàn toàn (patient mới).
- [ ] `AppLayout` + nested route hoạt động, `RequireAuth` vẫn chặn đúng dù chuyển sang bọc route cha.
- [ ] Navbar hiện đúng `full_name`, nút đăng xuất xoá token và điều hướng về `/login`.

---
## 5. Sprint 3 — AI Chat

### 5.1. Mục tiêu
Phần "trái tim" sản phẩm: bệnh nhân chọn Digital Twin của 1 bác sĩ, trò chuyện với AI, thấy phản hồi hiện dần theo thời gian thực (streaming), gửi kèm ảnh giữa hội thoại, và lịch sử được lưu lại đầy đủ.

### 5.2. API tích hợp

| Endpoint | Dùng ở | Loại request |
|---|---|---|
| `GET /twins` | Trang chọn bác sĩ AI | GET thường (TanStack Query) |
| `POST /ai/chat/session` | Bắt đầu phiên chat | POST thường |
| `POST /ai/chat/message` | Gửi tin nhắn | **SSE streaming** — không dùng axios |
| `GET /ai/chat/history` | Load lại lịch sử khi vào phòng chat | GET thường |
| `POST /ai/chat/messages/{id}/attachments` | Gửi ảnh trong chat | POST multipart, gọi **sau khi** tin nhắn text đã gửi xong |

### 5.3. Vì sao không dùng axios cho `POST /ai/chat/message`

`EventSource` gốc trình duyệt chỉ hỗ trợ `GET` và không gắn được header — không dùng được cho endpoint SSE yêu cầu `POST` + `Authorization: Bearer`. Dùng `@microsoft/fetch-event-source`:

```bash
pnpm --filter patient-app add @microsoft/fetch-event-source
```

> ⚠️ **Lưu ý bẫy quan trọng:** `fetchEventSource` mặc định **tự retry vô hạn** khi mất kết nối hoặc lỗi — nếu không xử lý `onerror` đúng cách (throw error để dừng), người dùng có thể thấy tin nhắn gửi lặp lại nhiều lần. Code mẫu bên dưới đã xử lý đúng (`throw err` trong `onerror`).

### 5.4. `chatApi.ts`

```typescript
// packages/api-client/src/chatApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type TwinPublicOut = components["schemas"]["TwinPublicOut"];
type ChatSessionOut = components["schemas"]["ChatSessionOut"];
type ChatHistoryOut = components["schemas"]["ChatHistoryOut"];
type MessageAttachmentOut = components["schemas"]["MessageAttachmentOut"];

export function createChatApi(api: AxiosInstance) {
  return {
    listTwins: (specialty?: string) =>
      api.get<TwinPublicOut[]>("/twins", { params: { specialty } }).then((r) => r.data),

    createSession: (twin_id: string) =>
      api.post<ChatSessionOut>("/ai/chat/session", { twin_id }).then((r) => r.data),

    getHistory: (sessionId: string) =>
      api.get<ChatHistoryOut>("/ai/chat/history", { params: { session_id: sessionId } }).then((r) => r.data),

    attachFile: (messageId: string, file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api
        .post<MessageAttachmentOut>(`/ai/chat/messages/${messageId}/attachments`, form, {
          headers: { "Content-Type": "multipart/form-data" },
        })
        .then((r) => r.data);
    },
  };
}
```

### 5.5. Hook streaming — `useSendMessage`

```typescript
// apps/patient-app/src/hooks/useChat.ts
import { useState, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { api } from "../api";
import { createChatApi } from "@app/api-client";

const chatApi = createChatApi(api);

export function useTwins(specialty?: string) {
  return useQuery({ queryKey: ["twins", specialty], queryFn: () => chatApi.listTwins(specialty) });
}

export function useChatHistory(sessionId: string) {
  return useQuery({
    queryKey: ["chat", "history", sessionId],
    queryFn: () => chatApi.getHistory(sessionId),
    enabled: !!sessionId,
  });
}

export function useSendMessage(sessionId: string) {
  const queryClient = useQueryClient();
  const [streamingText, setStreamingText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);

  const send = useCallback(
    async (content: string, file?: File) => {
      setIsStreaming(true);
      setStreamingText("");
      const token = localStorage.getItem("access_token");

      await fetchEventSource(`${import.meta.env.VITE_API_BASE_URL}/ai/chat/message`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ session_id: sessionId, content }),

        async onmessage(ev) {
          if (ev.data === "[DONE]") {
            setIsStreaming(false);

            // Load lại history để lấy id tin nhắn user vừa gửi (SSE không trả id trực tiếp)
            const history = await chatApi.getHistory(sessionId);
            if (file) {
              const lastUserMsg = [...history.messages].reverse().find((m) => m.role === "user");
              if (lastUserMsg) await chatApi.attachFile(lastUserMsg.id, file);
            }
            queryClient.invalidateQueries({ queryKey: ["chat", "history", sessionId] });
            return;
          }
          setStreamingText((prev) => prev + ev.data);
        },

        onerror(err) {
          setIsStreaming(false);
          throw err; // BẮT BUỘC throw — không thì fetchEventSource tự retry vô hạn (xem mục 5.3)
        },
      });
    },
    [sessionId, queryClient]
  );

  return { send, streamingText, isStreaming };
}
```

> **Vì sao đính kèm ảnh SAU khi gửi text xong** (không phải cùng lúc): endpoint `POST /ai/chat/message` là JSON body cho luồng SSE — không nhận file. Backend cố tình tách `POST /ai/chat/messages/{id}/attachments` thành endpoint riêng (xem `backend-developer-guide.md`, Sprint 3, mục 5.3). Nên UX ở đây: chọn ảnh → gõ text → bấm gửi → chờ AI trả lời xong → ảnh tự động gắn vào đúng tin nhắn user vừa gửi (người dùng không thấy độ trễ này vì nó xảy ra ngay sau khi bong bóng chat text đã hiện xong).

### 5.6. `TwinSelectPage.tsx` — chọn bác sĩ AI trước khi chat

```tsx
// apps/patient-app/src/pages/TwinSelectPage.tsx
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTwins } from "../hooks/useChat";
import { api } from "../api";
import { createChatApi } from "@app/api-client";

const chatApi = createChatApi(api);

export default function TwinSelectPage() {
  const { data: twins, isLoading } = useTwins();
  const navigate = useNavigate();

  const createSession = useMutation({
    mutationFn: (twinId: string) => chatApi.createSession(twinId),
    onSuccess: (session) => navigate(`/chat/${session.id}`),
  });

  if (isLoading) return <div>Đang tải danh sách bác sĩ AI...</div>;

  return (
    <div className="max-w-2xl mx-auto mt-10 grid gap-4">
      {twins?.map((twin) => (
        <button
          key={twin.id}
          onClick={() => createSession.mutate(twin.id)}
          disabled={createSession.isPending}
          className="border rounded p-4 text-left hover:bg-gray-50"
        >
          <p className="font-semibold">{twin.twin_name}</p>
          <p className="text-sm text-gray-500">{twin.doctor_full_name} — {twin.specialty}</p>
          <p className="text-sm text-yellow-600">★ {twin.rating}</p>
        </button>
      ))}
    </div>
  );
}
```

### 5.7. `ChatBubble.tsx` — component dùng chung, hiện text + ảnh đính kèm

```tsx
// packages/ui/src/ChatBubble.tsx
export function ChatBubble({
  role,
  content,
  attachments = [],
}: {
  role: "user" | "assistant";
  content: string;
  attachments?: { file_url: string; file_type: string }[];
}) {
  const isUser = role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[75%] rounded-2xl p-3 ${
          isUser ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-900"
        }`}
      >
        {content && <p className="whitespace-pre-wrap">{content}</p>}
        {attachments.map((a, i) =>
          a.file_type.startsWith("image/") ? (
            <img key={i} src={a.file_url} alt="attachment" className="mt-2 rounded max-w-full" />
          ) : null
        )}
      </div>
    </div>
  );
}
```

### 5.8. `ChatPage.tsx` — trang chat chính

```tsx
// apps/patient-app/src/pages/ChatPage.tsx
import { useState, useRef, useEffect } from "react";
import { useParams } from "react-router-dom";
import { ChatBubble } from "@app/ui";
import { useChatHistory, useSendMessage } from "../hooks/useChat";

export default function ChatPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { data: history } = useChatHistory(sessionId!);
  const { send, streamingText, isStreaming } = useSendMessage(sessionId!);

  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | undefined>();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history, streamingText]);

  const handleSend = () => {
    if (!input.trim() || isStreaming) return;
    send(input, file);
    setInput("");
    setFile(undefined);
  };

  return (
    <div className="max-w-2xl mx-auto flex flex-col h-[calc(100vh-64px)]">
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {history?.messages.map((m) => (
          <ChatBubble key={m.id} role={m.role as "user" | "assistant"} content={m.content} attachments={m.attachments} />
        ))}
        {isStreaming && <ChatBubble role="assistant" content={streamingText || "..."} />}
        <div ref={bottomRef} />
      </div>

      <div className="border-t p-4 space-y-2">
        {file && (
          <div className="text-sm text-gray-500 flex items-center gap-2">
            📎 {file.name}
            <button onClick={() => setFile(undefined)} className="text-red-500">✕</button>
          </div>
        )}
        <div className="flex gap-2">
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => setFile(e.target.files?.[0])}
            className="hidden"
            id="chat-file-input"
          />
          <label htmlFor="chat-file-input" className="border rounded px-3 py-2 cursor-pointer">📎</label>

          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSend()}
            placeholder="Mô tả triệu chứng..."
            className="flex-1 border rounded p-2"
          />
          <button
            onClick={handleSend}
            disabled={isStreaming}
            className="bg-blue-600 text-white rounded px-4 disabled:opacity-50"
          >
            {isStreaming ? "..." : "Gửi"}
          </button>
        </div>
      </div>
    </div>
  );
}
```

Router bổ sung:
```tsx
// apps/patient-app/src/App.tsx — thêm 2 route vào nhóm RequireAuth đã có từ Sprint 2
<Route path="/chat" element={<TwinSelectPage />} />
<Route path="/chat/:sessionId" element={<ChatPage />} />
```

### 5.9. Kiểm thử

1. `/chat` → thấy danh sách Digital Twin (cần backend đã có ít nhất 1 twin `is_active = true`, xem Module Digital Twin trong `backend-developer-guide.md`).
2. Bấm chọn 1 twin → chuyển sang `/chat/{sessionId}`, phòng chat rỗng.
3. Gõ 1 câu hỏi, bấm Gửi → thấy chữ AI hiện **dần dần** (không phải chờ xong mới hiện cả cục) — xác nhận `fetchEventSource` hoạt động đúng.
4. F5 lại trang `/chat/{sessionId}` → lịch sử vẫn còn (load lại từ `GET /ai/chat/history`).
5. Gửi 1 tin nhắn kèm ảnh (bấm 📎 chọn ảnh trước khi gửi) → sau khi AI trả lời xong, F5 lại trang → thấy ảnh hiện đúng trong bong bóng chat của tin nhắn user đó (không phải bong bóng AI).
6. Ngắt mạng giữa chừng lúc đang stream (tắt backend) → xác nhận **không** thấy tin nhắn lặp lại nhiều lần (test đúng bẫy `onerror` ở mục 5.3).
7. Test twin có `system_prompt` khác nhau (nếu backend đã có ≥ 2 twin) → xác nhận văn phong AI trả lời khác nhau rõ rệt.

### 5.10. Checklist hoàn thành Sprint 3

- [ ] `TwinSelectPage` hiện đúng danh sách twin, tạo session và điều hướng đúng.
- [ ] Chat streaming hiện chữ dần, không phải chờ toàn bộ mới hiện.
- [ ] Lịch sử load lại đúng sau F5, đúng thứ tự thời gian.
- [ ] Gửi ảnh trong chat hoạt động, ảnh gắn đúng vào tin nhắn user (không lẫn sang tin nhắn assistant).
- [ ] `onerror` xử lý đúng — mất kết nối giữa chừng không gây lặp tin nhắn.
- [ ] Scroll tự động xuống cuối khi có tin nhắn mới hoặc đang stream.

---
## 6. Sprint 4 — Upload ảnh & phân tích AI Vision

### 6.1. Mục tiêu

Bệnh nhân upload ảnh triệu chứng (da, vết thương, X-quang, kết quả xét nghiệm dạng ảnh...) để AI Vision **phân tích sâu** — không chỉ lưu file như Sprint 3 — và nhận về chẩn đoán sơ bộ có cấu trúc (mức độ tin cậy, các dấu hiệu nhận diện được), được lưu lại thành 1 bệnh án (`medical_records`) để bác sĩ thật xem lại và kết luận chính thức ở sprint sau.

> ⚠️ **Dễ nhầm với Sprint 3 — phân biệt rõ trước khi code:**

| | Sprint 3 — đính ảnh vào tin nhắn | Sprint 4 — upload & phân tích |
|---|---|---|
| Endpoint | `POST /ai/chat/messages/{id}/attachments` | `POST /ai/upload-image` |
| Mục đích | Minh hoạ thêm cho câu chat đã gõ | AI **thực sự phân tích** ảnh bằng Llama Vision |
| Lưu vào bảng | `message_attachments` | `medical_records` |
| Trả về | `MessageAttachmentOut` (chỉ có `file_url`) | `MedicalRecordOut` (chẩn đoán + `confidence` + `key_symptoms`) |
| Bắt buộc có session chat trước? | Có (`message_id` phải tồn tại) | Không — có thể upload độc lập, `chat_session_id` là tuỳ chọn |

### 6.2. API tích hợp

| Endpoint | Dùng ở | Loại request |
|---|---|---|
| `POST /ai/upload-image` | Trang phân tích ảnh | POST `multipart/form-data`, field `file` + `twin_id` + `chat_session_id?` |

### 6.3. `medicalApi.ts`

```typescript
// packages/api-client/src/medicalApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type MedicalRecordOut = components["schemas"]["MedicalRecordOut"];

export function createMedicalApi(api: AxiosInstance) {
  return {
    uploadImage: (file: File, twinId: string, chatSessionId?: string) => {
      const form = new FormData();
      form.append("file", file);
      form.append("twin_id", twinId);
      if (chatSessionId) form.append("chat_session_id", chatSessionId);

      return api
        .post<MedicalRecordOut>("/ai/upload-image", form, {
          headers: { "Content-Type": "multipart/form-data" },
          timeout: 60_000, // Llama Vision phân tích chậm hơn 1 request thường (10-15s+), timeout mặc định của axios (thường 10s ở axiosInstance.ts Sprint 0) không đủ
        })
        .then((r) => r.data);
    },
  };
}
```

> **Vì sao override `timeout` riêng cho call này:** `axiosInstance.ts` (Sprint 0) đặt timeout mặc định ngắn (10s) cho các API thường. Vision phân tích ảnh thường mất 10-20s tuỳ độ tải server — nếu dùng timeout mặc định, người dùng sẽ thấy lỗi timeout giả trong khi ảnh vẫn đang được xử lý phía backend. Ghi đè `timeout` ngay tại request thay vì tăng timeout toàn cục để các API khác (login, profile...) vẫn fail nhanh khi thật sự có sự cố mạng.

### 6.4. `useUploadImage` hook

Dùng `useMutation` bình thường (không cần streaming — đây là 1 request/response duy nhất, chỉ là chờ lâu hơn), validate file phía client trước khi gọi API để fail nhanh thay vì đợi lên server rồi mới báo lỗi `400`.

```typescript
// apps/patient-app/src/hooks/useMedicalRecord.ts
import { useMutation } from "@tanstack/react-query";
import { api } from "../api";
import { createMedicalApi } from "@app/api-client";

const medicalApi = createMedicalApi(api);

const MAX_SIZE_BYTES = 10 * 1024 * 1024; // khớp giới hạn 10MB phía backend
const ALLOWED_TYPES = ["image/jpeg", "image/png"];

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) return "Chỉ chấp nhận ảnh JPEG hoặc PNG.";
  if (file.size > MAX_SIZE_BYTES) return "Ảnh vượt quá 10MB.";
  return null;
}

export function useUploadImage() {
  return useMutation({
    mutationFn: ({ file, twinId, chatSessionId }: { file: File; twinId: string; chatSessionId?: string }) =>
      medicalApi.uploadImage(file, twinId, chatSessionId),
  });
}
```

### 6.5. `AIResultCard.tsx` — component dùng chung hiển thị kết quả phân tích

```tsx
// packages/ui/src/AIResultCard.tsx
export function AIResultCard({
  imageUrl,
  diagnosisText,
  confidence,
  keySymptoms,
}: {
  imageUrl?: string;
  diagnosisText: string;
  confidence?: number;
  keySymptoms?: string[];
}) {
  return (
    <div className="border rounded-lg p-4 space-y-3 bg-white">
      {imageUrl && (
        <img src={imageUrl} alt="Ảnh đã phân tích" className="w-full max-h-64 object-contain rounded bg-gray-50" />
      )}

      <div>
        <p className="text-sm font-medium text-gray-500">Nhận định sơ bộ từ AI</p>
        <p className="whitespace-pre-wrap">{diagnosisText}</p>
      </div>

      {typeof confidence === "number" && (
        <div>
          <div className="flex justify-between text-sm text-gray-500 mb-1">
            <span>Độ tin cậy</span>
            <span>{Math.round(confidence * 100)}%</span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-2">
            <div className="bg-blue-600 h-2 rounded-full" style={{ width: `${confidence * 100}%` }} />
          </div>
        </div>
      )}

      {keySymptoms && keySymptoms.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {keySymptoms.map((s, i) => (
            <span key={i} className="text-xs bg-yellow-50 text-yellow-800 rounded-full px-2 py-1">
              {s}
            </span>
          ))}
        </div>
      )}

      <p className="text-xs text-gray-400">
        Đây là gợi ý sơ bộ từ AI, không thay thế chẩn đoán chính thức của bác sĩ.
      </p>
    </div>
  );
}
```

### 6.6. `ImageAnalysisPage.tsx`

```tsx
// apps/patient-app/src/pages/ImageAnalysisPage.tsx
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { AIResultCard } from "@app/ui";
import { useTwins } from "../hooks/useChat";
import { useUploadImage, validateImageFile } from "../hooks/useMedicalRecord";

export default function ImageAnalysisPage() {
  // Nếu điều hướng tới từ ChatPage (mục 6.7), nhận sẵn twinId/chatSessionId qua router state
  const location = useLocation() as { state?: { twinId?: string; chatSessionId?: string } };

  const { data: twins } = useTwins();
  const [twinId, setTwinId] = useState(location.state?.twinId ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const upload = useUploadImage();

  const handleFileChange = (f: File | undefined) => {
    if (!f) return;
    const err = validateImageFile(f);
    setClientError(err);
    setFile(err ? null : f);
  };

  const handleSubmit = () => {
    if (!file || !twinId) return;
    upload.mutate({ file, twinId, chatSessionId: location.state?.chatSessionId });
  };

  return (
    <div className="max-w-xl mx-auto mt-8 space-y-4">
      <h1 className="text-xl font-semibold">Phân tích ảnh triệu chứng bằng AI</h1>

      <div>
        <label className="text-sm text-gray-600">Chọn bác sĩ AI phân tích</label>
        <select
          value={twinId}
          onChange={(e) => setTwinId(e.target.value)}
          disabled={!!location.state?.twinId}
          className="w-full border rounded p-2 mt-1"
        >
          <option value="">-- Chọn Digital Twin --</option>
          {twins?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.twin_name} — {t.specialty}
            </option>
          ))}
        </select>
      </div>

      <div>
        <input
          type="file"
          accept="image/jpeg,image/png"
          onChange={(e) => handleFileChange(e.target.files?.[0])}
        />
        {clientError && <p className="text-red-500 text-sm mt-1">{clientError}</p>}
      </div>

      <button
        onClick={handleSubmit}
        disabled={!file || !twinId || upload.isPending}
        className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50"
      >
        {upload.isPending ? "Đang phân tích... (có thể mất 10-20s)" : "Phân tích ảnh"}
      </button>

      {upload.isError && (
        <p className="text-red-500 text-sm">
          Không thể phân tích ảnh. Kiểm tra lại định dạng ảnh hoặc thử lại sau.
        </p>
      )}

      {upload.isSuccess && (
        <AIResultCard
          imageUrl={upload.data.ai_result_metadata?.analyzed_images?.[0]}
          diagnosisText={upload.data.ai_diagnosis_text ?? ""}
          confidence={upload.data.ai_result_metadata?.confidence}
          keySymptoms={upload.data.ai_result_metadata?.key_symptoms}
        />
      )}
    </div>
  );
}
```

### 6.7. Lối vào từ `ChatPage` — nút "Phân tích chuyên sâu"

Thêm 1 nút trong `ChatPage.tsx` (Sprint 3, mục 5.8) cạnh nút gửi ảnh thường, điều hướng sang trang phân tích với `twin_id` của session hiện tại đã truyền sẵn — tránh bệnh nhân phải chọn lại twin.

```tsx
// apps/patient-app/src/pages/ChatPage.tsx — bổ sung vào phần import và JSX đã có ở Sprint 3
import { useNavigate } from "react-router-dom";
// ...
const navigate = useNavigate();
// ...
<button
  onClick={() => navigate("/analyze", { state: { twinId: /* twin_id của session hiện tại */ twinIdFromSession, chatSessionId: sessionId } })}
  className="border rounded px-3 py-2 text-sm"
>
  🔬 Phân tích chuyên sâu
</button>
```

> ⚠️ **Ghi chú kỹ thuật:** `GET /ai/chat/history` (Sprint 3) không trả `twin_id` trong response — chỉ `POST /ai/chat/session` trả field này lúc tạo session. Nên `TwinSelectPage.tsx` (Sprint 3, mục 5.6) cần sửa nhỏ: khi `onSuccess`, truyền thêm `state: { twinId: session.twin_id }` vào `navigate(`/chat/${session.id}`, { state: ... })`, rồi `ChatPage` đọc lại bằng `useLocation().state?.twinId` để có `twinIdFromSession` ở trên. Nếu người dùng F5 lại trang chat, `state` sẽ mất — khi đó nút "Phân tích chuyên sâu" nên tạm ẩn hoặc disable (nằm ngoài phạm vi ví dụ code rút gọn ở đây, cần tự bổ sung `twinIdFromSession ? ... : null` khi làm thật).

### 6.8. Router — thêm route `/analyze`

```tsx
// apps/patient-app/src/App.tsx
<Route path="/analyze" element={<ImageAnalysisPage />} />
```

Thêm link "Phân tích ảnh triệu chứng" vào `DashboardPage` (Sprint 2, mục 4.6) hoặc Navbar, trỏ tới `/analyze` — để bệnh nhân dùng tính năng này độc lập, không bắt buộc phải vào chat trước.

### 6.9. Kiểm thử

1. Vào `/analyze` trực tiếp từ Dashboard (không qua chat) → chọn twin, chọn ảnh JPEG hợp lệ, bấm "Phân tích ảnh" → sau vài giây thấy `AIResultCard` hiện đúng ảnh, chẩn đoán, % độ tin cậy, và các thẻ triệu chứng.
2. Chọn file `.pdf` → xác nhận `validateImageFile()` chặn ngay phía client, không gọi API (kiểm tra Network tab không thấy request nào bắn đi).
3. Chọn ảnh > 10MB → xác nhận bị chặn client-side với đúng thông báo, không đợi tới khi backend trả `400`.
4. Từ `ChatPage`, bấm "🔬 Phân tích chuyên sâu" → xác nhận `twinId` được điền sẵn đúng theo twin của session hiện tại, dropdown bị khoá (không cho đổi twin giữa chừng).
5. Tắt tạm Llama Vision server phía backend → upload ảnh vẫn nhận `201` (theo thiết kế "graceful degradation" của backend, mục 7.8) với `ai_diagnosis_text` là câu fallback — xác nhận FE hiển thị đúng câu fallback này, không coi đó là lỗi (`upload.isError` phải là `false`).
6. Kiểm tra bằng tay: sau khi phân tích thành công, vào MinIO Console → xác nhận ảnh vừa upload có trong bucket `medical-images`, và URL trong `AIResultCard` mở được trực tiếp.

### 6.10. Checklist hoàn thành Sprint 4

- [ ] `/analyze` hoạt động độc lập (không cần vào chat trước), chọn twin + ảnh + phân tích thành công.
- [ ] File không hợp lệ (sai định dạng / quá dung lượng) bị chặn ngay phía client trước khi gọi API.
- [ ] `timeout` riêng cho `uploadImage` đủ dài, không báo lỗi timeout giả trong lúc Vision đang xử lý.
- [ ] Vào từ `ChatPage` bằng nút "Phân tích chuyên sâu" → điền sẵn đúng `twinId` + `chatSessionId`, không phải chọn lại.
- [ ] `AIResultCard` hiển thị đúng ảnh, chẩn đoán, % tin cậy, và các triệu chứng — kể cả khi backend trả kết quả fallback (Llama Vision lỗi/offline).
- [ ] Có disclaimer rõ ràng "không thay thế chẩn đoán bác sĩ" hiển thị cùng kết quả AI.

---
## 7. Sprint 5 — Appointment (đặt lịch khám)

### 7.1. Mục tiêu

Bệnh nhân đặt lịch khám với bác sĩ (tự động link tới phiên chat Digital Twin trước đó nếu có), theo dõi trạng thái lịch hẹn, huỷ lịch. Bác sĩ (Doctor/Admin App) xem danh sách lịch hẹn của mình, xác nhận/từ chối/hoàn thành. Cả hai bên nhận **thông báo real-time qua WebSocket** ngay khi trạng thái đổi, không cần refresh trang.

### 7.2. ⚠️ Cần bổ sung nhỏ ở backend trước khi làm Sprint này

`POST /appointments` bắt buộc `doctor_id` trong request body (xem `backend-developer-guide.md`, mục 8.3), nhưng `TwinPublicOut` — schema duy nhất mà bệnh nhân được phép đọc để biết có những bác sĩ nào (`GET /twins`, dùng từ Sprint 3) — **không có field `doctor_id`**, chỉ có `doctor_full_name` dạng chuỗi:

```python
class TwinPublicOut(BaseModel):
    id: UUID
    twin_name: str
    doctor_full_name: str   # ← chỉ có tên, không có ID để đặt lịch
    specialty: str
    rating: float
    avatar_config: dict | None
```

Không có endpoint public nào khác trả về `doctor_id` cho bệnh nhân (các endpoint `/doctors/...` hiện có đều yêu cầu role `doctor`/`admin`). Nếu không sửa, FE **không thể** biết `doctor_id` để gọi `POST /appointments`.

**Đề xuất fix (1 dòng, không phá vỡ hợp đồng cũ):** thêm `doctor_id: UUID` vào `TwinPublicOut` phía backend:

```python
class TwinPublicOut(BaseModel):
    id: UUID
    doctor_id: UUID  # bổ sung — cần để patient đặt lịch (Sprint 5)
    twin_name: str
    doctor_full_name: str
    specialty: str
    rating: float
    avatar_config: dict | None
```

và thêm `doctor_id=twin.doctor_id` khi map ở `twin_repository.py`/service tương ứng. Đây là thay đổi an toàn (chỉ thêm field, không đổi field cũ) nên không ảnh hưởng code Sprint 3/4 đã viết. Toàn bộ phần dưới đây giả định field này đã có. Cập nhật lại `packages/types` (chạy lại `openapi-typescript`, Sprint 0 mục 2.3) sau khi backend deploy thay đổi này.

### 7.3. API tích hợp

| Endpoint | Dùng ở | Loại request |
|---|---|---|
| `POST /appointments` | Patient — `BookAppointmentPage` | POST thường |
| `GET /appointments` | Cả 2 app — danh sách lịch (tự lọc theo role) | GET, TanStack Query |
| `GET /appointments/{id}` | Chi tiết 1 lịch (dùng khi cần) | GET |
| `PUT /appointments/{id}/status` | Patient (huỷ) / Doctor (xác nhận, huỷ, hoàn thành) | PUT |
| `DELETE /appointments/{id}` | Patient — huỷ lịch còn `pending` | DELETE |
| `WS /ws/appointments?token=...` | Cả 2 app — nhận sự kiện real-time | WebSocket thuần, không qua axios |

### 7.4. WebSocket — vì sao token nằm ở query param, không phải header

`WebSocket` API gốc của trình duyệt **không cho set custom header** lúc bắt tay (handshake) — khác với `fetch`/`axios`. Vì vậy backend thiết kế nhận token qua query string (`?token=...`) thay vì `Authorization` header. Đây là lý do kết nối WS **không** đi qua `axiosInstance.ts` (Sprint 0) — phải tự dựng URL và tự đọc token từ `localStorage`.

> ⚠️ Token nằm trong query string đồng nghĩa nó có thể lộ ra trong log truy cập (access log) của reverse proxy/CDN — chấp nhận được cho phạm vi khoá luận, nhưng nếu triển khai thật nên cân nhắc đổi sang short-lived WS ticket riêng thay vì tái dùng thẳng `access_token`.

### 7.5. `appointmentApi.ts` — dùng chung 2 app

```typescript
// packages/api-client/src/appointmentApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type AppointmentOut = components["schemas"]["AppointmentOut"];
type AppointmentCreate = components["schemas"]["AppointmentCreate"];

interface StatusUpdatePayload {
  status: "confirmed" | "completed" | "cancelled";
  cancel_reason?: string;
}

export function createAppointmentApi(api: AxiosInstance) {
  return {
    create: (payload: AppointmentCreate) =>
      api.post<AppointmentOut>("/appointments", payload).then((r) => r.data),

    list: (params?: { status?: string; from_date?: string; to_date?: string }) =>
      api.get<AppointmentOut[]>("/appointments", { params }).then((r) => r.data),

    getById: (id: string) => api.get<AppointmentOut>(`/appointments/${id}`).then((r) => r.data),

    updateStatus: (id: string, payload: StatusUpdatePayload) =>
      api.put<AppointmentOut>(`/appointments/${id}/status`, payload).then((r) => r.data),

    remove: (id: string) => api.delete(`/appointments/${id}`),
  };
}
```

### 7.6. `appointmentSocket.ts` + hook `useAppointmentSocket` — dùng chung 2 app

```typescript
// packages/api-client/src/appointmentSocket.ts
type AppointmentEvent = { event: string; appointment_id: string };

export function connectAppointmentSocket(
  wsBaseUrl: string,
  onEvent: (data: AppointmentEvent) => void
): WebSocket {
  const token = localStorage.getItem("access_token");
  const socket = new WebSocket(`${wsBaseUrl}/ws/appointments?token=${token}`);

  socket.onmessage = (msg) => {
    try {
      onEvent(JSON.parse(msg.data));
    } catch {
      // bỏ qua frame không phải JSON hợp lệ
    }
  };

  return socket;
}
```

```typescript
// apps/patient-app/src/hooks/useAppointmentSocket.ts (giống hệt bên doctor-admin-app, chỉ khác đường import "../api")
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { connectAppointmentSocket } from "@app/api-client";

export function useAppointmentSocket() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = connectAppointmentSocket(import.meta.env.VITE_WS_BASE_URL, (data) => {
      // Không cần biết chi tiết payload — cứ có sự kiện appointment_* là refetch lại danh sách
      if (data.event.startsWith("appointment_") || data.event === "new_appointment") {
        queryClient.invalidateQueries({ queryKey: ["appointments"] });
      }
    });

    return () => socket.close();
  }, [queryClient]);
}
```

> Gọi hook này 1 lần ở component cấp cao (`AppLayout`, Sprint 2 mục 4.7) — không gọi riêng lẻ trong từng page, tránh mở nhiều kết nối WS trùng lặp khi điều hướng qua lại giữa các trang.

### 7.7. Patient App

#### 7.7.1. `useAppointments.ts`

```typescript
// apps/patient-app/src/hooks/useAppointments.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createAppointmentApi } from "@app/api-client";

const appointmentApi = createAppointmentApi(api);

export function useMyAppointments(status?: string) {
  return useQuery({
    queryKey: ["appointments", status],
    queryFn: () => appointmentApi.list(status ? { status } : {}),
  });
}

export function useCreateAppointment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: appointmentApi.create,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["appointments"] }),
  });
}

export function useCancelAppointment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: "pending" | "confirmed"; reason?: string }) =>
      status === "pending"
        ? appointmentApi.remove(id) // DELETE — lịch chưa ai xác nhận
        : appointmentApi.updateStatus(id, { status: "cancelled", cancel_reason: reason }), // PUT — đã confirmed
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["appointments"] }),
  });
}
```

> Lý do gộp 2 cách huỷ (`DELETE` vs `PUT status=cancelled`) vào chung 1 hook `useCancelAppointment`: UI chỉ cần biết "huỷ lịch này", không cần tự nhớ quy tắc `DELETE` chỉ áp dụng cho `pending` — logic chọn đúng method nằm gọn trong hook, khớp đúng phân biệt đã nêu ở `backend-developer-guide.md` mục 8.3.

#### 7.7.2. `BookAppointmentPage.tsx`

```tsx
// apps/patient-app/src/pages/BookAppointmentPage.tsx
import { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useTwins } from "../hooks/useChat";
import { useCreateAppointment } from "../hooks/useAppointments";

export default function BookAppointmentPage() {
  // Nếu đến từ ChatPage, nhận sẵn twinId + chatSessionId (cùng cơ chế router state đã dùng ở Sprint 4, mục 6.7)
  const location = useLocation() as { state?: { twinId?: string; chatSessionId?: string } };
  const navigate = useNavigate();

  const { data: twins } = useTwins();
  const [twinId, setTwinId] = useState(location.state?.twinId ?? "");
  const [scheduledAt, setScheduledAt] = useState("");
  const [reason, setReason] = useState("");
  const createAppointment = useCreateAppointment();

  const selectedTwin = twins?.find((t) => t.id === twinId);

  const handleSubmit = () => {
    if (!selectedTwin || !scheduledAt) return;
    createAppointment.mutate(
      {
        doctor_id: selectedTwin.doctor_id, // cần backend đã bổ sung field này (mục 7.2)
        chat_session_id: location.state?.chatSessionId,
        scheduled_at: new Date(scheduledAt).toISOString(),
        duration_minutes: 30,
        reason,
      },
      { onSuccess: () => navigate("/appointments") }
    );
  };

  return (
    <div className="max-w-xl mx-auto mt-8 space-y-4">
      <h1 className="text-xl font-semibold">Đặt lịch khám</h1>

      <div>
        <label className="text-sm text-gray-600">Chọn bác sĩ</label>
        <select
          value={twinId}
          onChange={(e) => setTwinId(e.target.value)}
          disabled={!!location.state?.twinId}
          className="w-full border rounded p-2 mt-1"
        >
          <option value="">-- Chọn bác sĩ --</option>
          {twins?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.doctor_full_name} — {t.specialty}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="text-sm text-gray-600">Thời gian khám</label>
        <input
          type="datetime-local"
          value={scheduledAt}
          min={new Date().toISOString().slice(0, 16)} // chặn chọn quá khứ ngay ở UI, khớp lỗi 422 phía backend
          onChange={(e) => setScheduledAt(e.target.value)}
          className="w-full border rounded p-2 mt-1"
        />
      </div>

      <div>
        <label className="text-sm text-gray-600">Lý do khám</label>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="w-full border rounded p-2 mt-1"
          rows={3}
          placeholder="Mô tả ngắn gọn triệu chứng..."
        />
      </div>

      {createAppointment.isError && (
        <p className="text-red-500 text-sm">Không đặt được lịch. Kiểm tra lại thời gian đã chọn.</p>
      )}

      <button
        onClick={handleSubmit}
        disabled={!twinId || !scheduledAt || createAppointment.isPending}
        className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50"
      >
        {createAppointment.isPending ? "Đang đặt lịch..." : "Xác nhận đặt lịch"}
      </button>
    </div>
  );
}
```

#### 7.7.3. `MyAppointmentsPage.tsx`

```tsx
// apps/patient-app/src/pages/MyAppointmentsPage.tsx
import { useMyAppointments, useCancelAppointment } from "../hooks/useAppointments";

const STATUS_LABEL: Record<string, string> = {
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  completed: "Đã hoàn thành",
  cancelled: "Đã huỷ",
};

const STATUS_COLOR: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-800",
  confirmed: "bg-green-100 text-green-800",
  completed: "bg-gray-100 text-gray-700",
  cancelled: "bg-red-100 text-red-700",
};

export default function MyAppointmentsPage() {
  const { data: appointments, isLoading } = useMyAppointments();
  const cancel = useCancelAppointment();

  if (isLoading) return <div className="p-6">Đang tải...</div>;

  return (
    <div className="max-w-2xl mx-auto mt-8 space-y-3">
      <h1 className="text-xl font-semibold">Lịch khám của tôi</h1>

      {appointments?.length === 0 && <p className="text-gray-500">Chưa có lịch khám nào.</p>}

      {appointments?.map((a) => (
        <div key={a.id} className="border rounded p-4 flex justify-between items-start">
          <div>
            <p className="font-medium">{new Date(a.scheduled_at).toLocaleString("vi-VN")}</p>
            <p className="text-sm text-gray-500">{a.reason}</p>
            <span className={`inline-block mt-1 text-xs rounded-full px-2 py-1 ${STATUS_COLOR[a.status]}`}>
              {STATUS_LABEL[a.status]}
            </span>
          </div>

          {(a.status === "pending" || a.status === "confirmed") && (
            <button
              onClick={() => cancel.mutate({ id: a.id, status: a.status })}
              disabled={cancel.isPending}
              className="text-red-500 text-sm hover:underline"
            >
              Huỷ lịch
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
```

### 7.8. Doctor/Admin App — khác biệt so với Patient App

Bác sĩ dùng lại **cùng** `appointmentApi.ts` và `useAppointmentSocket` (mục 7.6), chỉ khác trang hiển thị và hành động cho phép — vì `GET /appointments` đã tự lọc theo role phía backend (bác sĩ chỉ thấy lịch của chính mình), và quy tắc chuyển trạng thái (`pending → confirmed`, `confirmed → completed`) chỉ `doctor` mới gọi được (backend đã chặn ở `AppointmentService.update_status()`, nhưng FE vẫn nên ẩn nút cho đúng vai trò, tránh gọi API rồi nhận `403`).

```tsx
// apps/doctor-admin-app/src/pages/AppointmentRequestsPage.tsx
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createAppointmentApi } from "@app/api-client";

const appointmentApi = createAppointmentApi(api);

const NEXT_ACTION: Record<string, { label: string; status: "confirmed" | "completed" | "cancelled" }[]> = {
  pending: [
    { label: "Xác nhận", status: "confirmed" },
    { label: "Từ chối", status: "cancelled" },
  ],
  confirmed: [
    { label: "Hoàn thành", status: "completed" },
    { label: "Huỷ", status: "cancelled" },
  ],
};

export default function AppointmentRequestsPage() {
  const queryClient = useQueryClient();
  const { data: appointments, isLoading } = useQuery({
    queryKey: ["appointments"],
    queryFn: () => appointmentApi.list(),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "confirmed" | "completed" | "cancelled" }) =>
      appointmentApi.updateStatus(id, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["appointments"] }),
  });

  if (isLoading) return <div className="p-6">Đang tải...</div>;

  return (
    <div className="max-w-3xl mx-auto mt-8 space-y-3">
      <h1 className="text-xl font-semibold">Lịch hẹn của tôi</h1>

      {appointments?.map((a) => (
        <div key={a.id} className="border rounded p-4 flex justify-between items-center">
          <div>
            <p className="font-medium">{new Date(a.scheduled_at).toLocaleString("vi-VN")}</p>
            <p className="text-sm text-gray-500">{a.reason}</p>
            <span className="text-xs text-gray-400">{a.status}</span>
          </div>

          <div className="flex gap-2">
            {(NEXT_ACTION[a.status] ?? []).map((action) => (
              <button
                key={action.status}
                onClick={() => updateStatus.mutate({ id: a.id, status: action.status })}
                disabled={updateStatus.isPending}
                className="border rounded px-3 py-1 text-sm hover:bg-gray-50"
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
```

> `NEXT_ACTION` chỉ là **gợi ý hiển thị nút** ở FE, không thay thế state machine thật — nguồn sự thật vẫn là `VALID_TRANSITIONS` phía backend (`backend-developer-guide.md`, mục 8.6). Nếu 2 tab trình duyệt cùng thao tác 1 lịch hẹn (vd. bác sĩ bấm "Hoàn thành" ở tab cũ sau khi đã huỷ ở tab mới), backend vẫn là nơi chặn cuối cùng bằng `400` — FE nên bọc `onError` hiển thị lại thông báo lỗi thay vì giả định luôn thành công.

### 7.9. Router

```tsx
// apps/patient-app/src/App.tsx
<Route path="/book" element={<BookAppointmentPage />} />
<Route path="/appointments" element={<MyAppointmentsPage />} />
```

```tsx
// apps/doctor-admin-app/src/App.tsx
<Route path="/appointments" element={<AppointmentRequestsPage />} />
```

Gọi `useAppointmentSocket()` 1 lần trong `AppLayout` của **cả 2 app** (Sprint 2 mục 4.7 bên patient-app; tương tự bên doctor-admin-app) để nhận sự kiện real-time bất kể đang ở trang nào.

### 7.10. Kiểm thử

1. Backend đã áp dụng fix mục 7.2 → chạy lại `openapi-typescript` (Sprint 0, mục 2.3) → xác nhận `TwinPublicOut` trong `packages/types` có `doctor_id`.
2. Patient vào `/book`, chọn bác sĩ, chọn giờ trong quá khứ → input `datetime-local` đã chặn nhờ thuộc tính `min`, không gọi được API với giờ quá khứ.
3. Đặt lịch hợp lệ → `201`, điều hướng sang `/appointments`, thấy lịch mới với badge "Chờ xác nhận".
4. Mở song song tab Doctor/Admin App (đăng nhập đúng bác sĩ vừa được đặt lịch), đã có `useAppointmentSocket()` chạy sẵn → **không cần F5**, danh sách `/appointments` bên doctor tự cập nhật xuất hiện lịch mới (do socket bắn `invalidateQueries`).
5. Doctor bấm "Xác nhận" → `200` → tab Patient (đang mở sẵn `/appointments`) tự động thấy badge đổi thành "Đã xác nhận" mà **không cần F5** — xác nhận WebSocket 2 chiều hoạt động đúng.
6. Patient huỷ lịch lúc còn `pending` → xác nhận Network tab gọi `DELETE`, không phải `PUT .../status`.
7. Patient huỷ lịch lúc đã `confirmed` → xác nhận Network tab gọi `PUT .../status` với `status: cancelled`.
8. Từ `ChatPage` (Sprint 3), thêm 1 nút "Đặt lịch khám" điều hướng sang `/book` kèm `state: { twinId, chatSessionId }` (cùng cơ chế mục 6.7) → xác nhận dropdown bác sĩ ở `BookAppointmentPage` bị khoá sẵn đúng bác sĩ của session đó, và appointment tạo ra có đúng `chat_session_id`/`twin_id` (kiểm tra lại qua Swagger `GET /appointments/{id}`).
9. Đóng tab / mất mạng khi đang mở `AppLayout` → mở lại → xác nhận `useAppointmentSocket` tự tạo kết nối mới (không bị treo ở trạng thái đóng vĩnh viễn) — trình duyệt `WebSocket` không tự retry, nên nếu muốn chắc chắn hãy tự kiểm tra `socket.onclose` và thêm reconnect logic nếu triển khai thật (nằm ngoài phạm vi ví dụ rút gọn ở đây).

### 7.11. Checklist hoàn thành Sprint 5

- [ ] Backend đã bổ sung `doctor_id` vào `TwinPublicOut`, types đã regenerate.
- [ ] `BookAppointmentPage` đặt lịch thành công, chặn được giờ quá khứ ở UI trước khi gọi API.
- [ ] `MyAppointmentsPage` hiện đúng badge trạng thái, huỷ đúng bằng `DELETE` (pending) hoặc `PUT status=cancelled` (confirmed).
- [ ] `AppointmentRequestsPage` (Doctor/Admin App) chỉ hiện đúng nút hành động hợp lệ theo `status` hiện tại.
- [ ] WebSocket 2 chiều hoạt động: patient đặt lịch → doctor thấy ngay; doctor xác nhận/huỷ → patient thấy ngay — không cần F5 ở cả 2 phía.
- [ ] `useAppointmentSocket()` chỉ được gọi 1 lần ở `AppLayout`, không mở kết nối trùng lặp khi chuyển trang.
- [ ] Đặt lịch từ `ChatPage` (có `chat_session_id`) → appointment tạo ra có đúng `twin_id` tự động, không cần chọn lại bác sĩ thủ công.

---
## 8. Sprint 6 — Doctor Dashboard, Chẩn đoán & Duyệt bác sĩ (Admin)

### 8.1. Mục tiêu

Thay 2 stub `DoctorDashboardPage`/`AdminDashboardPage` (mới chỉ được tham chiếu trong router từ Sprint 1, mục 3.7, chưa có nội dung thật) bằng trang thật: bác sĩ xem 4 số liệu tổng quan trong ngày, xem hồ sơ 1 bệnh nhân (kèm lịch sử bệnh án đã có từ AI ở Sprint 3/4), nhập chẩn đoán chính thức cho 1 lịch hẹn `confirmed` (tự động chuyển `completed`). Admin duyệt bác sĩ mới đăng ký (`approval_status: pending → approved`).

### 8.2. ⚠️ Cần bổ sung nhỏ ở backend trước khi làm phần Admin

`backend-developer-guide.md` tự ghi rõ ở "Nợ kỹ thuật còn lại" (mục cuối tài liệu, dòng 1): CMS/Admin hiện **chỉ có đúng 1 API** là `PUT /admin/doctors/{id}/approve` — **không có bất kỳ API nào để admin liệt kê danh sách bác sĩ đang chờ duyệt**. Không có `GET /admin/doctors`, nghĩa là admin phải biết trước UUID của bác sĩ (vd. tra tay trong DB) mới gọi được API duyệt — không thể xây giao diện "danh sách bác sĩ chờ duyệt, bấm nút Duyệt" nếu thiếu endpoint này.

**Đề xuất fix tối thiểu (bổ sung 1 route + 1 schema, không đổi gì đã có):**

```python
# schemas/doctor.py — thêm
class DoctorAdminOut(BaseModel):
    doctor_id: UUID
    full_name: str
    specialty: str
    experience_years: int | None
    approval_status: str
    created_at: datetime
    class Config:
        from_attributes = True

# api/admin.py — thêm route
@router.get("/doctors", response_model=list[DoctorAdminOut])
async def list_doctors(approval_status: str | None = None,
                        current_user = Depends(require_role(UserRole.admin, UserRole.super_admin)),
                        service: AdminService = Depends(get_admin_service)):
    return await service.doctor_repo.list_all(approval_status)
```

(`DoctorRepository.list_all()` cần thêm tương tự các hàm `list_...` đã có ở repo khác — lọc theo `approval_status` nếu truyền, không thì trả tất cả.) Toàn bộ mục 8.9 dưới đây giả định route này đã tồn tại. Cũng theo đúng "nợ kỹ thuật" đã ghi nhận, backend **chưa có** API "Từ chối" (`reject`) — nên trang admin ở đây chỉ có nút "Duyệt", chưa có nút "Từ chối" (ghi rõ trong UI để không gây hiểu lầm là thiếu sót của FE).

### 8.3. API tích hợp

| Endpoint | Dùng ở | Ghi chú |
|---|---|---|
| `GET /doctor/dashboard` | `DoctorDashboardPage` | 4 số liệu tổng quan |
| `GET /doctor/patient/{id}` | `PatientDetailPage` | chỉ xem được nếu đã từng có appointment với bệnh nhân đó (`403` nếu chưa) |
| `POST /doctor/diagnose` | Form chẩn đoán trong `PatientDetailPage` | chỉ áp dụng cho appointment đang `confirmed` |
| `GET /admin/doctors?approval_status=pending` | `DoctorApprovalPage` | **cần backend bổ sung, xem mục 8.2** |
| `PUT /admin/doctors/{id}/approve` | `DoctorApprovalPage` | |

### 8.4. `doctorApi.ts` + `adminApi.ts`

```typescript
// packages/api-client/src/doctorApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type DoctorDashboardOut = components["schemas"]["DoctorDashboardOut"];
type PatientDetailOut = components["schemas"]["PatientDetailOut"];
type DiagnoseRequest = components["schemas"]["DiagnoseRequest"];
type MedicalRecordOut = components["schemas"]["MedicalRecordOut"];

export function createDoctorApi(api: AxiosInstance) {
  return {
    getDashboard: () => api.get<DoctorDashboardOut>("/doctor/dashboard").then((r) => r.data),

    getPatientDetail: (patientId: string) =>
      api.get<PatientDetailOut>(`/doctor/patient/${patientId}`).then((r) => r.data),

    diagnose: (payload: DiagnoseRequest) =>
      api.post<MedicalRecordOut>("/doctor/diagnose", payload).then((r) => r.data),
  };
}
```

```typescript
// packages/api-client/src/adminApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type DoctorAdminOut = components["schemas"]["DoctorAdminOut"]; // cần backend đã áp dụng fix mục 8.2

export function createAdminApi(api: AxiosInstance) {
  return {
    listDoctors: (approvalStatus?: string) =>
      api
        .get<DoctorAdminOut[]>("/admin/doctors", { params: approvalStatus ? { approval_status: approvalStatus } : {} })
        .then((r) => r.data),

    approveDoctor: (doctorId: string) =>
      api.put<DoctorAdminOut>(`/admin/doctors/${doctorId}/approve`).then((r) => r.data),
  };
}
```

### 8.5. `useDoctor.ts` — hooks phía bác sĩ

```typescript
// apps/doctor-admin-app/src/hooks/useDoctor.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createDoctorApi } from "@app/api-client";

const doctorApi = createDoctorApi(api);

export function useDoctorDashboard() {
  return useQuery({ queryKey: ["doctor", "dashboard"], queryFn: doctorApi.getDashboard });
}

export function usePatientDetail(patientId: string) {
  return useQuery({
    queryKey: ["doctor", "patient", patientId],
    queryFn: () => doctorApi.getPatientDetail(patientId),
    enabled: !!patientId,
  });
}

export function useDiagnose() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: doctorApi.diagnose,
    onSuccess: (_data, variables) => {
      // Refetch cả hồ sơ bệnh nhân (medical_records mới) lẫn danh sách appointments (status vừa đổi completed)
      queryClient.invalidateQueries({ queryKey: ["doctor", "patient"] });
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
    },
  });
}
```

### 8.6. `DoctorDashboardPage.tsx` — thay thế stub từ Sprint 1

```tsx
// apps/doctor-admin-app/src/pages/DoctorDashboardPage.tsx
import { Link } from "react-router-dom";
import { useDoctorDashboard } from "../hooks/useDoctor";

const CARDS = [
  { key: "today_appointments", label: "Lịch hẹn hôm nay" },
  { key: "in_progress", label: "Đang khám" },
  { key: "completed_today", label: "Đã hoàn thành hôm nay" },
  { key: "pending_patients", label: "Đang chờ xác nhận" },
] as const;

export default function DoctorDashboardPage() {
  const { data, isLoading } = useDoctorDashboard();

  if (isLoading) return <div className="p-6">Đang tải...</div>;

  return (
    <div className="max-w-3xl mx-auto mt-8 space-y-6">
      <h1 className="text-xl font-semibold">Tổng quan</h1>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {CARDS.map((c) => (
          <div key={c.key} className="border rounded-lg p-4 text-center">
            <p className="text-3xl font-bold text-blue-600">{data?.[c.key] ?? 0}</p>
            <p className="text-sm text-gray-500 mt-1">{c.label}</p>
          </div>
        ))}
      </div>

      <Link to="/appointments" className="text-blue-600 hover:underline text-sm">
        Xem tất cả lịch hẹn →
      </Link>
    </div>
  );
}
```

### 8.7. Cập nhật `AppointmentRequestsPage.tsx` (Sprint 5) — thêm lối vào hồ sơ bệnh nhân

Thêm 1 link "Xem hồ sơ" vào mỗi dòng appointment, chỉ hiện khi `status` là `confirmed` hoặc `completed` (bác sĩ chỉ cần xem hồ sơ khi đã xác nhận khám, không cần lúc còn `pending`):

```tsx
// apps/doctor-admin-app/src/pages/AppointmentRequestsPage.tsx — bổ sung vào JSX đã có ở Sprint 5
import { Link } from "react-router-dom";
// ...
<div className="flex gap-2 items-center">
  {(a.status === "confirmed" || a.status === "completed") && (
    <Link to={`/doctor/patients/${a.patient_id}`} className="text-blue-600 text-sm hover:underline">
      Xem hồ sơ
    </Link>
  )}
  {(NEXT_ACTION[a.status] ?? []).map((action) => (
    /* giữ nguyên các nút action đã có ở Sprint 5 */
    <button key={action.status} /* ... */>{action.label}</button>
  ))}
</div>
```

> Cần `a.patient_id` có trong `AppointmentOut` — kiểm tra lại `packages/types` (chạy `openapi-typescript` nếu chưa chắc field này đã được generate, xem Sprint 0 mục 2.3).

### 8.8. `PatientDetailPage.tsx` — xem hồ sơ + nhập chẩn đoán

```tsx
// apps/doctor-admin-app/src/pages/PatientDetailPage.tsx
import { useState } from "react";
import { useParams } from "react-router-dom";
import { usePatientDetail, useDiagnose } from "../hooks/useDoctor";

export default function PatientDetailPage() {
  const { patientId } = useParams<{ patientId: string }>();
  const { data, isLoading, error } = usePatientDetail(patientId!);
  const diagnose = useDiagnose();

  const [appointmentId, setAppointmentId] = useState("");
  const [diagnosisText, setDiagnosisText] = useState("");
  const [prescription, setPrescription] = useState("");

  if (isLoading) return <div className="p-6">Đang tải hồ sơ...</div>;
  if (error) return <div className="p-6 text-red-500">Không có quyền xem hồ sơ bệnh nhân này (chưa từng có lịch hẹn).</div>;

  const confirmedAppointments = data!.appointment_history.filter((a) => a.status === "confirmed");

  const handleDiagnose = () => {
    if (!appointmentId || !diagnosisText) return;
    diagnose.mutate({ appointment_id: appointmentId, diagnosis: diagnosisText, prescription });
  };

  return (
    <div className="max-w-2xl mx-auto mt-8 space-y-6">
      <div>
        <h1 className="text-xl font-semibold">{data!.patient.full_name}</h1>
        <p className="text-sm text-gray-500">
          {data!.patient.date_of_birth} · {data!.patient.gender} · Nhóm máu {data!.patient.blood_type ?? "?"}
        </p>
        {data!.patient.medical_history && (
          <p className="text-sm text-gray-600 mt-1">Tiền sử: {data!.patient.medical_history}</p>
        )}
      </div>

      <div>
        <h2 className="font-medium mb-2">Bệnh án ({data!.medical_records.length})</h2>
        <div className="space-y-2">
          {data!.medical_records.map((r) => (
            <div key={r.id} className="border rounded p-3 text-sm">
              <p className="text-gray-500">AI: {r.ai_diagnosis_text ?? "—"}</p>
              <p className="mt-1">
                Bác sĩ:{" "}
                {r.doctor_diagnosis ? (
                  r.doctor_diagnosis
                ) : (
                  <span className="text-yellow-600">Chưa có chẩn đoán chính thức</span>
                )}
              </p>
            </div>
          ))}
        </div>
      </div>

      {confirmedAppointments.length > 0 && (
        <div className="border-t pt-4 space-y-2">
          <h2 className="font-medium">Nhập chẩn đoán chính thức</h2>

          <select
            value={appointmentId}
            onChange={(e) => setAppointmentId(e.target.value)}
            className="w-full border rounded p-2"
          >
            <option value="">-- Chọn lịch hẹn đã xác nhận --</option>
            {confirmedAppointments.map((a) => (
              <option key={a.id} value={a.id}>
                {new Date(a.scheduled_at).toLocaleString("vi-VN")}
              </option>
            ))}
          </select>

          <textarea
            value={diagnosisText}
            onChange={(e) => setDiagnosisText(e.target.value)}
            placeholder="Chẩn đoán..."
            className="w-full border rounded p-2"
            rows={3}
          />
          <textarea
            value={prescription}
            onChange={(e) => setPrescription(e.target.value)}
            placeholder="Đơn thuốc (tuỳ chọn)..."
            className="w-full border rounded p-2"
            rows={2}
          />

          {diagnose.isError && (
            <p className="text-red-500 text-sm">
              Không lưu được — lịch hẹn có thể đã được chẩn đoán trước đó (chỉ chấp nhận appointment đang `confirmed`).
            </p>
          )}

          <button
            onClick={handleDiagnose}
            disabled={!appointmentId || !diagnosisText || diagnose.isPending}
            className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50"
          >
            {diagnose.isPending ? "Đang lưu..." : "Lưu chẩn đoán"}
          </button>
        </div>
      )}
    </div>
  );
}
```

> **Vì sao dropdown chỉ liệt kê appointment `confirmed`:** backend (`DoctorService.diagnose()`, `backend-developer-guide.md` mục 9.6) trả `400` nếu `appointment.status != "confirmed"` — lọc sẵn ở FE để bác sĩ không chọn nhầm lịch đã `completed`/`cancelled` rồi nhận lỗi khó hiểu.

### 8.9. Admin — `useAdmin.ts` + `DoctorApprovalPage.tsx`

```typescript
// apps/doctor-admin-app/src/hooks/useAdmin.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createAdminApi } from "@app/api-client";

const adminApi = createAdminApi(api);

export function usePendingDoctors() {
  return useQuery({
    queryKey: ["admin", "doctors", "pending"],
    queryFn: () => adminApi.listDoctors("pending"),
  });
}

export function useApproveDoctor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminApi.approveDoctor,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "doctors"] }),
  });
}
```

```tsx
// apps/doctor-admin-app/src/pages/DoctorApprovalPage.tsx
import { usePendingDoctors, useApproveDoctor } from "../hooks/useAdmin";

export default function DoctorApprovalPage() {
  const { data: doctors, isLoading } = usePendingDoctors();
  const approve = useApproveDoctor();

  if (isLoading) return <div className="p-6">Đang tải...</div>;

  return (
    <div className="max-w-2xl mx-auto mt-8 space-y-3">
      <h1 className="text-xl font-semibold">Bác sĩ chờ duyệt</h1>

      {doctors?.length === 0 && <p className="text-gray-500">Không có bác sĩ nào đang chờ duyệt.</p>}

      {doctors?.map((d) => (
        <div key={d.doctor_id} className="border rounded p-4 flex justify-between items-center">
          <div>
            <p className="font-medium">{d.full_name}</p>
            <p className="text-sm text-gray-500">
              {d.specialty} · {d.experience_years ?? 0} năm kinh nghiệm
            </p>
          </div>
          <button
            onClick={() => approve.mutate(d.doctor_id)}
            disabled={approve.isPending}
            className="bg-green-600 text-white rounded px-4 py-2 text-sm disabled:opacity-50"
          >
            Duyệt
          </button>
        </div>
      ))}

      <p className="text-xs text-gray-400">
        Chưa có nút "Từ chối" — backend hiện chỉ hỗ trợ API duyệt (xem mục 8.2).
      </p>
    </div>
  );
}
```

### 8.10. Router

```tsx
// apps/doctor-admin-app/src/App.tsx — bổ sung route mới, thay nội dung stub DoctorDashboardPage/AdminDashboardPage đã tham chiếu từ Sprint 1
<Route
  path="/doctor/patients/:patientId"
  element={
    <RequireAuth allowedRoles={["doctor"]}>
      <RequireApprovedDoctor>
        <PatientDetailPage />
      </RequireApprovedDoctor>
    </RequireAuth>
  }
/>
<Route
  path="/admin/doctors"
  element={
    <RequireAuth allowedRoles={["admin", "super_admin"]}>
      <DoctorApprovalPage />
    </RequireAuth>
  }
/>
```

`AdminDashboardPage` (stub từ Sprint 1) có thể tạm thời chỉ là 1 link tới `/admin/doctors` — CMS đầy đủ (thống kê, `GET /admin/audit-logs`...) nằm ngoài phạm vi 11 sprint gốc, xem "nợ kỹ thuật" cuối `backend-developer-guide.md`.

### 8.11. Kiểm thử

1. Backend đã áp dụng fix mục 8.2 (`GET /admin/doctors`) → chạy lại `openapi-typescript`, xác nhận `DoctorAdminOut` xuất hiện trong `packages/types`.
2. Đăng ký 1 bác sĩ mới → đăng nhập admin → `/admin/doctors` → thấy đúng bác sĩ vừa đăng ký trong danh sách `pending`.
3. Bấm "Duyệt" → danh sách tự cập nhật (bác sĩ vừa duyệt biến mất khỏi list `pending` nhờ `invalidateQueries`).
4. Đăng nhập lại bằng tài khoản bác sĩ vừa được duyệt → vào thẳng `/doctor/dashboard` (không còn bị đá sang `/pending-approval`).
5. `/doctor/dashboard` hiện đúng 4 số liệu — đặt 1 vài appointment ở các trạng thái khác nhau (Sprint 5) để kiểm tra số đếm đúng theo định nghĩa ở `backend-developer-guide.md` mục 9.3.
6. Từ `AppointmentRequestsPage`, bấm "Xem hồ sơ" ở 1 appointment `confirmed` → vào đúng `/doctor/patients/{id}`, thấy đúng thông tin bệnh nhân + bệnh án cũ (nếu có từ Sprint 4).
7. Bác sĩ B (chưa từng có appointment với bệnh nhân X) tự gõ tay URL `/doctor/patients/{X}` → xác nhận trang hiện đúng thông báo lỗi quyền, không crash trắng trang.
8. Chọn 1 appointment `confirmed` trong dropdown, nhập chẩn đoán, bấm "Lưu chẩn đoán" → thành công → F5 lại trang → thấy `doctor_diagnosis` đã lưu, và appointment đó biến mất khỏi dropdown (vì đã chuyển `completed`).
9. Thử `POST /doctor/diagnose` 2 lần cho cùng 1 appointment (gọi lại lần 2 sau khi đã `completed`) → xác nhận UI hiện đúng thông báo lỗi thay vì im lặng.

### 8.12. Checklist hoàn thành Sprint 6

- [ ] Backend đã bổ sung `GET /admin/doctors`, types đã regenerate.
- [ ] `DoctorDashboardPage` thay thế đúng stub cũ, hiện đúng 4 số liệu.
- [ ] `DoctorApprovalPage` liệt kê đúng bác sĩ `pending`, duyệt xong tự cập nhật danh sách, không có nút "Từ chối" (đúng giới hạn backend hiện tại).
- [ ] `PatientDetailPage` chặn đúng bác sĩ chưa từng khám bệnh nhân đó, không crash khi gặp `403`.
- [ ] Form chẩn đoán chỉ cho chọn appointment `confirmed`, sau khi lưu chuyển đúng sang `completed`.
- [ ] Sau khi duyệt, bác sĩ đăng nhập lại vào thẳng dashboard thật, không còn kẹt ở `/pending-approval`.

---
## 9. Sprint 8 — Video Call (LiveKit)

> ⚠️ **Nhảy sprint có chủ đích:** phần này làm **Sprint 8 của backend** (Video Call) ngay sau Sprint 6, **bỏ qua tạm FE Sprint 7 — Medical Record** (CRUD đầy đủ bệnh án, `GET/PUT /medical-records/{id}`). Quyết định này an toàn về mặt phụ thuộc: Video Call chỉ cần `appointments.status = confirmed` (đã có từ **Sprint 5**, không phụ thuộc Sprint 6 hay Sprint 7). Sprint 7 (Medical Record) sẽ được bổ sung ngược lại vào đúng vị trí (mục 9 hiện tại sẽ đổi thành mục 10) khi quay lại làm — nhắc lại nếu cần.

### 9.1. Mục tiêu

Bệnh nhân và bác sĩ gọi video trực tiếp cho 1 lịch hẹn đã `confirmed`. Backend cấp "vé vào cửa" (room name + token), toàn bộ media (audio/video) đi thẳng từ trình duyệt tới LiveKit server — **không** qua backend FastAPI.

### 9.2. Cài SDK

```bash
pnpm --filter patient-app add livekit-client
pnpm --filter doctor-admin-app add livekit-client
```

> Dùng thẳng `livekit-client` (SDK lõi, không phụ thuộc React) thay vì `@livekit/components-react` — vì cuộc gọi ở đây chỉ 1-vs-1 (patient + doctor), tự quản 2 thẻ `<video>` bằng tay đơn giản hơn là kéo theo cả bộ component có sẵn cho phòng nhiều người.

### 9.3. API tích hợp

| Endpoint | Dùng ở | Ghi chú |
|---|---|---|
| `GET /video/room/{appointment_id}` | Lúc vào trang, để hiện đúng nút | trả `call_state`: `not_started` \| `ongoing` \| `ended` |
| `POST /video/join` | Bấm "Tham gia cuộc gọi" | trả `room_name` + `livekit_url` + `token` — dùng để tự kết nối LiveKit, **không gọi lại API này để lấy media** |
| `POST /video/end` | Bấm "Kết thúc cuộc gọi" | bên nào bấm trước cũng được, đóng phòng cho cả 2 |

> `livekit_url` lấy từ **response của `POST /video/join`**, không dùng trực tiếp `VITE_LIVEKIT_URL` khai báo ở `.env` (Sprint 0, mục 2.5) — biến env đó chỉ để tham khảo lúc dev, nguồn sự thật là giá trị backend trả về (tránh lệch cấu hình giữa 2 phía nếu sau này đổi domain LiveKit).

### 9.4. `videoApi.ts` — dùng chung 2 app

```typescript
// packages/api-client/src/videoApi.ts
import type { AxiosInstance } from "axios";

interface RoomStatus {
  room_name: string;
  call_state: "not_started" | "ongoing" | "ended";
  started_at: string | null;
  ended_at: string | null;
}

interface JoinResponse {
  room_name: string;
  livekit_url: string;
  token: string;
}

export function createVideoApi(api: AxiosInstance) {
  return {
    getRoomStatus: (appointmentId: string) =>
      api.get<RoomStatus>(`/video/room/${appointmentId}`).then((r) => r.data),

    join: (appointmentId: string) =>
      api.post<JoinResponse>("/video/join", { appointment_id: appointmentId }).then((r) => r.data),

    end: (appointmentId: string) =>
      api.post(`/video/end`, { appointment_id: appointmentId }).then((r) => r.data),
  };
}
```

### 9.5. `useVideoCall.ts` — hook quản lý kết nối LiveKit

Nội dung **giống hệt nhau** ở cả `apps/patient-app/src/hooks/useVideoCall.ts` và `apps/doctor-admin-app/src/hooks/useVideoCall.ts` (chỉ khác đường import `../api`) — vì logic join/leave/render track không phân biệt vai trò, quyền đã được backend kiểm tra sẵn qua `appointment.patient_id`/`doctor_id`.

```typescript
// hooks/useVideoCall.ts (copy giống nhau ở cả 2 app)
import { useState, useRef, useCallback, useEffect } from "react";
import { Room, RoomEvent, Track, type RemoteTrack, type RemoteParticipant } from "livekit-client";
import { api } from "../api";
import { createVideoApi } from "@app/api-client";

const videoApi = createVideoApi(api);

export function useVideoCall(appointmentId: string) {
  const [status, setStatus] = useState<"idle" | "connecting" | "connected" | "ended" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const roomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  const join = useCallback(async () => {
    setStatus("connecting");
    setErrorMessage(null);
    try {
      const { livekit_url, token } = await videoApi.join(appointmentId);

      const room = new Room();
      roomRef.current = room;

      // Nhận track của người bên kia (bác sĩ/bệnh nhân) và gắn vào thẻ <video> từ xa
      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, _participant: RemoteParticipant) => {
        if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
          track.attach(remoteVideoRef.current);
        }
        if (track.kind === Track.Kind.Audio) {
          track.attach(); // audio tự phát, không cần gắn <video> riêng
        }
      });

      // Người bên kia rời phòng (không phải mình chủ động Kết thúc) — báo cho UI biết
      room.on(RoomEvent.ParticipantDisconnected, () => setErrorMessage("Người kia đã rời cuộc gọi."));
      room.on(RoomEvent.Disconnected, () => setStatus("ended"));

      await room.connect(livekit_url, token);

      // Bật camera + mic của chính mình sau khi đã connect, gắn preview vào thẻ <video> local
      await room.localParticipant.setCameraEnabled(true);
      await room.localParticipant.setMicrophoneEnabled(true);
      const localVideoTrack = room.localParticipant.videoTrackPublications.values().next().value?.track;
      if (localVideoTrack && localVideoRef.current) localVideoTrack.attach(localVideoRef.current);

      setStatus("connected");
    } catch (err) {
      setStatus("error");
      setErrorMessage("Không kết nối được cuộc gọi. Kiểm tra quyền camera/microphone của trình duyệt.");
    }
  }, [appointmentId]);

  const endCall = useCallback(async () => {
    await videoApi.end(appointmentId).catch(() => {}); // dù API lỗi (vd. bên kia đã end trước) vẫn phải ngắt kết nối local
    roomRef.current?.disconnect();
    setStatus("ended");
  }, [appointmentId]);

  // Đảm bảo ngắt kết nối LiveKit khi rời trang giữa chừng (không gọi /video/end — chỉ ngắt phía mình,
  // để cuộc gọi vẫn "ongoing" cho bên kia, khớp đúng thiết kế backend cho phép rớt mạng rồi join lại)
  useEffect(() => () => { roomRef.current?.disconnect(); }, []);

  return { status, errorMessage, join, endCall, localVideoRef, remoteVideoRef };
}
```

> **Vì sao `useEffect` cleanup chỉ gọi `room.disconnect()` mà không gọi `POST /video/end`:** nếu 1 bên rớt mạng hoặc lỡ tay đóng tab, cuộc gọi **không nên** bị coi là "đã kết thúc" cho bên còn lại — họ vẫn cần thấy phòng đang `ongoing` và có thể chờ/gọi lại. Chỉ khi người dùng **chủ động** bấm "Kết thúc cuộc gọi" (`endCall()`) thì mới gọi `POST /video/end`, khớp đúng thiết kế `video_call_repository.get_ongoing()` phía backend (mục 11.7 backend guide).

### 9.6. `VideoCallPage.tsx`

```tsx
// apps/patient-app/src/pages/VideoCallPage.tsx  (giống hệt bên doctor-admin-app)
import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { createVideoApi } from "@app/api-client";
import { useVideoCall } from "../hooks/useVideoCall";

const videoApi = createVideoApi(api);

export default function VideoCallPage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const { status, errorMessage, join, endCall, localVideoRef, remoteVideoRef } = useVideoCall(appointmentId!);

  const { data: roomStatus, refetch } = useQuery({
    queryKey: ["video", "room", appointmentId],
    queryFn: () => videoApi.getRoomStatus(appointmentId!),
    // Chỉ poll lúc CHƯA connect — để biết khi nào bên kia đã bắt đầu gọi (call_state chuyển ongoing).
    // Sau khi tự mình connected rồi thì tắt polling, dựa hẳn vào sự kiện LiveKit thời gian thực.
    refetchInterval: status === "idle" ? 4000 : false,
  });

  useEffect(() => {
    if (status === "ended") refetch();
  }, [status, refetch]);

  return (
    <div className="max-w-3xl mx-auto mt-8 space-y-4">
      <h1 className="text-xl font-semibold">Cuộc gọi video</h1>

      <div className="grid grid-cols-2 gap-3 bg-black rounded-lg overflow-hidden aspect-video">
        <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover bg-gray-800" />
        <video ref={localVideoRef} autoPlay playsInline muted className="w-full h-full object-cover bg-gray-700" />
      </div>

      {errorMessage && <p className="text-red-500 text-sm">{errorMessage}</p>}

      <div className="flex gap-3">
        {status === "idle" && (
          <button onClick={join} className="bg-blue-600 text-white rounded px-4 py-2">
            {roomStatus?.call_state === "ongoing" ? "Tham gia (đang diễn ra)" : "Tham gia cuộc gọi"}
          </button>
        )}
        {status === "connecting" && <p>Đang kết nối...</p>}
        {status === "connected" && (
          <button onClick={endCall} className="bg-red-600 text-white rounded px-4 py-2">
            Kết thúc cuộc gọi
          </button>
        )}
        {status === "ended" && <p className="text-gray-500">Cuộc gọi đã kết thúc.</p>}
      </div>
    </div>
  );
}
```

### 9.7. Lối vào — thêm nút "Video call" ở trang lịch hẹn

Cả `MyAppointmentsPage` (Patient App, Sprint 5 mục 7.7.3) và `AppointmentRequestsPage` (Doctor/Admin App, Sprint 5 mục 7.8) đều cần thêm 1 nút, chỉ hiện khi `status === "confirmed"`:

```tsx
{a.status === "confirmed" && (
  <Link to={`/call/${a.id}`} className="border rounded px-3 py-1 text-sm hover:bg-gray-50">
    📹 Video call
  </Link>
)}
```

### 9.8. Router (cả 2 app)

```tsx
<Route path="/call/:appointmentId" element={<VideoCallPage />} />
```

### 9.9. Kiểm thử

1. Backend đã bật service `livekit` trong `docker-compose.yml` (mục 11.3 backend guide) và chạy `alembic upgrade head` cho `video_call_logs`.
2. 2 trình duyệt khác nhau (hoặc 1 cửa sổ ẩn danh) — 1 bên đăng nhập patient, 1 bên đăng nhập doctor của cùng 1 appointment `confirmed`.
3. Patient vào `/call/{id}` → thấy nút "Tham gia cuộc gọi" (vì `call_state: not_started`) → bấm → trình duyệt hỏi quyền camera/mic → xác nhận → thấy chính mình ở khung video local (bên phải).
4. Doctor vào `/call/{id}` cùng lúc → nút hiện "Tham gia (đang diễn ra)" (nhờ polling `call_state: ongoing`) → bấm tham gia → cả 2 bên thấy video của nhau ở khung remote (bên trái) trong vài giây.
5. Kiểm tra DB: `video_call_logs` chỉ có **1 dòng** cho appointment này (không tạo dòng thứ 2 khi doctor join sau) — đúng thiết kế backend mục 11.5.
6. 1 bên bấm "Kết thúc cuộc gọi" → cả 2 khung video dừng, cả 2 phía đều thấy trạng thái "Cuộc gọi đã kết thúc" (bên kia nhận qua sự kiện `RoomEvent.Disconnected` khi LiveKit đóng phòng).
7. Thử đóng tab đột ngột (không bấm "Kết thúc") ở 1 bên → xác nhận **không** gọi `POST /video/end` (kiểm tra Network tab trước khi đóng tab) — đúng thiết kế "rớt mạng không tính là kết thúc cuộc gọi" ở mục 9.5.
8. Patient khác (không thuộc appointment) tự gõ `/call/{id}` → `POST /video/join` trả `403` → xác nhận UI hiện đúng `errorMessage`, không crash trắng trang.
9. Thử vào `/call/{id}` của 1 appointment còn `pending` (chưa `confirmed`) → `POST /video/join` trả `400` → xác nhận UI hiện lỗi rõ ràng, không phải màn hình trắng.

### 9.10. Checklist hoàn thành Sprint 8 (Video Call)

- [ ] `useVideoCall` connect/disconnect đúng, video 2 chiều hiển thị được giữa patient và doctor.
- [ ] Không tạo `video_call_logs` trùng khi người thứ 2 join cùng appointment.
- [ ] "Kết thúc cuộc gọi" đóng đúng cho cả 2 bên (nhờ `RoomEvent.Disconnected`), không cần F5.
- [ ] Rời tab đột ngột **không** gọi `POST /video/end` — chỉ ngắt kết nối phía mình.
- [ ] Nút "Video call" ở trang lịch hẹn chỉ hiện khi `status === "confirmed"`, khớp đúng chặn `400` của backend.
- [ ] Xử lý đúng lỗi quyền camera/mic bị từ chối (hiện `errorMessage`, không crash).
- [ ] Test qua 2 trình duyệt thật (không chỉ 1 tab) để xác nhận media 2 chiều hoạt động, không chỉ kiểm tra token sinh ra hợp lệ.

---
