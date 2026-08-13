import { useAuthStore } from "@app/api-client";

export default function DashboardPage() {
  const { user, logout } = useAuthStore();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-gray-50 p-8">
      <div className="w-full max-w-md rounded-xl bg-white p-8 shadow space-y-4">
        <h1 className="text-2xl font-semibold text-gray-900">
          Xin chào, {user?.full_name ?? user?.email} 👋
        </h1>
        <p className="text-sm text-gray-500">
          Vai trò:{" "}
          <span className="font-medium capitalize">{user?.role}</span>
        </p>
        <p className="text-sm text-gray-500">
          Email: <span className="font-medium">{user?.email}</span>
        </p>
        {user?.role === "doctor" && (
          <p className="text-sm text-gray-500">
            Trạng thái:{" "}
            <span className="font-medium text-green-600 capitalize">
              {user.approval_status}
            </span>
          </p>
        )}
        <button
          onClick={logout}
          className="w-full rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          Đăng xuất
        </button>
      </div>
    </div>
  );
}
