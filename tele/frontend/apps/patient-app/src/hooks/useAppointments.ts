// apps/patient-app/src/hooks/useAppointments.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createAppointmentApi, refreshAppointmentViews, useAuthStore } from "@app/api-client";
import type { AppointmentCreate, AppointmentOut } from "@app/api-client";
import { observeJoinWindow, useJoinWindowRefresh } from "@app/ui";
import {
  completeBookingRequest,
  getBookingRequestKey,
} from "../lib/bookingRequest";

const appointmentApi = createAppointmentApi(api);

export function useMyAppointments(status?: string) {
  const userId = useAuthStore((state) => state.user?.id);
  const query = useQuery({
    queryKey: ["appointments", userId, status],
    queryFn: ({ signal }) => observeJoinWindow(() => appointmentApi.list(status ? { status } : {}, signal)),
    refetchInterval: 30_000,
  });
  useJoinWindowRefresh(query.data, query.refetch, !query.isError);
  return { ...query, data: query.data?.value };
}

export function useCreateAppointment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: AppointmentCreate) => {
      const ownerId = useAuthStore.getState().user?.id;
      const ownerRevision = useAuthStore.getState().revision;
      if (!ownerId)
        throw new Error("Vui lòng đăng nhập lại trước khi đặt lịch.");
      const key = await getBookingRequestKey(ownerId, payload);
      const isCurrentOwner = () =>
        useAuthStore.getState().user?.id === ownerId &&
        useAuthStore.getState().revision === ownerRevision;
      if (!isCurrentOwner()) throw new Error("Phiên đăng nhập đã thay đổi.");
      const appointment = await appointmentApi.create(payload, key);
      if (!isCurrentOwner()) throw new Error("Phiên đăng nhập đã thay đổi.");
      await completeBookingRequest(ownerId, payload);
      return appointment;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["patient", "dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["booking-dates"] });
      queryClient.invalidateQueries({ queryKey: ["booking-doctors"] });
      queryClient.invalidateQueries({ queryKey: ["booking-slots"] });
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
      refreshAppointmentViews(queryClient);
    },
  });
}
