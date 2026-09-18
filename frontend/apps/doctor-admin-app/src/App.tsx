import { useEffect, useRef } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore, connectNotificationSocket } from "@app/api-client";
import { RequireAuth } from "@app/ui";
import AppLayout from "./layouts/AppLayout";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import PendingApprovalPage from "./pages/PendingApprovalPage";
import DoctorDashboardPage from "./pages/DoctorDashboardPage";
import AppointmentRequestsPage from "./pages/AppointmentRequestsPage";
import DoctorApprovalPage from "./pages/DoctorApprovalPage";
import PatientDetailPage from "./pages/PatientDetailPage";
import VideoCallPage from "./pages/VideoCallPage";
import MedicalRecordListPage from "./pages/MedicalRecordListPage";
import MedicalRecordDetailPage from "./pages/MedicalRecordDetailPage";
import SchedulePage from "./pages/SchedulePage";
import ReceptionistScheduleManagerPage from "./pages/ReceptionistScheduleManagerPage";

// Guard chỉ cho bác sĩ đã approved
function DoctorOnly({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user || user.role !== "doctor") return <Navigate to="/" replace />;
  if (user.approval_status !== "approved") return <PendingApprovalPage />;
  return <>{children}</>;
}

// Guard chỉ cho receptionist
function ReceptionistOnly({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user || user.role !== "receptionist") return <Navigate to="/" replace />;
  return <>{children}</>;
}

// Guard chỉ cho admin/super_admin
function AdminOnly({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user || (user.role !== "admin" && user.role !== "super_admin"))
    return <Navigate to="/" replace />;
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
  if (user.role === "doctor") return <Navigate to="/doctor/dashboard" replace />;
  if (user.role === "receptionist") return <Navigate to="/appointments" replace />;
  if (user.role === "admin" || user.role === "super_admin")
    return <Navigate to="/admin/doctors" replace />;
  return <Navigate to="/login" replace />;
}

function App() {
  const queryClient = useQueryClient();
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const queryClientRef = useRef(queryClient);
  queryClientRef.current = queryClient;

  useEffect(() => {
    const wsBase = import.meta.env.VITE_WS_BASE_URL;
    if (!wsBase) return;
    const socket = connectNotificationSocket(wsBase, (data) => {
      if (data.event.startsWith("appointment_") || data.event === "new_appointment") {
        queryClientRef.current.invalidateQueries({ queryKey: ["appointments"] });
      }
    });
    return () => socket.close();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Routes>
      {/* ── Public ── */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      {/* ── Tất cả protected routes dùng 1 layout group duy nhất ── */}
      <Route
        element={
          <RequireAuth allowedRoles={["doctor", "receptionist", "admin", "super_admin"]}>
            <AppLayout />
          </RequireAuth>
        }
      >
        {/* Doctor only */}
        <Route
          path="/doctor/dashboard"
          element={<DoctorOnly><DoctorDashboardPage /></DoctorOnly>}
        />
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
          path="/medical-records"
          element={<DoctorOnly><MedicalRecordListPage /></DoctorOnly>}
        />
        <Route
          path="/medical-records/:id"
          element={<DoctorOnly><MedicalRecordDetailPage /></DoctorOnly>}
        />

        {/* Doctor + Receptionist dùng chung — component tự phân biệt theo role */}
        <Route
          path="/appointments"
          element={<DoctorOrReceptionist><AppointmentRequestsPage /></DoctorOrReceptionist>}
        />

        {/* Receptionist only */}
        <Route
          path="/receptionist/schedules"
          element={<ReceptionistOnly><ReceptionistScheduleManagerPage /></ReceptionistOnly>}
        />

        {/* Admin only */}
        <Route
          path="/admin/doctors"
          element={<AdminOnly><DoctorApprovalPage /></AdminOnly>}
        />
      </Route>

      {/* ── Fallback: redirect về trang chủ theo role ── */}
      <Route path="/" element={<RoleRedirect />} />
      <Route path="/dashboard" element={<RoleRedirect />} />
      <Route path="*" element={<RoleRedirect />} />
    </Routes>
  );
}

export default App;
