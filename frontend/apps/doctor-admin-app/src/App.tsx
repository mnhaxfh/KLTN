import { useEffect } from "react";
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

function RequireApprovedDoctor({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);

  if (user?.role === "doctor" && user?.approval_status !== "approved") {
    return <PendingApprovalPage />;
  }

  return <>{children}</>;
}

function App() {
  const queryClient = useQueryClient();
  const hydrate = useAuthStore((s) => s.hydrate);
  const user = useAuthStore((s) => s.user);

  // Kết nối WebSocket cho real-time appointment updates (cho cả doctor và admin)
  useEffect(() => {
    const socket = connectNotificationSocket(import.meta.env.VITE_WS_BASE_URL, (data) => {
      if (data.event.startsWith("appointment_") || data.event === "new_appointment") {
        queryClient.invalidateQueries({ queryKey: ["appointments"] });
      }
    });
    return () => socket.close();
  }, [queryClient]);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      {/* Protected routes wrapped in AppLayout */}
      <Route
        element={
          <RequireAuth allowedRoles={["doctor", "admin", "super_admin"]}>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route
          path="/doctor/dashboard"
          element={
            <RequireApprovedDoctor>
              <DoctorDashboardPage />
            </RequireApprovedDoctor>
          }
        />
        <Route
          path="/appointments"
          element={
            <RequireApprovedDoctor>
              <AppointmentRequestsPage />
            </RequireApprovedDoctor>
          }
        />
        <Route
          path="/doctor/patients/:patientId"
          element={
            <RequireApprovedDoctor>
              <PatientDetailPage />
            </RequireApprovedDoctor>
          }
        />
        <Route
          path="/call/:appointmentId"
          element={
            <RequireApprovedDoctor>
              <VideoCallPage />
            </RequireApprovedDoctor>
          }
        />
        <Route path="/admin/doctors" element={<DoctorApprovalPage />} />
        <Route
          path="/medical-records"
          element={
            <RequireApprovedDoctor>
              <MedicalRecordListPage />
            </RequireApprovedDoctor>
          }
        />
        <Route
          path="/medical-records/:id"
          element={
            <RequireApprovedDoctor>
              <MedicalRecordDetailPage />
            </RequireApprovedDoctor>
          }
        />
      </Route>

      {/* Redirect /dashboard to appropriate route */}
      <Route
        path="/dashboard"
        element={
          user?.role === "admin" || user?.role === "super_admin" ? (
            <Navigate to="/admin/doctors" replace />
          ) : (
            <Navigate to="/doctor/dashboard" replace />
          )
        }
      />

      {/* Default root redirect */}
      <Route
        path="/"
        element={
          user ? (
            user.role === "doctor" ? (
              <Navigate to="/doctor/dashboard" replace />
            ) : user.role === "admin" || user.role === "super_admin" ? (
              <Navigate to="/admin/doctors" replace />
            ) : (
              <Navigate to="/login" replace />
            )
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
