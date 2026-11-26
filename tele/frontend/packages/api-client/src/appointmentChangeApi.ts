import type { AxiosInstance } from 'axios';

export type ChangeKind = 'doctor_change' | 'reschedule' | 'cancel';
export type ChangeStatus = 'open' | 'in_progress' | 'resolved' | 'rejected' | 'withdrawn' | 'superseded';
export interface ChangeRequest {
  id: string; appointment_id: string; kind: ChangeKind; status: ChangeStatus;
  patient_message: string; original_scheduled_at: string; original_duration_minutes: number;
  version: number; is_current: boolean; created_at: string; updated_at: string; server_time: string;
  reason_internal?: string; is_urgent?: boolean; expected_schedule_revision?: number;
  original_doctor_id?: string; requested_by_id?: string; received_by_id?: string | null;
}
export interface ChangeRequestPayload {
  kind: ChangeKind; expected_schedule_revision: number; reason_internal: string; is_urgent: boolean;
}
export interface ChangeRequestFilters { appointment_id?: string; status?: ChangeStatus; kind?: ChangeKind; limit?: number; offset?: number }
export interface ProposalPayload { expected_request_version: number; doctor_id: string; scheduled_at: string; patient_message: string }
export interface PhoneDecisionPayload { expected_proposal_version: number; choice: 'approved' | 'rejected'; contacted_patient: true; contact_phone: string; note_internal: string }
export interface PatientDecisionPayload { expected_proposal_version: number; choice: 'approved' | 'rejected' }
export interface ProposalOption { doctor_id: string; doctor_name: string; scheduled_at: string; expires_at: string }
export interface ProposalOptions { appointment_id: string; schedule_revision: number; server_time: string; options: ProposalOption[] }
export interface ChangeEvent {
  version: number; action: string; actor_id: string | null; note_internal: string | null; created_at: string;
}
export interface ChangeRequestDetail { request: ChangeRequest; history?: ChangeEvent[] | null }
export interface ChangeRequestPage { items: ChangeRequest[]; total: number; limit: number; offset: number }
export interface ChangeProposal {
  id: string; request_id: string; appointment_id: string; version: number;
  status: 'awaiting_patient' | 'applied' | 'rejected' | 'expired' | 'withdrawn' | 'superseded' | 'unavailable';
  original_doctor_id: string; original_doctor_name: string; original_scheduled_at: string;
  doctor_id: string; doctor_name: string; scheduled_at: string; duration_minutes: number;
  expires_at: string; patient_message: string; schedule_revision: number; server_time: string;
  decision?: { choice: 'approved' | 'rejected'; channel: 'web' | 'phone'; on_behalf: boolean;
    actor_id: string; actor_name: string; created_at: string } | null;
}

export function createAppointmentChangeApi(api: AxiosInstance) {
  return {
    queue: (filters: ChangeRequestFilters, signal?: AbortSignal) => api.get<ChangeRequestPage>(
      '/appointment-change-requests', { params: filters, signal }).then(r => r.data),
    list: (appointmentId: string, signal?: AbortSignal) => api.get<ChangeRequestPage>('/appointment-change-requests',
      { params: { appointment_id: appointmentId, limit: 100 }, signal }).then(r => r.data),
    detail: (id: string, signal?: AbortSignal) => api.get<ChangeRequestDetail>(
      `/appointment-change-requests/${encodeURIComponent(id)}`, { signal }).then(r => r.data),
    create: (appointmentId: string, payload: ChangeRequestPayload, idempotencyKey: string) => api.post<ChangeRequest>(
      `/appointments/${encodeURIComponent(appointmentId)}/change-requests`, payload,
      { headers: { 'Idempotency-Key': idempotencyKey } }).then(r => r.data),
    withdraw: (id: string, expectedVersion: number) => api.post<ChangeRequest>(
      `/appointment-change-requests/${encodeURIComponent(id)}/withdraw`,
      { expected_request_version: expectedVersion }).then(r => r.data),
    proposals: (id: string, signal?: AbortSignal) => api.get<ChangeProposal[]>(
      `/appointment-change-requests/${encodeURIComponent(id)}/proposals`, { signal }).then(r => r.data),
    options: (appointmentId: string, date: string, signal?: AbortSignal) => api.get<ProposalOptions>(
      `/appointments/${encodeURIComponent(appointmentId)}/change-options`, { params: { target_date: date }, signal }).then(r => r.data),
    receive: (id: string, version: number) => api.post<ChangeRequest>(
      `/appointment-change-requests/${encodeURIComponent(id)}/receive`, { expected_request_version: version }).then(r => r.data),
    reject: (id: string, payload: { expected_request_version: number; note_internal: string; patient_message?: string }) => api.post<ChangeRequest>(
      `/appointment-change-requests/${encodeURIComponent(id)}/reject`, payload).then(r => r.data),
    propose: (id: string, payload: ProposalPayload, key: string) => api.post<ChangeProposal>(
      `/appointment-change-requests/${encodeURIComponent(id)}/proposals`, payload, { headers: { 'Idempotency-Key': key } }).then(r => r.data),
    withdrawProposal: (id: string, version: number, key: string) => api.post<ChangeProposal>(
      `/appointment-change-proposals/${encodeURIComponent(id)}/withdraw`, { expected_proposal_version: version }, { headers: { 'Idempotency-Key': key } }).then(r => r.data),
    phoneDecision: (id: string, payload: PhoneDecisionPayload, key: string) => api.post<ChangeProposal>(
      `/appointment-change-proposals/${encodeURIComponent(id)}/phone-decision`, payload, { headers: { 'Idempotency-Key': key } }).then(r => r.data),
    decide: (id: string, payload: PatientDecisionPayload, key: string) => api.post<ChangeProposal>(
      `/appointment-change-proposals/${encodeURIComponent(id)}/decision`, payload, { headers: { 'Idempotency-Key': key } }).then(r => r.data),
    providerCancel: (id: string, payload: { expected_schedule_revision: number; reason: string }, key: string) => api.post<{
      appointment_id: string; status: 'cancelled'; cancellation_source: 'provider'; schedule_revision: number
    }>(`/appointments/${encodeURIComponent(id)}/provider-cancel`, payload, { headers: { 'Idempotency-Key': key } }).then(r => r.data),
  };
}
