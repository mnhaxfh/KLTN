// packages/api-client/src/notificationSocket.ts
interface NotificationEvent {
  event: string;
  id?: string;
  title?: string;
  content?: string;
  type?: string;
  data?: Record<string, unknown>;
}

export function connectNotificationSocket(
  wsBaseUrl: string,
  onEvent: (data: NotificationEvent) => void
): WebSocket {
  const token = localStorage.getItem("access_token");
  const socket = new WebSocket(`${wsBaseUrl}/ws/notifications?token=${token}`);

  socket.onmessage = (msg) => {
    try {
      onEvent(JSON.parse(msg.data));
    } catch {
      // bỏ qua frame không phải JSON hợp lệ
    }
  };

  return socket;
}
