import { useAuthStore } from "@app/api-client";

export default function PendingApprovalPage() {
  const { user, logout } = useAuthStore();

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-md rounded-xl bg-white p-8 shadow text-center space-y-4">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-yellow-100">
          <svg
            className="h-8 w-8 text-yellow-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 9v2m0 4h.01M12 3a9 9 0 100 18A9 9 0 0012 3z"
            />
          </svg>
        </div>

        <h1 className="text-xl font-semibold text-gray-900">
          Tài khoản đang chờ duyệt
        </h1>
        <p className="text-sm text-gray-500">
          Xin chào <span className="font-medium">{user?.full_name ?? user?.email}</span>,
          tài khoản bác sĩ của bạn đang được admin xem xét.
          Bạn sẽ được thông báo qua email khi được chấp thuận.
        </p>
        <p className="text-xs text-gray-400">
          Trạng thái:{" "}
          <span className="font-medium text-yellow-600 capitalize">
            {user?.approval_status ?? "pending"}
          </span>
        </p>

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
