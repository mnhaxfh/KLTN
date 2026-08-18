// packages/api-client/src/appointmentApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

export type AppointmentOut = components["schemas"]["AppointmentOut"];
export type AppointmentCreate = components["schemas"]["AppointmentCreate"];

interface StatusUpdatePayload {
  status: "confirmed" | "completed" | "cancelled";
  cancel_reason?: string;
}

export function createAppointmentApi(api: AxiosInstance) {
  return {
    create: (payload: AppointmentCreate) =>
      api.post<AppointmentOut>("/appointments", payload).then((r) => r.data),

    list: (params?: { status?: string; from_date?: string; to_date?: string }) =>
      api.get<AppointmentOut[]>("/appointments", { params }).then((r) => r.data),

    getById: (id: string) => api.get<AppointmentOut>(`/appointments/${id}`).then((r) => r.data),

    updateStatus: (id: string, payload: StatusUpdatePayload) =>
      api.put<AppointmentOut>(`/appointments/${id}/status`, payload).then((r) => r.data),

    remove: (id: string) => api.delete(`/appointments/${id}`),
  };
}

export { connectAppointmentSocket } from "./appointmentSocket";