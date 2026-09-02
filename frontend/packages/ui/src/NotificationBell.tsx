// packages/ui/src/NotificationBell.tsx
import { useState } from "react";

interface NotificationItem {
  id: string;
  title: string;
  content: string | null;
  type: string | null;
  data: Record<string, unknown> | null;
  is_read: boolean;
  created_at: string;
}

export function NotificationBell({
  notifications,
  onMarkRead,
  onMarkAllRead,
  onItemClick,
}: {
  notifications: NotificationItem[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onItemClick: (item: NotificationItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} className="relative p-2">
        🔔
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full w-4 h-4 flex items-center justify-center">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 bg-white border rounded-lg shadow-lg z-50 max-h-96 overflow-y-auto">
          <div className="flex justify-between items-center p-3 border-b">
            <span className="font-medium text-sm">Thông báo</span>
            {unreadCount > 0 && (
              <button onClick={onMarkAllRead} className="text-xs text-blue-600 hover:underline">
                Đánh dấu tất cả đã đọc
              </button>
            )}
          </div>

          {notifications.length === 0 && (
            <p className="text-sm text-gray-400 text-center p-6">Chưa có thông báo nào.</p>
          )}

          {notifications.map((n) => (
            <button
              key={n.id}
              onClick={() => {
                if (!n.is_read) onMarkRead(n.id);
                onItemClick(n);
                setOpen(false);
              }}
              className={`block w-full text-left p-3 border-b hover:bg-gray-50 ${!n.is_read ? "bg-blue-50" : ""}`}
            >
              <p className="text-sm font-medium">{n.title}</p>
              {n.content && <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{n.content}</p>}
              <p className="text-xs text-gray-400 mt-1">{new Date(n.created_at).toLocaleString("vi-VN")}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}