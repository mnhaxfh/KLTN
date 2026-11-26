// apps/doctor-admin-app/src/hooks/useTranscriptView.ts
// Hook lấy transcript cho lịch hẹn đã hoàn thành (xem lại, không poll).
// Khác useTranscript: không poll; mở lại luôn đối soát các cập nhật cuối phiên.
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { createTranscriptApi, useAuthStore } from "@app/api-client";

const transcriptApi = createTranscriptApi(api);

export function useTranscriptView(appointmentId: string | null) {
  const userId = useAuthStore(state => state.user?.id);
  return useQuery({
    queryKey: ["transcript-view", appointmentId, userId],
    queryFn: ({ signal }) => transcriptApi.getView(appointmentId!, signal),
    enabled: !!appointmentId && !!userId,
    retry: 1,
    // Mở lại phải đối soát cả metadata có thể vừa được agent gửi khi đóng phòng.
    staleTime: 0,
  });
}
