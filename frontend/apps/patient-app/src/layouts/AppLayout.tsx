// apps/patient-app/src/layouts/AppLayout.tsx
import { Link, Outlet, useNavigate } from "react-router-dom";
import { useAuthStore } from "@app/api-client";

export default function AppLayout() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b px-6 py-3 flex justify-between items-center shadow-sm">
        <div className="flex gap-6">
          <Link
            to="/dashboard"
            className="text-sm font-medium text-gray-700 hover:text-primary transition-colors"
          >
            Dashboard
          </Link>
          <Link
            to="/profile"
            className="text-sm font-medium text-gray-700 hover:text-primary transition-colors"
          >
            Hồ sơ của tôi
          </Link>
          <Link
            to="/chat"
            className="text-sm font-medium text-gray-700 hover:text-primary transition-colors"
          >
            Chat AI
          </Link>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-gray-600 font-medium">
            {user?.full_name ?? user?.email}
          </span>
          <button
            onClick={handleLogout}
            className="text-sm text-red-500 hover:text-red-700 font-medium transition-colors"
          >
            Đăng xuất
          </button>
        </div>
      </nav>

      <main className="p-6">
        <Outlet />
      </main>
    </div>
  );
}
