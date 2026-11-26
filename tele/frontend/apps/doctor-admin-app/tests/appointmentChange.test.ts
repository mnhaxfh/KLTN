import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppointmentOut, ChangeRequest } from '@app/api-client';
import { buildChangePayload, canWithdrawChange, changeError } from '../src/lib/appointmentChange.ts';
const appointment = { schedule_revision: 5 } as AppointmentOut;

test('Gợi ý thời gian chỉ gửi nội bộ khi xin đổi giờ; không tự gán lịch', () => {
  const body = buildChangePayload(appointment, 'reschedule', '  Bận họp  ', ' Sau 15 giờ ', true);
  assert.deepEqual(body, { kind: 'reschedule', expected_schedule_revision: 5,
    reason_internal: 'Bận họp\nGợi ý thời gian cho lễ tân: Sau 15 giờ', is_urgent: true });
  assert.equal('scheduled_at' in body, false);
  assert.equal('patient_message' in body, false);
  assert.equal(buildChangePayload(appointment, 'cancel', 'Bận họp', 'Gợi ý cũ', false).reason_internal, 'Bận họp');
});
test('Chặn lý do rỗng, quá dài hoặc thiếu revision', () => {
  assert.throws(() => buildChangePayload(appointment, 'cancel', ' ', '', false));
  assert.throws(() => buildChangePayload(appointment, 'reschedule', 'x'.repeat(990), '15 giờ', false));
  for (const revision of [undefined, -1, 1.5, NaN]) {
    assert.throws(() => buildChangePayload({ schedule_revision: revision } as AppointmentOut, 'cancel', 'Bận', '', false));
  }
});
test('Chỉ rút yêu cầu của mình, đang hiệu lực, chưa giải quyết', () => {
  const request = { requested_by_id: 'doctor', status: 'in_progress', is_current: true } as ChangeRequest;
  assert.equal(canWithdrawChange(request, 'doctor'), true);
  assert.equal(canWithdrawChange(request, 'reception'), false);
  assert.equal(canWithdrawChange({ ...request, is_current: false }, 'doctor'), false);
  for (const status of ['resolved', 'rejected', 'withdrawn', 'superseded'] as const)
    assert.equal(canWithdrawChange({ ...request, status }, 'doctor'), false);
});
test('Phân biệt mất phản hồi với xung đột đã có kết quả', () => {
  assert.equal(changeError(new Error('network')).uncertain, true);
  assert.equal(changeError({ response: { status: 503 } }).uncertain, true);
  assert.deepEqual(changeError({ response: { status: 409, data: { detail: 'Lịch đã đổi' } } }),
    { status: 409, uncertain: false, message: 'Lịch đã đổi' });
  assert.equal(changeError({ response: { status: 422, data: { detail: [{ input: 'nội bộ' }] } } }).message.includes('nội bộ'), false);
});
