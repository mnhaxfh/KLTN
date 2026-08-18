// packages/api-client/src/videoApi.ts
import type { AxiosInstance } from "axios";

interface RoomStatus {
  room_name: string;
  call_state: "not_started" | "ongoing" | "ended";
  started_at: string | null;
  ended_at: string | null;
}

interface JoinResponse {
  room_name: string;
  livekit_url: string;
  token: string;
}

export function createVideoApi(api: AxiosInstance) {
  return {
    getRoomStatus: (appointmentId: string) =>
      api.get<RoomStatus>(`/video/room/${appointmentId}`).then((r) => r.data),

    join: (appointmentId: string) =>
      api.post<JoinResponse>("/video/join", { appointment_id: appointmentId }).then((r) => r.data),

    end: (appointmentId: string) =>
      api.post(`/video/end`, { appointment_id: appointmentId }).then((r) => r.data),
  };
}