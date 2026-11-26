// packages/api-client/src/videoApi.ts
import type { AxiosInstance } from "axios";

export interface RoomStatus {
  room_name: string | null;
  call_state: "not_started" | "ongoing" | "ended";
  started_at: string | null;
  ended_at: string | null;
  end_reason: string | null;
  can_join: boolean;
  join_block_reason: string | null;
  join_opens_at?: string | null;
  join_too_early?: boolean;
  server_time?: string | null;
  attendance_deadline?: string | null;
  schedule_revision?: number;
  history_access_call_id?: string | null;
}

interface JoinResponse {
  room_name: string;
  livekit_url: string;
  token: string;
}

export function createVideoApi(api: AxiosInstance) {
  return {
    getRoomStatus: (appointmentId: string, signal?: AbortSignal) =>
      api.get<RoomStatus>(`/video/room/${appointmentId}`, { signal }).then((r) => r.data),

    join: (appointmentId: string) =>
      api.post<JoinResponse>("/video/join", { appointment_id: appointmentId }).then((r) => r.data),

    end: (appointmentId: string) =>
      api.post(`/video/end`, { appointment_id: appointmentId }).then((r) => r.data),
  };
}
