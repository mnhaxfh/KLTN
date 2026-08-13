import { useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useAuthStore } from "@app/api-client";
import { RequireAuth } from "@app/ui";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import DashboardPage from "./pages/DashboardPage";
import PendingApprovalPage from "./pages/PendingApprovalPage";

function App() {
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      {/* Trang chờ duyệt — chỉ cần đăng nhập, không cần approved */}
      <Route
        path="/pending-approval"
        element={
          <RequireAuth allowedRoles={["doctor", "admin"]}>
            <PendingApprovalPage />
          </RequireAuth>
        }
      />
      {/* Dashboard — doctor phải approved, admin luôn vào được */}
      <Route
        path="/dashboard"
        element={
          <RequireAuth allowedRoles={["doctor", "admin"]} requireApproved={true}>
            <DashboardPage />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}

export default App;
