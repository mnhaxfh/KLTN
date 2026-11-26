import type { AxiosInstance } from "axios";

export interface TranscriptSegmentOut {
  id: string;
  speaker: "doctor" | "patient";
  text: string;
  /** Thời điểm Unix tính bằng giây (có thể có phần thập phân), do agent ghi nhận. */
  start_ts: number;
  /** Thời điểm Unix tính bằng giây; không phải thời lượng đoạn thoại. */
  end_ts: number;
}

export interface TreatmentRecordOut {
  trieu_chung: string | null;
  tien_su: string | null;
  kham_lam_sang: string | null;
  chan_doan_so_bo: string | null;
  huong_dieu_tri: string | null;
  ket_luan: string | null;
  raw_transcript: string | null;
}

export interface TranscriptGapOut {
  event_id: string;
  speaker: "doctor" | "patient";
  start_ts: number;
  end_ts: number;
  dropped_duration_ms: number;
  dropped_frames: number;
  gap_count: number;
  recovered: boolean;
}

export interface TranscriptViewOut {
  appointment_id: string;
  room_name: string | null;
  segments: TranscriptSegmentOut[];
  gaps: TranscriptGapOut[];
}

export function createTranscriptApi(api: AxiosInstance) {
  return {
    getView: (appointmentId: string, signal?: AbortSignal, roomName?: string) => api
      .get<TranscriptViewOut>(`/calls/${appointmentId}/transcript-view`, { signal, params: roomName ? { room_name: roomName } : undefined })
      .then(r => {
        if (r.data.appointment_id !== appointmentId || r.data.room_name !== (roomName ?? null)
            || !Array.isArray(r.data.segments) || !Array.isArray(r.data.gaps)) throw new Error("Chưa xác minh được dữ liệu transcript.");
        return r.data;
      }),
    getTranscript: (appointmentId: string) =>
      api
        .get<TranscriptSegmentOut[]>(`/calls/${appointmentId}/transcript`)
        .then((r) => r.data),

    summarize: (appointmentId: string) =>
      api
        .post<TreatmentRecordOut>(`/calls/${appointmentId}/summarize`)
        .then((r) => r.data),
  };
}
