// apps/patient-app/src/layouts/AppLayout.tsx
import { Link, Outlet, useNavigate, useLocation } from "react-router-dom";
import { NotificationBell } from "@app/ui";
import { useAuthStore } from "@app/api-client";
import { useNotificationSocket } from "../hooks/useNotificationSocket";
import { useNotifications, useMarkRead, useMarkAllRead } from "../hooks/useNotifications";

export default function AppLayout() {
  useNotificationSocket();

  const { data: notifications = [] } = useNotifications();
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();

  const handleItemClick = (n: { type: string | null; data: Record<string, unknown> | null }) => {
    if (n.type === "APPOINTMENT" && n.data?.appointment_id) navigate("/appointments");
  };

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  const isActive = (path: string) =>
    path === "/medical-records"
      ? location.pathname.startsWith("/medical-records")
      : location.pathname === path;

  const NAV_ITEMS = [
    { path: "/dashboard", label: "📊 Dashboard" },
    { path: "/appointments", label: "📅 Lịch khám của tôi" },
    { path: "/book", label: "➕ Đặt lịch khám" },
    { path: "/medical-records", label: "🗂️ Bệnh án của tôi" },
    { path: "/analyze", label: "🖼️ Phân tích ảnh" },
    { path: "/chat", label: "💬 Chat AI" },
    { path: "/profile", label: "👤 Hồ sơ" },
  ];

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <nav className="bg-white border-b px-6 py-3 flex justify-between items-center shadow-sm sticky top-0 z-50">
        <div className="flex items-center gap-6">
          <Link to="/dashboard" className="font-semibold text-lg text-blue-600 flex items-center gap-2">
            🏥 Telehealth Patient
          </Link>
          <div className="flex items-center gap-4">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={`text-sm font-medium transition-colors ${
                  isActive(item.path)
                    ? "text-blue-600 font-semibold border-b-2 border-blue-600 pb-0.5"
                    : "text-gray-700 hover:text-blue-600"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <NotificationBell
            notifications={notifications}
            onMarkRead={(id) => markRead.mutate(id)}
            onMarkAllRead={() => markAllRead.mutate()}
            onItemClick={handleItemClick}
          />
          <span className="text-sm text-gray-700 font-medium">
            {user?.full_name ?? user?.email}
          </span>
          <button
            onClick={handleLogout}
            className="text-sm bg-gray-100 hover:bg-red-50 text-gray-700 hover:text-red-600 px-3 py-1.5 rounded-md font-medium transition-colors border"
          >
            Đăng xuất
          </button>
        </div>
      </nav>

      <main className="flex-1 p-6 max-w-5xl w-full mx-auto">
        <Outlet />
      </main>
    </div>
  );
}
