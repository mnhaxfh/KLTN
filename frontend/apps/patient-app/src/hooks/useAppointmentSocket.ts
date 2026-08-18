// apps/patient-app/src/hooks/useAppointmentSocket.ts (giống hệt bên doctor-admin-app, chỉ khác đường import "../api")
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { connectAppointmentSocket } from "@app/api-client";

type AppointmentEvent = { event: string; appointment_id: string };

export function useAppointmentSocket() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = connectAppointmentSocket(import.meta.env.VITE_WS_BASE_URL, (data: AppointmentEvent) => {
      // Không cần biết chi tiết payload — cứ có sự kiện appointment_* là refetch lại danh sách
      if (data.event.startsWith("appointment_") || data.event === "new_appointment") {
        queryClient.invalidateQueries({ queryKey: ["appointments"] });
      }
    });

    return () => socket.close();
  }, [queryClient]);
}