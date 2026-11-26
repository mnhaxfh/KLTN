import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createLiveScribeApi, createVideoApi, useAuthStore,
  type LiveScribeOperation, type LiveScribeSnapshot,
} from "@app/api-client";
import { api } from "../api";
import { mergeScribeSnapshot, sameScribeScope, type ScribeScope, type ScribeView } from "../lib/liveScribeSnapshot";

const scribeApi = createLiveScribeApi(api);
const videoApi = createVideoApi(api);
type CallStatus = "idle" | "connecting" | "connected" | "reconnecting" | "ended" | "error";
type TransportError = { response?: { status?: number; data?: { detail?: string | { error_code?: string; retry_after_sec?: number } } } };
function failure(error: unknown) {
  const response = (error as TransportError)?.response;
  const detail = response?.data?.detail;
  return {
    status: response?.status,
    code: typeof detail === "string" ? detail : detail?.error_code,
    retry: typeof detail === "object" && typeof detail?.retry_after_sec === "number" ? detail.retry_after_sec : 0,
  };
}
function accessDenied(error: unknown) { return [401, 403, 404].includes(failure(error).status ?? 0); }

/** All transport/lifecycle logic lives here so the view can later consume SSE. */
export function useLiveScribe(appointmentId: string, callStatus: CallStatus) {
  const identity = useAuthStore(state => state.user?.id) ?? "";
  const mountId = useId();
  const queryClient = useQueryClient();
  const [room, setRoom] = useState<{ name: string; closed: boolean }>();
  const [denied, setDenied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [finalizeError, setFinalizeError] = useState<string | null>(null);
  const [resumeRetryAt, setResumeRetryAt] = useState(0);
  const attemptedFinalize = useRef(new Set<string>());
  const patchPending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // No retry/focus/reconnect request, including after failure or enabled=false.
  // Keep the in-flight read through StrictMode's effect replay (no abort signal).
  const capability = useQuery({
    queryKey: ["liveScribe", "capability", identity, mountId],
    queryFn: () => scribeApi.getConfig(),
    enabled: Boolean(identity), staleTime: Infinity, retry: false,
    refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const enabled = capability.data?.enabled === true;
  const joined = callStatus === "connected" || callStatus === "reconnecting" || callStatus === "ended";
  // A separate post-join read avoids the page's possibly stale pre-join room cache.
  const roomQuery = useQuery({
    queryKey: ["liveScribe", "room", identity, appointmentId, mountId, callStatus],
    queryFn: () => videoApi.getRoomStatus(appointmentId),
    enabled: enabled && !denied && joined, retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  useEffect(() => {
    if (accessDenied(roomQuery.error)) setDenied(true);
    if (!roomQuery.data?.room_name) return;
    const name = roomQuery.data.room_name;
    setRoom(previous => {
      // A newly created room observed after end must not replace the room just used.
      if (callStatus === "ended" && previous && previous.name !== name) return previous;
      return { name, closed: roomQuery.data.call_state === "ended" };
    });
  }, [roomQuery.data, roomQuery.error, callStatus]);

  const scope = useMemo<ScribeScope | undefined>(() => room?.name
    ? { identity, appointmentId, roomName: room.name } : undefined, [identity, appointmentId, room?.name]);
  useEffect(() => {
    setActionError(null);
    setFinalizeError(null);
    setResumeRetryAt(0);
  }, [identity, appointmentId, room?.name]);
  const active = useRef<ScribeScope | undefined>(scope);
  active.current = scope;
  const draftKey = useMemo(() => ["liveScribe", "draft", identity, appointmentId, room?.name, mountId], [identity, appointmentId, room?.name, mountId]);
  const stillActive = useCallback((target: ScribeScope) => mounted.current && !!active.current && sameScribeScope(target, active.current), []);
  const draft = useQuery({
    queryKey: draftKey,
    queryFn: async ({ signal }) => {
      const target = scope!;
      const previous = queryClient.getQueryData<ScribeView>(draftKey);
      try {
        const response = await scribeApi.get(appointmentId, target.roomName, previous?.snapshot.version, signal);
        const merged = mergeScribeSnapshot(queryClient.getQueryData<ScribeView>(draftKey), response, target, active.current ?? target, Date.now());
        if (!merged) throw new Error("Missing full live-scribe snapshot");
        return merged;
      } catch (error) {
        if (stillActive(target) && accessDenied(error)) setDenied(true);
        throw error;
      }
    },
    enabled: enabled && !denied && joined && Boolean(scope), retry: false,
    refetchInterval: query => enabled && !denied && joined && !query.state.data?.snapshot.final && !accessDenied(query.state.error) ? 1750 : false,
    // Follow TanStack Query's existing foreground-only polling convention.
    refetchIntervalInBackground: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const accept = useCallback((snapshot: LiveScribeSnapshot, target: ScribeScope) => {
    if (!stillActive(target)) return;
    queryClient.setQueryData<ScribeView>(draftKey, previous =>
      mergeScribeSnapshot(previous, snapshot, target, active.current!, Date.now()));
  }, [queryClient, draftKey, stillActive]);
  const patch = useMutation({
    mutationFn: ({ target, version, operation }: { target: ScribeScope; version: number; operation: LiveScribeOperation }) =>
      scribeApi.patch(target.appointmentId, target.roomName, version, operation),
    retry: false,
  });
  const { mutateAsync: finalizeDraft, isPending: isFinalizePending } = useMutation({
    mutationFn: (target: ScribeScope) => scribeApi.finalize(target.appointmentId, target.roomName), retry: false,
  });

  useEffect(() => {
    if (!enabled || denied || !scope || !(callStatus === "ended" || room?.closed)) return;
    const target = scope;
    const key = JSON.stringify(target);
    if (attemptedFinalize.current.has(key)) return;
    // Mark before dispatch: one attempt per mounted room, including refusals.
    attemptedFinalize.current.add(key);
    void finalizeDraft(target).then(snapshot => accept(snapshot, target)).catch(error => {
      if (!stillActive(target)) return;
      if (accessDenied(error)) setDenied(true);
      setFinalizeError(failure(error).status === 409
        ? "Chưa chốt bản nháp: máy chủ chưa xác nhận phòng gọi đã đóng. Bản nháp gần nhất được giữ lại."
        : null);
    });
    // Dispatch only on lifecycle/room changes, never on polling or mutation updates.
  }, [enabled, denied, scope, room?.closed, callStatus, finalizeDraft, accept, stillActive]);

  async function apply(operation: LiveScribeOperation, expectedVersion?: number): Promise<boolean> {
    if (!enabled || denied || !scope || !draft.data || patchPending.current) return false;
    const target = scope;
    patchPending.current = true;
    setActionError(null);
    try {
      const snapshot = await patch.mutateAsync({ target, version: expectedVersion ?? draft.data.snapshot.version, operation });
      if (!stillActive(target)) return false;
      accept(snapshot, target);
      if (snapshot.storage_error) {
        setActionError("Thay đổi CHƯA được lưu do lỗi lưu trữ. Nội dung đang sửa được giữ lại.");
        return false;
      }
      return true;
    } catch (error) {
      if (!stillActive(target)) return false;
      const { status, code, retry } = failure(error);
      if (accessDenied(error)) setDenied(true);
      if (status === 409 && (code === "live_scribe_stale_version" || code === "live_scribe_resume_not_available")) {
        if (operation.operation !== "resume") setActionError("Thay đổi CHƯA được lưu vì bản nháp đã cập nhật. Nội dung đang sửa được giữ lại; kiểm tra rồi lưu lại.");
        await draft.refetch();
      } else if (status === 429 && code === "live_scribe_resume_rate_limited") {
        setResumeRetryAt(Date.now() + Math.max(0, retry) * 1000);
        setActionError("Chưa thể thử lại; vui lòng chờ hết thời gian bên dưới.");
      } else {
        setActionError(operation.operation === "resume"
          ? "Yêu cầu thử lại CHƯA được áp dụng vào bản nháp đã lưu. Kiểm tra trạng thái trước khi thử lại."
          : "Thay đổi CHƯA được lưu. Nội dung đang sửa được giữ lại; vui lòng thử lại.");
        if (status === 503) await draft.refetch();
      }
      return false;
    } finally {
      patchPending.current = false;
    }
  }

  return {
    enabled, roomName: room?.name, active: callStatus === "connected" || callStatus === "reconnecting",
    view: denied ? undefined : draft.data,
    isLoading: (roomQuery.isFetching || draft.isFetching) && !draft.data,
    loadError: denied ? "Không còn quyền truy cập bản nháp." : roomQuery.isError || draft.isError ? "Không tải được bản nháp. Nội dung gần nhất được giữ lại." : null,
    actionError, finalizeError, resumeRetryAt, isPatching: patch.isPending, canRetry: !denied,
    isFinalizing: isFinalizePending || Boolean(draft.data?.snapshot.finalize_requested && !draft.data.snapshot.final),
    retry: () => { if (enabled && !denied) { if (!room || roomQuery.isError) void roomQuery.refetch(); else void draft.refetch(); } },
    apply,
  };
}

export type LiveScribeController = ReturnType<typeof useLiveScribe>;
