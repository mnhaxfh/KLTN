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
    mutationFn: ({ id, status, reason }: { id: string; status: "pending" | "confirmed"; reason?: string }): Promise<AppointmentOut> =>
      status === "pending"
        ? appointmentApi.remove(id).then(() => ({ id } as AppointmentOut))
        : appointmentApi.updateStatus(id, { status: "cancelled", cancel_reason: reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["patient", "dashboard"] });
    },
  });
}