// pages/NotificationListPage.tsx (giống hệt 2 app)
import { useNotifications, useMarkRead } from "../hooks/useNotifications";

export default function NotificationListPage() {
  const { data: notifications = [], isLoading } = useNotifications();
  const markRead = useMarkRead();

  if (isLoading) return <div className="p-6">Đang tải...</div>;

  return (
    <div className="max-w-xl mx-auto mt-8 space-y-2">
      <h1 className="text-xl font-semibold mb-4">Tất cả thông báo</h1>
      {notifications.map((n) => (
        <div
          key={n.id}
          onClick={() => !n.is_read && markRead.mutate(n.id)}
          className={`border rounded p-3 cursor-pointer ${!n.is_read ? "bg-blue-50" : ""}`}
        >
          <p className="font-medium text-sm">{n.title}</p>
          <p className="text-sm text-gray-500">{n.content}</p>
          <p className="text-xs text-gray-400 mt-1">{new Date(n.created_at).toLocaleString("vi-VN")}</p>
        </div>
      ))}
    </div>
  );
}