// packages/api-client/src/notificationApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type NotificationOut = components["schemas"]["NotificationOut"];

export function createNotificationApi(api: AxiosInstance) {
  return {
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