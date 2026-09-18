// apps/doctor-admin-app/src/layouts/AppLayout.tsx
import { Link, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuthStore } from "@app/api-client";

export default function AppLayout() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  const isDoctor = user?.role === "doctor";
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";
  const isReceptionist = user?.role === "receptionist";

  const isActive = (path: string) => location.pathname === path;

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <nav className="bg-white border-b px-6 py-3 flex justify-between items-center shadow-sm sticky top-0 z-50">
        <div className="flex items-center gap-6">
          <span className="font-semibold text-lg text-blue-700 flex items-center gap-2">
            🏥 Telehealth Doctor & Admin
          </span>
          <div className="flex items-center gap-4">
            {isDoctor && (
              <>
                <Link
                  to="/doctor/dashboard"
                  className={`text-sm font-medium transition-colors ${
                    isActive("/doctor/dashboard")
                      ? "text-blue-600 font-semibold"
                      : "text-gray-700 hover:text-blue-600"
                  }`}
                >
                  📊 Tổng quan
                </Link>
                <Link
                  to="/appointments"
                  className={`text-sm font-medium transition-colors ${
                    isActive("/appointments")
                      ? "text-blue-600 font-semibold"
                      : "text-gray-700 hover:text-blue-600"
                  }`}
                >
                  📅 Quản lý Lịch hẹn
                </Link>
                <Link
                  to="/medical-records"
                  className={`text-sm font-medium transition-colors ${
                    location.pathname.startsWith("/medical-records")
                      ? "text-blue-600 font-semibold"
                      : "text-gray-700 hover:text-blue-600"
                  }`}
                >
                  🗂️ Bệnh án
                </Link>
                <Link
                  to="/schedule"
                  className={`text-sm font-medium transition-colors ${
                    isActive("/schedule")
                      ? "text-blue-600 font-semibold"
                      : "text-gray-700 hover:text-blue-600"
                  }`}
                >
                  🗓️ Lịch làm việc
                </Link>
              </>
            )}
            {isAdmin && (
              <Link
                to="/admin/doctors"
                className={`text-sm font-medium transition-colors ${
                  isActive("/admin/doctors")
                    ? "text-blue-600 font-semibold"
                    : "text-gray-700 hover:text-blue-600"
                }`}
              >
                🩺 Duyệt Bác sĩ
              </Link>
            )}
            {isReceptionist && (
              <>
                <Link
                  to="/appointments"
                  className={`text-sm font-medium transition-colors ${
                    isActive("/appointments")
                      ? "text-blue-600 font-semibold"
                      : "text-gray-700 hover:text-blue-600"
                  }`}
                >
                  📅 Tất cả lịch hẹn
                </Link>
                <Link
                  to="/receptionist/schedules"
                  className={`text-sm font-medium transition-colors ${
                    isActive("/receptionist/schedules")
                      ? "text-blue-600 font-semibold"
                      : "text-gray-700 hover:text-blue-600"
                  }`}
                >
                  🗓️ Quản lý lịch bác sĩ
                </Link>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <span className="text-sm text-gray-800 font-medium block">
              {user?.full_name ?? user?.email}
            </span>
            <span className="text-xs text-gray-500 uppercase tracking-wide">
              {user?.role === "doctor"
                ? "Bác sĩ"
                : user?.role === "receptionist"
                ? "Lễ tân"
                : user?.role === "admin"
                ? "Quản trị"
                : user?.role === "super_admin"
                ? "Super Admin"
                : user?.role}
            </span>
          </div>
          <button
            onClick={handleLogout}
            className="text-sm bg-gray-100 hover:bg-red-50 text-gray-700 hover:text-red-600 px-3 py-1.5 rounded-md font-medium transition-colors border"
          >
            Đăng xuất
          </button>
        </div>
      </nav>

      <main className="flex-1 p-6 max-w-6xl w-full mx-auto">
        <Outlet />
      </main>
    </div>
  );
}
