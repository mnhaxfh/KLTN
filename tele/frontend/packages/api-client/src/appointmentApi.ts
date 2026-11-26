// packages/api-client/src/appointmentApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

export type AppointmentOut = components["schemas"]["AppointmentOut"] & {
  patient_name?: string | null;
  patient_phone?: string | null;
  patient_date_of_birth?: string | null;
  doctor_specialty?: string | null;
  has_ai_context?: boolean;
  metadata_sync_pending?: boolean;
  ai_summary?: string | null;
  dental_case_id?: number | null;
  no_show_history?: {
    at: string;
    scheduled_at: string;
    actor_id: string;
    actor_role: string;
    reason: string;
  }[];
  scheduled_end_at?: string | null;
  attendance_deadline?: string | null;
  server_time?: string | null;
  is_overdue?: boolean;
  overdue_unconfirmed?: boolean;
  can_join?: boolean;
  join_block_reason?: string | null;
  join_opens_at?: string | null;
  join_too_early?: boolean;
  can_mark_no_show?: boolean;
  attendance_verification_pending?: boolean;
  schedule_revision?: number;
  can_change_doctor?: boolean;
  doctor_change_deadline?: string | null;
  doctor_change_block_reason?: string | null;
  can_request_change?: boolean;
  change_request_block_reason?: string | null;
  active_change_request?: { id: string; kind: string; status: string; version: number } | null;
  latest_change_proposal?: { id: string; request_id: string; status: string; expires_at: string } | null;
  cancellation_source?: 'patient' | 'provider' | null;
};

export interface DoctorOption {
  doctor_id: string;
  full_name: string;
  specialty: string | null;
}

export interface CompletedAppointmentHistoryOut {
  appointment_id: string;
  scheduled_at: string;
  doctor_id: string;
  doctor_name: string | null;
  reason: string | null;
  record_id: string | null;
}

export interface DoctorReassignmentOptions {
  appointment_id: string;
  current_doctor_id: string;
  current_doctor_name?: string | null;
  schedule_revision: number;
  scheduled_at: string;
  duration_minutes: number;
  server_time: string;
  change_deadline: string;
  can_change: boolean;
  block_reason: string | null;
  doctors: DoctorOption[];
}

export interface DoctorReassignmentPayload {
  doctor_id: string;
  expected_schedule_revision: number;
  reason: string;
}
export interface AppointmentCreate {
  doctor_id: string;
  scheduled_at: string;
  reason?: string | null;
  chat_session_id?: string | null;
  twin_id?: string | null;
  context_ref?: { case_ref: string; image_ref: string } | null;
  medical_record_id?: string | null;
}

export interface StatusUpdatePayload {
  status: "confirmed" | "completed" | "cancelled" | "rescheduled" | "no_show";
  cancel_reason?: string;
  scheduled_at?: string;
  no_show_reason?: string;
}

export function createAppointmentApi(api: AxiosInstance) {
  return {
    create: (
      payload: AppointmentCreate,
      idempotencyKey: string,
    ): Promise<AppointmentOut> =>
      api
        .post<AppointmentOut>("/appointments", payload, {
          headers: { "Idempotency-Key": idempotencyKey },
        })
        .then((r) => r.data),

    list: (params?: {
      status?: string;
      from_date?: string;
      to_date?: string;
    }, signal?: AbortSignal) =>
      api
        .get<AppointmentOut[]>("/appointments", { params, signal })
        .then((r) => r.data),

    getById: (id: string, signal?: AbortSignal) =>
      api
        .get<AppointmentOut>(`/appointments/${id}`, { signal })
        .then((r) => r.data),

    getCompletedHistory: (id: string, callId: string | null, signal?: AbortSignal) =>
      api
        .get<CompletedAppointmentHistoryOut[]>(`/appointments/${id}/completed-history`, {
          params: callId ? { call_id: callId } : undefined, signal,
        })
        .then((r) => r.data),

    getDoctorOptions: (id: string, signal?: AbortSignal) =>
      api
        .get<DoctorReassignmentOptions>(`/appointments/${id}/doctor-options`, {
          signal,
        })
        .then((r) => r.data),

    changeDoctor: (id: string, payload: DoctorReassignmentPayload) =>
      api
        .put<AppointmentOut>(`/appointments/${id}/doctor`, payload)
        .then((r) => r.data),

    updateStatus: (id: string, payload: StatusUpdatePayload) =>
      api
        .put<AppointmentOut>(`/appointments/${id}/status`, payload)
        .then((r) => r.data),

    remove: (id: string) => api.delete(`/appointments/${id}`),
  };
}
