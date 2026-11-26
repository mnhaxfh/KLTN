import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthStore } from "@app/api-client";
import { conclusionDraftKey, getConclusionDraftStorage, readConclusionDraft, removeConclusionDraft, writeConclusionDraft } from "../lib/conclusionDraftStorage";

/** Local-only draft. A recovered draft is applied only by an explicit action. */
export function useConclusionDraft(userId: string | undefined, appointmentId: string | undefined, value: string, dirty: boolean, autoFilled: boolean) {
  const key = userId && appointmentId ? conclusionDraftKey(userId, appointmentId) : null;
  const [pendingDraft, setPendingDraft] = useState(() => key ? readConclusionDraft(getConclusionDraftStorage(), key) : null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wasDirty = useRef(false);
  const latest = useRef({ value, dirty, autoFilled });
  latest.current = { value, dirty, autoFilled };

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    if (key) removeConclusionDraft(getConclusionDraftStorage(), key);
    setPendingDraft(null);
    setSavedAt(null);
    setError(null);
  }, [key]);

  const persist = useCallback(() => {
    const auth = useAuthStore.getState();
    if (!key || !auth.isAuthenticated || auth.user?.id !== userId || !latest.current.dirty) return;
    const timestamp = Date.now();
    const text = latest.current.value;
    const success = writeConclusionDraft(getConclusionDraftStorage(), key, text, timestamp, { keepCleared: true, autoFilled: latest.current.autoFilled });
    setSavedAt(success ? timestamp : null);
    setError(success ? null : "Chưa lưu được bản nháp trên thiết bị.");
  }, [key, userId]);

  useEffect(() => {
    if (!dirty) {
      if (wasDirty.current) clear();
      wasDirty.current = false;
      return;
    }
    wasDirty.current = true;
    setPendingDraft(null);
    timer.current = setTimeout(persist, 400);
    const flush = () => { clearTimeout(timer.current); persist(); };
    const onHidden = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHidden);
      // Keep drafts when navigating to another page, including within the debounce window.
      persist();
    };
  }, [dirty, value, clear, persist]);

  const restore = useCallback(() => {
    if (!key) return null;
    const draft = readConclusionDraft(getConclusionDraftStorage(), key);
    setPendingDraft(null);
    setSavedAt(draft?.timestamp ?? null);
    return draft;
  }, [key]);

  return { pendingDraft, savedAt, error, clear, restore, retry: persist };
}
