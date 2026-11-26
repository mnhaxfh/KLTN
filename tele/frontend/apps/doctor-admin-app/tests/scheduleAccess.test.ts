import assert from 'node:assert/strict';
import test from 'node:test';
import { teleEntryTarget } from '../../../packages/api-client/src/routePolicy.ts';

test('admin chỉ mở trang lịch chung, không đi vào cuộc gọi hoặc trang quản trị cũ', () => {
  assert.equal(teleEntryTarget('staff', 'admin', '/receptionist/schedules'), '/receptionist/schedules');
  for (const target of ['/call/test', '/appointments', '/admin/doctors', '//outside.test', 'https://outside.test']) {
    assert.equal(teleEntryTarget('staff', 'admin', target), '/receptionist/schedules');
  }
});

test('điểm vào của bác sĩ và lễ tân được giữ nguyên', () => {
  assert.equal(teleEntryTarget('staff', 'doctor', '/receptionist/schedules'), '/appointments');
  assert.equal(teleEntryTarget('staff', 'receptionist', '/receptionist/schedules'), '/receptionist/schedules');
  assert.equal(teleEntryTarget('staff', 'receptionist', '/appointments'), '/appointments');
});
