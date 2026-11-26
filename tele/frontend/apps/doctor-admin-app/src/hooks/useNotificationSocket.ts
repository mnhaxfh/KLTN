import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { connectNotificationSocket, useAuthStore, refreshAppointmentViews, applyAppointmentNotification } from "@app/api-client";

export function useNotificationSocket() {
  const queryClient = useQueryClient();
  const user = useAuthStore(state => state.user);
  useEffect(() => {
    if (!user) return;
    let active = true;
    const current = () => {
      const state = useAuthStore.getState();
      return active && !state.isRedirecting && state.user?.id === user.id && state.user?.role === user.role;
    };
    const refresh = () => {
      if (current() && document.visibilityState === 'visible') refreshAppointmentViews(queryClient);
    };
    const socket = connectNotificationSocket(import.meta.env.VITE_WS_BASE_URL, data => {
      if (current()) applyAppointmentNotification(queryClient, data);
    }, refresh);
    // Bù sự kiện bị mất khi mạng gián đoạn hoặc máy vừa thức dậy.
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      socket.close();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [queryClient, user]);
}
