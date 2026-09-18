// apps/patient-app/src/pages/SSOPage.tsx
// Trang entry point nhận bridge token từ dentAI, verify với Tele BE,
// lưu JWT vào store rồi redirect sang trang đích.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuthStore } from "@app/api-client";
import type { UserOut } from "@app/api-client";

interface SSOVerifyResponse {
  access_token: string;
  token_type: string;
  user: {
    id: string;
    email: string;
    role: string;
    full_name: string | null;
    approval_status: string | null;
  };
}

type State = "verifying" | "success" | "error";

export default function SSOPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);

  const [state, setState] = useState<State>("verifying");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const called = useRef(false); // tránh gọi 2 lần do StrictMode double-effect

  useEffect(() => {
    if (called.current) return;
    called.current = true;

    const token = searchParams.get("token");
    const next = searchParams.get("next") ?? "/book";

    if (!token) {
      setState("error");
      setErrorMsg("Không tìm thấy token trong URL. Vui lòng quay lại dentAI và thử lại.");
      return;
    }

    api
      .post<SSOVerifyResponse>("/auth/sso/verify", { bridge_token: token })
      .then((res) => {
        const { access_token, user } = res.data;

        // Map response về UserOut shape mà authStore.setAuth yêu cầu
        const userOut: UserOut = {
          id: user.id as any,
          email: user.email,
          role: user.role as UserOut["role"],
          full_name: user.full_name ?? undefined,
          approval_status: user.approval_status ?? undefined,
        };

        setAuth(userOut, access_token);
        setState("success");
        // Chuyển hướng kèm theo dental_case_id nếu có
        let targetUrl = next;
        const dentalCaseId = searchParams.get("dental_case_id");
        if (dentalCaseId && !targetUrl.includes("dental_case_id=")) {
          targetUrl += (targetUrl.includes("?") ? "&" : "?") + `dental_case_id=${encodeURIComponent(dentalCaseId)}`;
        }
        // replace: true để /sso không nằm trong browser history (back button sẽ về dentAI)
        navigate(targetUrl, { replace: true });
      })
      .catch((err) => {
        const detail =
          err?.response?.data?.detail ??
          err?.message ??
          "Xác thực thất bại. Vui lòng quay lại dentAI và thử lại.";
        setState("error");
        setErrorMsg(typeof detail === "string" ? detail : JSON.stringify(detail));
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === "verifying") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gray-50">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
        <p className="text-sm text-gray-600">Đang xác thực từ dentAI...</p>
      </div>
    );
  }

  if (state === "success") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gray-50">
        <div className="text-5xl">✅</div>
        <p className="text-sm text-gray-600">Đăng nhập thành công. Đang chuyển hướng...</p>
      </div>
    );
  }

  // state === "error"
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gray-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-rose-200 bg-white p-6 shadow-sm text-center space-y-3">
        <div className="text-4xl">⚠️</div>
        <h1 className="text-base font-semibold text-gray-900">Xác thực không thành công</h1>
        <p className="text-sm text-gray-500">{errorMsg}</p>
        <p className="text-xs text-gray-400">
          Link chỉ có hiệu lực trong 120 giây. Vui lòng quay lại dentAI và bấm nút đặt lịch lại.
        </p>
        <a
          href="http://localhost:3001"
          className="inline-block mt-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Quay lại dentAI
        </a>
      </div>
    </div>
  );
}
