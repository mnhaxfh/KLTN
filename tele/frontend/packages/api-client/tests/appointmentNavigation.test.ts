import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appointmentNotificationTarget, validAppointmentId } from '../src/appointmentNavigation.ts';
const id = '6554af63-20f5-4ad3-a061-7495e3fc3e04';
test('Mọi bước điều chỉnh mở đúng lịch cho ba role, admin giữ lịch trực', () => {
  for(const action of ['change_requested','change_received','change_request_rejected','change_request_withdrawn','change_superseded',
    'change_proposed','change_withdrawn','change_rejected','change_expired','change_unavailable','doctor_changed','rescheduled','cancelled']) {
    const item = {type:'APPOINTMENT',data:{action,appointment_id:id}};
    for(const role of ['patient','doctor','receptionist']) assert.equal(appointmentNotificationTarget(item,role), `/appointments?appointment_id=${id}`);
    assert.equal(appointmentNotificationTarget(item,'admin'), '/receptionist/schedules');
  }
});
test('Mã lỗi hoặc thông báo khác không tạo liên kết quyền tùy ý', () => {
  for(const value of [null, '', 'other', id+'&role=admin', '//outside.test', id+'\n']) assert.equal(validAppointmentId(value),false);
  assert.equal(appointmentNotificationTarget({type:'APPOINTMENT',data:{action:'change_proposed',appointment_id:'//outside.test'}}), '/appointments');
  assert.equal(appointmentNotificationTarget({type:'CHAT',data:{appointment_id:id}}), null);
  assert.equal(appointmentNotificationTarget({type:'APPOINTMENT',data:{action:'new_appointment',appointment_id:id}}), '/appointments');
});
