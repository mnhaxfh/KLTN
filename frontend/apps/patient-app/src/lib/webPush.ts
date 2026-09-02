// apps/patient-app/src/lib/webPush.ts
import { initializeApp } from "firebase/app";
import { getMessaging, getToken, onMessage } from "firebase/messaging";
import { api } from "../api";
import { createNotificationApi } from "@app/api-client";

const notificationApi = createNotificationApi(api);

const firebaseApp = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
});

export async function registerWebPush() {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return;

  const messaging = getMessaging(firebaseApp);
  const token = await getToken(messaging, { vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY });
  await notificationApi.registerDeviceToken(token, "web");

  onMessage(messaging, (payload: import("firebase/messaging").MessagePayload) => {
    // Nhận push lúc tab ĐANG mở — lúc tab đóng, service worker tự hiện notification hệ điều hành
    console.log("Foreground push:", payload);
  });
}