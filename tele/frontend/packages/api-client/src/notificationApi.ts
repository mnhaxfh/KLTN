// packages/api-client/src/notificationApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

export type NotificationOut = components["schemas"]["NotificationOut"] & {
  source?: "dentai" | "tele";
  link?: string;
  target?: string;
  kind?: 'share' | 'processing' | 'message' | 'result' | 'role' | 'system' | null;
  level?: 'info' | 'success' | 'warning' | 'error' | null;
};
export interface NotificationInbox {
  results: NotificationOut[];
  unread_count: number;
  sync_pending: boolean;
}

export function createNotificationApi(api: AxiosInstance) {
  return {
    inbox: () => api.get<NotificationInbox>("/notifications/inbox").then(r => r.data),
    list: (params?: { is_read?: boolean; limit?: number; offset?: number }) =>
      api.get<NotificationOut[]>("/notifications", { params }).then((r) => r.data),

    markRead: (notificationId: string) =>
      api.put<{ updated_count: number }>("/notifications/read", { notification_id: notificationId }).then((r) => r.data),

    markAllRead: () =>
      api.put<{ updated_count: number }>("/notifications/read", { mark_all: true }).then((r) => r.data),

    registerDeviceToken: (fcmToken: string, platform: "web") =>
      api.post("/notifications/device-token", { fcm_token: fcmToken, platform }).then((r) => r.data),
  };
}
