import { useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useAuthStore } from "@app/api-client";
import { RequireAuth } from "@app/ui";
import AppLayout from "./layouts/AppLayout";
import ChatLayout from "./layouts/ChatLayout";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import DashboardPage from "./pages/DashboardPage";
import ProfilePage from "./pages/ProfilePage";
import TwinSelectPage from "./pages/TwinSelectPage";
import ChatPage from "./pages/ChatPage";
import ImageAnalysisPage from "./pages/ImageAnalysisPage";
import BookAppointmentPage from "./pages/BookAppointmentPage";
import MyAppointmentsPage from "./pages/MyAppointmentsPage";
import MedicalRecordListPage from "./pages/MedicalRecordListPage";
import MedicalRecordDetailPage from "./pages/MedicalRecordDetailPage";
import VideoCallPage from "./pages/VideoCallPage";
import SSOPage from "./pages/SSOPage";

function App() {
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  return (
    <Routes>
      {/* Public routes */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      {/* SSO entry point từ dentAI — KHÔNG wrap RequireAuth, tự xử lý auth */}
      <Route path="/sso" element={<SSOPage />} />

      {/* Protected routes */}
      <Route
        element={
          <RequireAuth allowedRoles={["patient"]}>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route element={<ChatLayout />}>
          <Route path="/chat" element={<TwinSelectPage />} />
          <Route path="/chat/:sessionId" element={<ChatPage />} />
        </Route>
        <Route path="/analyze" element={<ImageAnalysisPage />} />
        <Route path="/book" element={<BookAppointmentPage />} />
        <Route path="/appointments" element={<MyAppointmentsPage />} />
        <Route path="/medical-records" element={<MedicalRecordListPage />} />
        <Route path="/medical-records/:id" element={<MedicalRecordDetailPage />} />
        <Route path="/call/:appointmentId" element={<VideoCallPage />} />
      </Route>

      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}

export default App;