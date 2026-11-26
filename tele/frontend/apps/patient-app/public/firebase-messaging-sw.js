// public/firebase-messaging-sw.js
// Service Worker cho Firebase Cloud Messaging (Web Push khi tab đóng)
//
// ⚠️  QUAN TRỌNG: Thay các giá trị bên dưới bằng config Firebase thật của bạn.
//    File này KHÔNG thể đọc import.meta.env vì chạy ở service worker context,
//    không phải Vite bundle — phải hard-code hoặc dùng Workbox injectManifest.
//
// Lấy config tại: Firebase Console → Project Settings → General → Your apps → Web app

importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "replace-with-firebase-api-key",
  authDomain: "replace-with-firebase-auth-domain",
  projectId: "replace-with-firebase-project-id",
  storageBucket: "replace-with-firebase-storage-bucket",
  messagingSenderId: "replace-with-firebase-sender-id",
  appId: "replace-with-firebase-app-id"
});

const messaging = firebase.messaging();

// Background notification handler — chạy khi tab đóng hoặc ẩn
messaging.onBackgroundMessage((payload) => {
  console.log("[SW] Background push received:", payload);

  const { title = "Thông báo mới", body = "" } = payload.notification ?? {};

  self.registration.showNotification(title, {
    body,
    icon: "/vite.svg",           // đổi thành icon app nếu có
    badge: "/vite.svg",
    data: payload.data ?? {},    // dùng để điều hướng khi click (xem notificationclick bên dưới)
  });
});

// Click vào notification hệ điều hành → focus tab hoặc mở tab mới → điều hướng
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = event.notification.data?.url ?? "/";

  event.waitUntil(
    clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        // Nếu đã có tab đang mở → focus vào tab đó
        for (const client of clientList) {
          if ("focus" in client) {
            client.focus();
            client.navigate(targetUrl);
            return;
          }
        }
        // Không có tab nào → mở tab mới
        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }
      })
  );
});
