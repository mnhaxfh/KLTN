import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AxiosInstance } from 'axios';
import { createAppointmentChangeApi } from '../src/appointmentChangeApi.ts';

test('Gửi yêu cầu giữ khóa chống trùng và không gọi API đổi lịch trực tiếp', async () => {
  const calls: unknown[][] = [];
  const api = createAppointmentChangeApi({ post: async (...args: unknown[]) => {
    calls.push(args); return { data: { id: 'request' } };
  } } as unknown as AxiosInstance);
  const body = { kind: 'doctor_change' as const, expected_schedule_revision: 3, reason_internal: 'Bận công tác', is_urgent: true };
  await api.create('appointment', body, 'stable-key');
  await api.create('appointment', body, 'stable-key');
  assert.deepEqual(calls[0], ['/appointments/appointment/change-requests', body, { headers: { 'Idempotency-Key': 'stable-key' } }]);
  assert.deepEqual(calls[0], calls[1]);
});

test('Rút dùng phiên bản yêu cầu và các truy vấn chuyển AbortSignal', async () => {
  const calls: unknown[][] = [];
  const fake = { get: async (...args: unknown[]) => { calls.push(args); return { data: [] }; },
    post: async (...args: unknown[]) => { calls.push(args); return { data: {} }; } };
  const api = createAppointmentChangeApi(fake as unknown as AxiosInstance);
  const signal = new AbortController().signal;
  await api.list('appointment', signal);
  await api.detail('req/id', signal);
  await api.proposals('req/id', signal);
  await api.withdraw('req/id', 4);
  assert.deepEqual(calls, [
    ['/appointment-change-requests', { params: { appointment_id: 'appointment', limit: 100 }, signal }],
    ['/appointment-change-requests/req%2Fid', { signal }],
    ['/appointment-change-requests/req%2Fid/proposals', { signal }],
    ['/appointment-change-requests/req%2Fid/withdraw', { expected_request_version: 4 }],
  ]);
});

test('Lễ tân gửi phương án và quyết định dùng khóa ổn định, không gửi danh tính hay hạn tự khai', async () => {
  const calls: any[][] = [];
  const api = createAppointmentChangeApi({ post: async (...args: any[]) => { calls.push(args); return { data: {} }; } } as unknown as AxiosInstance);
  const p = { expected_request_version: 4, doctor_id: 'doctor', scheduled_at: '2035-11-02T10:00:00+07:00', patient_message: 'Đề xuất' };
  await api.propose('r', p, 'key'); await api.propose('r', p, 'key');
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0], ['/appointment-change-requests/r/proposals', p, { headers: { 'Idempotency-Key': 'key' } }]);
  const decision = { expected_proposal_version: 2, choice: 'approved' as const, contacted_patient: true as const, contact_phone: '0912345678', note_internal: 'Đã gọi' };
  await api.phoneDecision('p', decision, 'phone-key');
  assert.deepEqual(calls[2], ['/appointment-change-proposals/p/phone-decision', decision, { headers: { 'Idempotency-Key': 'phone-key' } }]);
  await api.providerCancel('a', { expected_schedule_revision: 3, reason: 'Cơ sở không thể tiếp nhận' }, 'cancel-key');
  assert.equal(calls[3][0], '/appointments/a/provider-cancel');
});

test('Bệnh nhân phản hồi dùng đúng API web, phiên bản và cùng khóa khi gửi lại', async () => {
  const calls: unknown[][] = [];
  const api = createAppointmentChangeApi({ post: async (...args: unknown[]) => { calls.push(args); return { data: {} }; } } as unknown as AxiosInstance);
  const payload = { expected_proposal_version: 2, choice: 'approved' as const };
  await api.decide('proposal/id', payload, 'same-key');
  await api.decide('proposal/id', payload, 'same-key');
  assert.deepEqual(calls[0], ['/appointment-change-proposals/proposal%2Fid/decision', payload, { headers: { 'Idempotency-Key': 'same-key' } }]);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(JSON.stringify(calls).includes('phone-decision'), false);
});
