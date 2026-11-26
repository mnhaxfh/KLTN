import PatientSsoTransition from "../components/PatientSsoTransition";
// apps/patient-app/src/pages/SSOPage.tsx
// Trang entry point nhận bridge token từ dentAI, verify với Tele BE,
// lưu JWT vào store rồi redirect sang trang đích.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { captureTeleSsoAttempt, teleEntryTarget, acceptTeleSsoSession } from "@app/api-client";
import type { UserOut } from "@app/api-client";

interface SSOConsumeResponse {
  access_token: string;
  session_id?: string | null;
  token_type: string;
  user: {
    id: string;
    email: string;
    role: string;
    full_name: string | null;
    display_email?: string | null;
    approval_status?: string | null;
  };
  purpose: "booking" | "join_room";
  appointment_ref?: string | null;
  clinical_context_ref?: {
    case_id?: string;
    image_id?: string;
  } | null;
  target_url: string;
}

interface SSOVerifyResponse {
  access_token: string;
  session_id?: string | null;
  token_type: string;
  user: {
    id: string;
    email: string;
    role: string;
    full_name: string | null;
    display_email?: string | null;
    approval_status: string | null;
  };
}

type State = "verifying" | "success" | "error";

export default function SSOPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [state, setState] = useState<State>("verifying");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const called = useRef(false); // tránh gọi 2 lần do StrictMode double-effect

  useEffect(() => {
    if (called.current) return;
    called.current = true;
    const attempt = captureTeleSsoAttempt();

    const ticket = searchParams.get("ticket");
    const token = searchParams.get("token");
    const next = searchParams.get("next") ?? "/book";

    if (!ticket && !token) {
      setState("error");
      setErrorMsg("Không tìm thấy vé SSO (ticket) trong URL. Vui lòng quay lại dentAI và thử lại.");
      return;
    }

    // 1. Luồng mới theo Hợp đồng 12: Đổi SSO ticket
    if (ticket) {
      api
        .post<SSOConsumeResponse>("/auth/sso/consume", { ticket, next, audience: 'patient' })
        .then((res) => {
          const { access_token, user, target_url } = res.data;
          if (!access_token) throw new Error('Vé này không cấp quyền đăng nhập trình duyệt.');

          const userOut: UserOut = {
            id: user.id as any,
            email: user.email,
            role: user.role as UserOut["role"],
            full_name: user.full_name ?? undefined,
            display_email: user.display_email ?? undefined,
            approval_status: user.approval_status ?? undefined,
          };

          acceptTeleSsoSession(userOut, access_token, res.data.session_id, attempt);
          setState("success");
          navigate(teleEntryTarget("patient", user.role, target_url || next), { replace: true });
        })
        .catch((err) => {
          const detail =
            err?.response?.data?.detail ??
            err?.message ??
            "Xác thực vé SSO thất bại. Vui lòng quay lại dentAI và thử lại.";
          setState("error");
          setErrorMsg(typeof detail === "string" ? detail : JSON.stringify(detail));
        });
      return;
    }

    // 2. Luồng cũ: Verify bridge_token
    if (token) {
      api
        .post<SSOVerifyResponse>("/auth/sso/verify", { bridge_token: token })
        .then((res) => {
          const { access_token, user } = res.data;

          const userOut: UserOut = {
            id: user.id as any,
            email: user.email,
            role: user.role as UserOut["role"],
            full_name: user.full_name ?? undefined,
            display_email: user.display_email ?? undefined,
            approval_status: user.approval_status ?? undefined,
          };

          acceptTeleSsoSession(userOut, access_token, res.data.session_id, attempt);
          setState("success");
          let targetUrl = next;
          const dentalCaseId = searchParams.get("dental_case_id");
          if (dentalCaseId && !targetUrl.includes("dental_case_id=")) {
            targetUrl += (targetUrl.includes("?") ? "&" : "?") + `dental_case_id=${encodeURIComponent(dentalCaseId)}`;
          }
          navigate(teleEntryTarget("patient", user.role, targetUrl), { replace: true });
        })
        .catch((err) => {
          const detail =
            err?.response?.data?.detail ??
            err?.message ??
            "Xác thực thất bại. Vui lòng quay lại dentAI và thử lại.";
          setState("error");
          setErrorMsg(typeof detail === "string" ? detail : JSON.stringify(detail));
        });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const target = searchParams.get('next') ?? '/book';
  return <PatientSsoTransition target={target} error={state === 'error' ? errorMsg : undefined} />;
}
