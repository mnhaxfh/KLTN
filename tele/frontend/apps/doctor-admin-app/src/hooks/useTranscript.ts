import { useQuery, useMutation } from "@tanstack/react-query";
import { api } from "../api";
import { createTranscriptApi, useAuthStore } from "@app/api-client";

const transcriptApi = createTranscriptApi(api);

/**
 * Poll transcript mỗi 3 giây khi enabled (đang trong call),
 * đồng thời cung cấp mutation gọi endpoint summarize.
 */
export function useTranscript(appointmentId: string, enabled: boolean, roomName?: string) {
  const userId = useAuthStore(state => state.user?.id);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["transcript", appointmentId, userId, roomName],
    queryFn: ({ signal }) => transcriptApi.getView(appointmentId, signal, roomName),
    enabled,
    refetchInterval: enabled ? 3000 : false,
    // Không tự thử lại liên tục; lỗi tải metadata phải hiện trạng thái chưa xác minh.
    retry: false,
  });

  const summarizeMutation = useMutation({
    mutationFn: () => transcriptApi.summarize(appointmentId),
  });

  return {
    segments: data?.segments ?? [],
    gaps: data?.gaps ?? [],
    isLoading,
    isError,
    refetch,
    summarize: summarizeMutation.mutateAsync,
    isSummarizing: summarizeMutation.isPending,
    summarizeError: summarizeMutation.error as Error | null,
  };
}
