import type { AxiosInstance } from "axios";

export const LIVE_SCRIBE_FIELDS = [
  "trieu_chung", "tien_su", "kham_lam_sang", "chan_doan_so_bo", "huong_dieu_tri", "ket_luan",
] as const;
export type LiveScribeField = typeof LIVE_SCRIBE_FIELDS[number];
export interface LiveScribeItem {
  text: string;
  source_segment_ids: string[];
  origin: "ai" | "doctor_edit";
}
export type LiveScribeClinicalDraft = Record<LiveScribeField, LiveScribeItem[]>;
export interface LiveScribeSnapshot {
  appointment_id: string;
  room_name: string;
  version: number;
  draft: LiveScribeClinicalDraft;
  locked_fields: LiveScribeField[];
  field_revisions: Partial<Record<LiveScribeField, number>>;
  suggested_questions: string[];
  changed_fields: LiveScribeField[];
  status: "listening" | "thinking" | "waiting_quota" | "waiting_provider" | "error";
  error_code: string | null;
  retry_after_sec: number | null;
  final: boolean;
  finalize_requested: boolean;
  processed_count: number;
  pending_count: number;
  consecutive_deferrals: number;
  deferral_started_at: string | null;
  deferral_elapsed_sec: number;
  deferral_limit_reached: boolean;
  deferral_limit_reason: "count" | "duration" | null;
  can_resume: boolean;
  storage_error: "persistence_unavailable" | null;
  session_started_at: string;
  model: string;
  prompt_version: string;
  processed_cursor: { count: number; last_segment_id: string | null };
}
export type LiveScribeResponse = LiveScribeSnapshot | { version: number; unchanged: true };
export type LiveScribeOperation =
  | { operation: "edit"; field: LiveScribeField; value: string }
  | { operation: "unlock"; field: LiveScribeField }
  | { operation: "resume" };

export function createLiveScribeApi(api: AxiosInstance) {
  const path = (appointmentId: string) => `/calls/${encodeURIComponent(appointmentId)}/live-scribe`;
  return {
    getConfig: () => api.get<{ enabled: boolean }>("/calls/live-scribe/config").then(r => r.data),
    get: (appointmentId: string, roomName: string, sinceVersion?: number, signal?: AbortSignal) =>
      api.get<LiveScribeResponse>(path(appointmentId), {
        params: { room_name: roomName, since_version: sinceVersion }, signal,
      }).then(r => r.data),
    patch: (appointmentId: string, roomName: string, expectedVersion: number, operation: LiveScribeOperation) =>
      api.patch<LiveScribeSnapshot>(path(appointmentId), {
        room_name: roomName, expected_version: expectedVersion, ...operation,
      }).then(r => r.data),
    finalize: (appointmentId: string, roomName: string) =>
      api.post<LiveScribeSnapshot>(`${path(appointmentId)}/finalize`, { room_name: roomName }).then(r => r.data),
  };
}
