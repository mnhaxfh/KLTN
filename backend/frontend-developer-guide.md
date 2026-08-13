# Frontend Developer Guide
## Patient App & Doctor/Admin App (React + TypeScript + Vite)

> Tài liệu song hành với `backend-developer-guide.md` — cùng cấu trúc, cùng tinh thần: mỗi Sprint có Mục tiêu → Cấu trúc/Code → Tích hợp API backend → Kiểm thử → Checklist.
>
> **Quyết định công nghệ đã chốt:** 2 web app riêng biệt — **Patient App** và **Doctor/Admin App** — dùng **React + TypeScript + Vite**, trong 1 monorepo dùng chung code (api-client, types, UI components).
>
> **Trạng thái:** Sprint 0 (hoàn thành) → Sprint 1 (hoàn thành) → Sprint 2 (hoàn thành — Profile + Dashboard).

---

## Mục lục

1. [Tổng quan kiến trúc](#1-tổng-quan-kiến-trúc)
2. [Sprint 0 — Khởi tạo dự án](#2-sprint-0--khởi-tạo-dự-án)
3. [Sprint 1 — Authentication](#3-sprint-1--authentication)
4. [Sprint 2 — Patient (Profile + Dashboard)](#4-sprint-2--patient-profile--dashboard)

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
| `ui` | Design system từ mockup của bạn — dựng 1 lần, dùng lại (Button, Card, ChatBubble...) |

### 1.3. Stack chi tiết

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
