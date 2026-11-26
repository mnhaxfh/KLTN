import { lazy, useEffect, useState } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore, TELE_ROUTES, RETIRED_STAFF_ROUTES } from "@app/api-client";
import { bootstrapTeleSession, teleSessionsEnabled, startTeleSessionSync, logoutToDentAI } from '@app/api-client';
import { DentAiIconProvider, RequireAuth, SsoStatus, Message, Button } from "@app/ui";
import { dentAiLoginUrl } from "./api";
import AppLayout from "./layouts/AppLayout";
import PendingApprovalPage from "./pages/PendingApprovalPage";
import SSOPage from "./pages/SSOPage";
import { clearUserConclusionDrafts, expireConclusionDrafts, getConclusionDraftStorage } from "./lib/conclusionDraftStorage";

// Khai báo ở module để đổi trang/render không tạo lại component và mất state.
const AppointmentRequestsPage = lazy(() => import('./pages/AppointmentRequestsPage'));
const DoctorAppointmentsPage = lazy(() => import('./pages/DoctorAppointmentsPage'));
const PatientDetailPage = lazy(() => import('./pages/PatientDetailPage'));
const VideoCallPage = lazy(() => import('./pages/VideoCallPage'));
const MedicalRecordDetailPage = lazy(() => import('./pages/MedicalRecordDetailPage'));
const SchedulePage = lazy(() => import('./pages/SchedulePage'));
const ReceptionistScheduleManagerPage = lazy(() => import('./pages/ReceptionistScheduleManagerPage'));

// Guard chỉ cho bác sĩ đã approved
function DoctorOnly({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user || user.role !== "doctor") return <Navigate to="/" replace />;
  if (user.approval_status !== "approved") return <PendingApprovalPage />;
  return <>{children}</>;
}

// Quản trị viên dentAI và lễ tân dùng chung lịch trực.
function ScheduleManagerOnly({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user || !["receptionist", "admin"].includes(user.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

// Guard cho cả doctor và receptionist (trang /appointments dùng chung)
function DoctorOrReceptionist({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === "doctor" && user.approval_status !== "approved")
    return <PendingApprovalPage />;
  if (user.role !== "doctor" && user.role !== "receptionist")
    return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Redirect về trang chủ đúng role sau khi login / load */
function RoleRedirect() {
  const { user, isAuthenticated } = useAuthStore();
  if (!isAuthenticated || !user) return <Navigate to="/login" replace />;
  if (user.role === "doctor" || user.role === "receptionist")
    return <Navigate to={TELE_ROUTES.appointments} replace />;
  if (user.role === "admin") return <Navigate to={TELE_ROUTES.receptionSchedules} replace />;
  return <DentAIReturn />;
}

// Admin and accounts for the other app return without logging out dentAI.
function DentAIReturn() {
  const baseUrl = (import.meta.env.VITE_DENTAI_WEB_URL || "http://localhost:3001").replace(/\/$/, "");
  useEffect(() => { window.location.replace(`${baseUrl}/dashboard/`); }, [baseUrl]);
  return <a href={`${baseUrl}/dashboard/`}>Quay về dentAI</a>;
}

// Phân nhánh: doctor dùng trang mới, receptionist dùng trang cũ
function AppointmentsRouter() {
  const user = useAuthStore((s) => s.user);
  if (user?.role === "doctor") return <DoctorAppointmentsPage />;
  return <AppointmentRequestsPage />;
}

function App() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const isRedirecting = useAuthStore((s) => s.isRedirecting);
  const hydrated = useAuthStore((s) => s.hydrated);
  const authenticated = useAuthStore((s) => s.isAuthenticated);
  const revision = useAuthStore((s) => s.revision);
  const queryClient = useQueryClient();
  const [sessionError, setSessionError] = useState('');
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const isSsoEntry = useLocation().pathname.startsWith('/sso');
  useEffect(() => {
    const failed = () => setLogoutFailed(true);
    window.addEventListener('tele-logout-failed', failed);
    return () => window.removeEventListener('tele-logout-failed', failed);
  }, []);

  useEffect(() => {
    const storage = getConclusionDraftStorage();
    const clearSessionDrafts = (event: Event) => {
      const userId = teleSessionsEnabled()
        ? (event as CustomEvent<{ userId?: string }>).detail?.userId
        : useAuthStore.getState().user?.id;
      clearUserConclusionDrafts(storage, userId);
    };
    const unsubscribe = useAuthStore.subscribe((state, previous) => {
      if (!teleSessionsEnabled() && previous.user?.id !== state.user?.id) {
        clearUserConclusionDrafts(storage, previous.user?.id);
      }
    });
    window.addEventListener("tele-session-revoked", clearSessionDrafts);
    expireConclusionDrafts(storage);
    const expiry = window.setInterval(() => expireConclusionDrafts(storage), 60_000);
    return () => {
      unsubscribe();
      window.removeEventListener("tele-session-revoked", clearSessionDrafts);
      window.clearInterval(expiry);
    };
  }, []);

  useEffect(() => {
    if (!teleSessionsEnabled()) return;
    const clearSessionQueries = () => queryClient.clear();
    window.addEventListener('tele-session-revoked', clearSessionQueries);
    window.addEventListener('tele-session-access-lost', clearSessionQueries);
    return () => {
      window.removeEventListener('tele-session-revoked', clearSessionQueries);
      window.removeEventListener('tele-session-access-lost', clearSessionQueries);
    };
  }, [queryClient]);

  useEffect(() => {
    if (!teleSessionsEnabled()) { hydrate(); return; }
    if (isSsoEntry || hydrated || isRedirecting) return;
    let active = true;
    let retry: number | undefined;
    let running = false;
    const restore = async () => {
      if (!active || running) return;
      window.clearTimeout(retry);
      running = true;
      let outcome;
      try { outcome = await bootstrapTeleSession(); }
      catch { outcome = 'temporarily-unavailable'; }
      finally { running = false; }
      if (!active) return;
      if (outcome === 'restored') {
        setSessionError('');
      } else if (outcome === 'reauth-required' || outcome === 'ended') {
        setSessionError('Vui lòng mở lại Tele từ dentAI để xác thực phiên.');
      } else {
        setSessionError('Chưa khôi phục được phiên. Kiểm tra kết nối hoặc mở lại từ dentAI.');
        retry = window.setTimeout(() => void restore(), 30_000);
      }
    };
    const wake = () => {
      if (document.visibilityState === 'visible') void restore();
    };
    void restore();
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      active = false;
      window.clearTimeout(retry);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [hydrate, isSsoEntry, hydrated, isRedirecting, revision]);

  useEffect(() => {
    if (!teleSessionsEnabled() || !hydrated || !authenticated || isSsoEntry) return;
    const failed = () => setSessionUnavailable(true);
    const recovered = () => setSessionUnavailable(false);
    window.addEventListener('tele-session-unavailable', failed);
    window.addEventListener('tele-session-available', recovered);
    const stop = startTeleSessionSync();
    return () => {
      stop();
      window.removeEventListener('tele-session-unavailable', failed);
      window.removeEventListener('tele-session-available', recovered);
    };
  }, [hydrated, authenticated, isSsoEntry, revision]);

  // Phiên đã xóa, tài liệu đích đang tải: không mount guard/trang đăng nhập Tele.
  if (isRedirecting) return logoutFailed ? <DentAiIconProvider><div role="alert" className="mx-auto flex max-w-lg flex-col gap-4 p-6">
    <Message severity="warn" text="Đã đóng phiên trên trang này nhưng chưa xác nhận đăng xuất ở máy chủ. Vui lòng thử lại." />
    <Button onClick={() => { setLogoutFailed(false); void logoutToDentAI(new URL(dentAiLoginUrl).origin); }}>Thử đăng xuất lại</Button>
  </div></DentAiIconProvider> : null;
  if (teleSessionsEnabled() && !isSsoEntry && !hydrated) return <DentAiIconProvider>
    <div className="grid min-h-dvh place-items-center bg-background p-6">
      <SsoStatus loadingText="Đang khôi phục phiên…" error={sessionError}
        retryUrl={`${new URL(dentAiLoginUrl).origin}/telemedicine/`} />
    </div>
  </DentAiIconProvider>;

  return (
    <DentAiIconProvider>{sessionUnavailable && <div role="status"><Message severity="warn" text="Tạm chưa xác minh được phiên. Đang thử lại; nội dung bạn đang nhập được giữ nguyên." /><Button asChild variant="outline"><a href={`${new URL(dentAiLoginUrl).origin}/telemedicine/`} target="_blank" rel="noopener noreferrer">Khôi phục phiên từ dentAI</a></Button></div>}<Routes>
      {/* ── Public ── */}
      <Route path="/login" element={<DentAILoginRedirect />} />
      <Route path="/register" element={<DentAILoginRedirect />} />
      <Route path="/unauthorized" element={<DentAILoginRedirect />} />
      <Route path="/sso/consume" element={<SSOPage />} />

      {/* ── Tất cả protected routes dùng 1 layout group duy nhất ── */}
      <Route
        element={
          <RequireAuth allowedRoles={["doctor", "receptionist", "admin", "super_admin"]}>
            <AppLayout key={revision} />
          </RequireAuth>
        }
      >
        {RETIRED_STAFF_ROUTES.map(path => (
          <Route key={path} path={path} element={<RoleRedirect />} />
        ))}
        {/* Doctor only */}

        <Route
          path="/schedule"
          element={<DoctorOnly><SchedulePage /></DoctorOnly>}
        />
        <Route
          path="/doctor/patients/:patientId"
          element={<DoctorOnly><PatientDetailPage /></DoctorOnly>}
        />
        <Route
          path="/call/:appointmentId"
          element={<DoctorOnly><VideoCallPage /></DoctorOnly>}
        />

        <Route
          path="/medical-records/:id"
          element={<DoctorOnly><MedicalRecordDetailPage /></DoctorOnly>}
        />

        {/* Doctor + Receptionist dùng chung — component tự phân biệt theo role */}
        <Route
          path="/appointments"
          element={<DoctorOrReceptionist><AppointmentsRouter /></DoctorOrReceptionist>}
        />

        {/* Admin dentAI và lễ tân */}
        <Route
          path="/receptionist/schedules"
          element={<ScheduleManagerOnly><ReceptionistScheduleManagerPage /></ScheduleManagerOnly>}
        />

      </Route>

      {/* ── Fallback: redirect về trang chủ theo role ── */}
      <Route path="/" element={<RoleRedirect />} />
      <Route path="/dashboard" element={<RoleRedirect />} />
      <Route path="*" element={<RoleRedirect />} />
    </Routes></DentAiIconProvider>
  );
}

function DentAILoginRedirect() {
  const { isAuthenticated } = useAuthStore();

  useEffect(() => {
    if (!isAuthenticated) window.location.replace(dentAiLoginUrl);
  }, [isAuthenticated]);

  if (isAuthenticated) {
    return <RoleRedirect />;
  }

  return null;
}

export default App;

