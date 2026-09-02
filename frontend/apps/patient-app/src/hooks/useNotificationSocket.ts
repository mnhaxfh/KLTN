// apps/patient-app/src/hooks/useNotificationSocket.ts (đổi tên từ useAppointmentSocket.ts, giống hệt bên doctor-admin-app)
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { connectNotificationSocket } from "@app/api-client";

export function useNotificationSocket() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = connectNotificationSocket(import.meta.env.VITE_WS_BASE_URL, (data) => {
      if (data.event !== "notification") return;
      // Luôn refetch cả 2 — không cần biết "type" cụ thể là APPOINTMENT hay CHAT,
      // vì backend giờ gộp mọi sự kiện vào chung 1 event "notification" (mục 11.2)
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
    });

    return () => socket.close();
  }, [queryClient]);
}