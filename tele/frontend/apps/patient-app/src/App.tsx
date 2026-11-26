import { lazy, useEffect, useState } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore, TELE_ROUTES, RETIRED_PATIENT_ROUTES } from "@app/api-client";
import { bootstrapTeleSession, teleSessionsEnabled, startTeleSessionSync, logoutToDentAI } from '@app/api-client';
import { Button, Card, CardContent, DentAiIconProvider, LockKeyhole, RequireAuth, SsoStatus, Message } from "@app/ui";
import AppLayout from "./layouts/AppLayout";
import DentAiProfileRedirect from "./pages/DentAiProfileRedirect";
import SSOPage from "./pages/SSOPage";
import { dentAiLoginUrl } from "./api";

const BookAppointmentPage = lazy(() => import('./pages/BookAppointmentPage'));
const MyAppointmentsPage = lazy(() => import('./pages/MyAppointmentsPage'));
const MedicalRecordDetailPage = lazy(() => import('./pages/MedicalRecordDetailPage'));
const VideoCallPage = lazy(() => import('./pages/VideoCallPage'));
const HomePage = lazy(() => import('./pages/HomePage'));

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

  // Không hiện trang "Chưa đăng nhập" khi đang rời Tele sang dentAI.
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
      <Route path="/login" element={<DentAILoginRedirect />} />
      <Route path="/register" element={<DentAILoginRedirect />} />
      <Route path="/unauthorized" element={<DentAILoginRedirect />} />
      <Route path="/sso" element={<SSOPage />} />
      <Route path="/sso/consume" element={<SSOPage />} />
      <Route element={<RequireAuth allowedRoles={["patient"]}><AppLayout key={revision} /></RequireAuth>}>
        <Route path="/" element={<HomePage />} />
        {RETIRED_PATIENT_ROUTES.map(path => (
          <Route key={path} path={path} element={<Navigate to={path === "/medical-records" ? TELE_ROUTES.appointments : TELE_ROUTES.patientHome} replace />} />
        ))}
        <Route path="/profile" element={<DentAiProfileRedirect />} />
        <Route path="/book" element={<BookAppointmentPage />} />
        <Route path="/appointments" element={<MyAppointmentsPage />} />
        <Route path="/medical-records/:id" element={<MedicalRecordDetailPage />} />
        <Route path="/call/:appointmentId" element={<VideoCallPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes></DentAiIconProvider>
  );
}

function DentAILoginRedirect() {
  const { isAuthenticated, user } = useAuthStore();
  useEffect(() => {
    if (!isAuthenticated) window.location.replace(dentAiLoginUrl);
  }, [isAuthenticated]);
  if (!isAuthenticated) return null;
  if (isAuthenticated && user?.role === "patient") { return <Navigate to="/" replace />; }
  const baseUrl = (import.meta.env.VITE_DENTAI_WEB_URL || "http://localhost:3001").replace(/\/$/, "");
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4">
      <Card className="max-w-sm"><CardContent className="flex flex-col items-center gap-6 p-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[hsl(var(--primary-soft))]">
          <LockKeyhole size={28} className="text-primary" />
        </div>
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold text-foreground">Tài khoản không phù hợp</h1>
          <p className="text-sm text-muted-foreground">Trang này dành cho bệnh nhân. Vui lòng mở giao diện phù hợp với tài khoản của bạn.</p>
        </div>
        <Button asChild className="min-h-11 whitespace-normal"><a href={`${baseUrl}/dashboard/`}>
          Quay về dentAI (tài khoản không phải bệnh nhân)
        </a></Button>
      </CardContent></Card>
    </div>
  );
}

export default App;
