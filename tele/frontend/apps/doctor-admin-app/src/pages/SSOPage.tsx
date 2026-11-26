import { SsoStatus } from "@app/ui";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { captureTeleSsoAttempt, teleEntryTarget, acceptTeleSsoSession } from "@app/api-client";
import type { UserOut } from "@app/api-client";
import { api } from "../api";
import DoctorSsoTransition from '../components/DoctorSsoTransition';
import ReceptionSsoTransition from '../components/ReceptionSsoTransition';
import AdminSsoTransition from '../components/AdminSsoTransition';

interface SSOConsumeResponse {
  access_token: string;
  session_id?: string | null;
  user: {
    id: string;
    email: string;
    role: string;
    full_name: string | null;
    approval_status?: string | null;
    display_email?: string | null;
  };
  target_url: string;
}

export default function SSOPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const called = useRef(false);
  const [error, setError] = useState("");
  const destination = searchParams.get('next');
  const doctorTarget = destination === '/appointments' || destination === '/schedule' ? destination : null;
  const receptionHint = searchParams.get('role') === 'receptionist';

  useEffect(() => {
    if (called.current) return;
    called.current = true;
    const attempt = captureTeleSsoAttempt();

    const ticket = searchParams.get("ticket");
    const next = searchParams.get("next");
    if (!ticket) {
      setError("Không tìm thấy vé SSO. Vui lòng quay lại dentAI và thử lại.");
      return;
    }

    api.post<SSOConsumeResponse>("/auth/sso/consume", { ticket, next, audience: 'staff' })
      .then(({ data }) => {
        if (!data.access_token) throw new Error('Vé này không cấp quyền đăng nhập trình duyệt.');
        const user: UserOut = {
          id: data.user.id as UserOut["id"],
          email: data.user.email,
          role: data.user.role as UserOut["role"],
          full_name: data.user.full_name ?? undefined,
          approval_status: data.user.approval_status ?? undefined,
          display_email: data.user.display_email ?? undefined,
        };
        acceptTeleSsoSession(user, data.access_token, data.session_id, attempt);
        navigate(user.role === "super_admin" || user.role === "patient" ? "/" : teleEntryTarget("staff", user.role, data.target_url), { replace: true });
      })
      .catch((reason) => {
        const detail = reason?.response?.data?.detail ?? reason?.message;
        setError(typeof detail === "string" ? detail : "Xác thực SSO không thành công.");
      });
  }, [navigate, searchParams]);

  // Đích là gợi ý trình bày; role và đích thực tế vẫn lấy từ kết quả đổi vé.
  if (searchParams.get('role') === 'admin') return <AdminSsoTransition error={error} />;
  if (receptionHint) return <ReceptionSsoTransition target={destination === '/receptionist/schedules' ? destination : '/appointments'} error={error} />;
  if (!error || doctorTarget) return <DoctorSsoTransition target={doctorTarget} error={error} />;

  const dentAiWebUrl = (import.meta.env.VITE_DENTAI_WEB_URL || "http://localhost:3001").replace(/\/$/, "");
  return (
    <div className="grid min-h-dvh place-items-center bg-background p-4">
      <SsoStatus error={error} retryUrl={`${dentAiWebUrl}/telemedicine/`} loadingText="Đang xác thực…" />
    </div>
  );
}
