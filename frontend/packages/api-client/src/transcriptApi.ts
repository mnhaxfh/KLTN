import type { AxiosInstance } from "axios";

export interface TranscriptSegmentOut {
  id: string;
  speaker: "doctor" | "patient";
  text: string;
  start_ts: number;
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

export function createTranscriptApi(api: AxiosInstance) {
  return {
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
