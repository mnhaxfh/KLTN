import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@app/api-client";
import { ensureConsultationPdf } from "../lib/consultationPdf";

export function useConsultationPdf() {
  const client = useQueryClient();
  const userId = useAuthStore(state => state.user?.id);
  const revision = useAuthStore(state => state.revision);
  const alive = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = useCallback(async (recordId: string, appointmentId?: string) => {
    const current = () => alive.current && useAuthStore.getState().user?.id === userId && useAuthStore.getState().revision === revision;
    if (!current()) return false;
    setPending(true); setError(null);
    try {
      const record = await ensureConsultationPdf(recordId, { appointmentId, isCurrent: current });
      if (!current()) return false;
      client.setQueryData(["medical-records", record.id, userId], record);
      void Promise.all([
        client.invalidateQueries({ queryKey: ["medical-records"] }),
        client.invalidateQueries({ queryKey: ["medical-record-by-appointment"] }),
        client.invalidateQueries({ queryKey: ["doctor", "patient"] }),
      ]).catch(() => { /* Cache refresh must not hold clinical completion open. */ });
      return current();
    } catch (failure) {
      if (current()) setError(`Đã lưu kết luận, PDF chưa lưu. ${failure instanceof Error ? failure.message : "Vui lòng thử lại từ cửa sổ kết quả."}`);
      return false;
    } finally { if (current()) setPending(false); }
  }, [client, userId, revision]);
  return { run, pending, error };
}
