// apps/patient-app/src/hooks/useAppointments.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createAppointmentApi } from "@app/api-client";
import type { AppointmentOut } from "@app/api-client";

const appointmentApi = createAppointmentApi(api);

export function useMyAppointments(status?: string) {
  return useQuery({
    queryKey: ["appointments", status],
    queryFn: () => appointmentApi.list(status ? { status } : {}),
  });
}

export function useCreateAppointment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: appointmentApi.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["patient", "dashboard"] });
    },
  });
}

export function useCancelAppointment() {
  const queryClient = useQueryClient();
  return useMutation({
    // Huỷ ở BẤT KỲ trạng thái nào (pending/confirmed) đều dùng PUT /status cancelled
    // — backend sẽ nhả slot về AVAILABLE.
    // Không dùng DELETE vì backend không expose DELETE /appointments/{id} cho patient.
    mutationFn: ({
      id,
      reason,
    }: {
      id: string;
      status?: "pending" | "confirmed"; // giữ để không break callers cũ
      reason?: string;
    }): Promise<AppointmentOut> =>
      appointmentApi.updateStatus(id, {
        status: "cancelled",
        cancel_reason: reason,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["patient", "dashboard"] });
      // Invalidate available-times để open_count cập nhật sau khi huỷ
      queryClient.invalidateQueries({ queryKey: ["available-times"] });
      queryClient.invalidateQueries({ queryKey: ["available-dates"] });
    },
  });
}
