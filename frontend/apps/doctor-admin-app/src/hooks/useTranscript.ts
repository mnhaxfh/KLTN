import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api } from "../api";
import { createTranscriptApi, type TreatmentRecordOut } from "@app/api-client";

const transcriptApi = createTranscriptApi(api);

/**
 * Poll transcript mỗi 3 giây khi enabled (đang trong call),
 * đồng thời cung cấp mutation gọi endpoint summarize.
 */
export function useTranscript(appointmentId: string, enabled: boolean) {
  const [treatmentRecord, setTreatmentRecord] = useState<TreatmentRecordOut | null>(null);

  const { data: segments = [], isLoading } = useQuery({
    queryKey: ["transcript", appointmentId],
    queryFn: () => transcriptApi.getTranscript(appointmentId),
    enabled,
    refetchInterval: enabled ? 3000 : false,
    // Không throw lỗi khi chưa có transcript (404 → trả mảng rỗng)
    retry: false,
  });

  const summarizeMutation = useMutation({
    mutationFn: () => transcriptApi.summarize(appointmentId),
    onSuccess: (data) => setTreatmentRecord(data),
  });

  return {
    segments,
    isLoading,
    treatmentRecord,
    setTreatmentRecord,
    summarize: summarizeMutation.mutate,
    isSummarizing: summarizeMutation.isPending,
    summarizeError: summarizeMutation.error as Error | null,
  };
}
