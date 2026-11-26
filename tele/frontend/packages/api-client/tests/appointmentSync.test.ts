import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAppointmentNotification, refreshAppointmentViews } from '../src/appointmentSync.ts';
import { createNotificationConnection } from '../src/notificationConnection.ts';

function cache() {
  const calls: string[] = [];
  return {calls, invalidateQueries: async ({queryKey}: {queryKey: readonly unknown[]}) => { calls.push('invalidate:' + queryKey.join('/')); },
    resetQueries: async ({queryKey}: {queryKey: readonly unknown[]}) => { calls.push('reset:' + queryKey.join('/')); }};
}
test('Lịch mới cập nhật cả tổng quan, lịch trống và chi tiết', () => {
  const c = cache(); applyAppointmentNotification(c, {event:'notification',type:'APPOINTMENT'});
  for (const key of ['appointments','appointment','patient/dashboard','doctor/dashboard','booking-slots','video/room','patient-medical-records']) assert.ok(c.calls.includes('invalidate:' + key));
});
test('Đổi bác sĩ xóa hồ sơ đệm trước khi tải lại quyền', () => {
  const c = cache(); applyAppointmentNotification(c, {event:'notification',type:'APPOINTMENT',data:{action:'doctor_changed'}});
  assert.ok(c.calls.indexOf('reset:appointment') < c.calls.indexOf('invalidate:appointment'));
  assert.ok(c.calls.includes('reset:clinicalContext'));
});
test('Thông báo chat không tải lại lịch khám', () => {
  const c = cache(); applyAppointmentNotification(c, {event:'notification',type:'CHAT'});
  assert.deepEqual(c.calls,['invalidate:notifications']);
});
test('Khôi phục mạng làm mới cả hộp thông báo', () => {
  const c = cache(); refreshAppointmentViews(c); assert.ok(c.calls.includes('invalidate:notifications'));
});
function harness() {
  let token: string | null = 'session-a';
  let timerId = 0;
  const timers = new Map<number, () => void>();
  const delays: number[] = [];
  const events = new EventTarget();
  class Socket {
    static CLOSED = 3;
    static all: Socket[] = [];
    readyState = 0;
    onopen?: () => void;
    onmessage?: (event: {data: string}) => void;
    onclose?: (event: {code: number}) => void;
    readonly url: string;
    constructor(url: string) { this.url = url; Socket.all.push(this); }
    close() { this.readyState = 3; }
    disconnect(code = 1006) { this.readyState = 3; this.onclose?.({code}); }
    open() { this.readyState = 1; this.onopen?.(); }
    message(data: string) { this.onmessage?.({data}); }
  }
  Object.assign(globalThis, {
    localStorage: {getItem: () => token}, WebSocket: Socket,
    window: {location:{protocol:'http:',host:'localhost'},
      addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
      setTimeout: (fn: () => void, ms: number) => { delays.push(ms); timers.set(++timerId, fn); return timerId; },
      clearTimeout: (id: number) => timers.delete(id)},
  });
  return {Socket,timers,delays,events,setToken: (value: string | null) => {token=value;},tick: () => { const [id, fn] = [...timers][0]; timers.delete(id); fn(); }};
}
test('Mất mạng nối lại và thông báo kết nối thành công', () => {
  const h=harness(); let opened=0; const connection=createNotificationConnection(undefined,()=>{},()=>opened++);
  h.Socket.all[0].open(); h.Socket.all[0].disconnect(); assert.deepEqual(h.delays,[1000]); h.tick();
  h.Socket.all[1].open(); assert.equal(opened,2); connection.close(); assert.equal(h.timers.size,0);
});
test('Đăng xuất hủy lịch nối lại', () => {
  const h=harness(); createNotificationConnection(undefined,()=>{}); h.Socket.all[0].disconnect();
  h.events.dispatchEvent(new Event('tele-session-revoked')); assert.equal(h.timers.size,0);
  h.events.dispatchEvent(new Event('online')); assert.equal(h.Socket.all.length,1);
});
test('Phiên cũ không phát thông báo hoặc kết nối lại sau đổi tài khoản', () => {
  const h=harness(); let count=0; const c=createNotificationConnection(undefined,()=>count++);
  h.setToken('session-b'); h.Socket.all[0].message('{"event":"notification"}'); h.Socket.all[0].disconnect();
  assert.equal(count,0); assert.equal(h.timers.size,0); c.close();
});
test('4401 thu hồi phiên và không thử nối vô hạn', () => {
  const h=harness(); let revoked=0; createNotificationConnection(undefined,()=>{},undefined,()=>revoked++);
  h.Socket.all[0].disconnect(4401); assert.equal(revoked,1); assert.equal(h.timers.size,0);
});

test('1013 do dịch vụ tạm gián đoạn giữ phiên và tải bù sau khi nối lại', () => {
  const h=harness(); let revoked=0, refreshed=0;
  const c=createNotificationConnection(undefined,()=>{},()=>refreshed++,()=>revoked++);
  h.Socket.all[0].open(); h.Socket.all[0].disconnect(1013);
  assert.equal(revoked,0); assert.equal(h.timers.size,1);
  h.tick(); h.Socket.all[1].open(); assert.equal(refreshed,2); c.close();
});
test('Không có token không tạo kết nối', () => {
  const h=harness(); h.setToken(null); createNotificationConnection(undefined,()=>{}); assert.equal(h.Socket.all.length,0);
});
test('Bỏ thông điệp sai và dùng backoff khi máy chủ chưa trở lại', () => {
  const h=harness(); let count=0; const c=createNotificationConnection(undefined,()=>count++);
  h.Socket.all[0].message('bad'); h.Socket.all[0].message('null'); h.Socket.all[0].message('{"event":"notification"}');
  assert.equal(count,1); h.Socket.all[0].disconnect(); h.tick(); h.Socket.all[1].disconnect(); assert.deepEqual(h.delays,[1000,2000]); c.close();
});


test('Online không tạo socket trùng và hủy timer cũ', () => {
  const h=harness(); const c=createNotificationConnection(undefined,()=>{});
  h.events.dispatchEvent(new Event('online')); assert.equal(h.Socket.all.length,1);
  h.Socket.all[0].disconnect(); h.events.dispatchEvent(new Event('online'));
  assert.equal(h.Socket.all.length,2); assert.equal(h.timers.size,0); c.close();
});

test('Socket chờ phục hồi credential, bỏ qua token lạ trong storage và nối lại sau khi xác minh', async () => {
  const h = harness();
  let verified: string | null = 'verified-a', messages = 0, renewals = 0;
  const connection = createNotificationConnection(undefined, () => messages++, undefined, () => {
    renewals++;
    return 'transient';
  }, () => true, () => verified);
  assert.match(h.Socket.all[0].url, /token=verified-a$/);
  verified = null;
  h.setToken('unverified-b');
  h.Socket.all[0].message('{"event":"notification"}');
  h.Socket.all[0].disconnect(4401);
  await Promise.resolve();
  assert.equal(messages, 0);
  assert.equal(renewals, 1);
  assert.equal(h.Socket.all.length, 1);
  verified = 'verified-a2';
  h.events.dispatchEvent(new Event('tele-session-available'));
  assert.match(h.Socket.all[1].url, /token=verified-a2$/);
  connection.close();
});

test('Phục hồi socket đến muộn không nối dưới tài khoản mới', async () => {
  const h = harness();
  let verified = 'verified-a', sameOwner = true;
  let resolve!: (value: 'renewed') => void;
  const pending = new Promise<'renewed'>(done => { resolve = done; });
  const connection = createNotificationConnection(undefined, () => {}, undefined, () => pending,
    () => sameOwner, () => verified);
  h.Socket.all[0].disconnect(4401);
  verified = 'verified-b';
  sameOwner = false;
  resolve('renewed');
  await pending;
  h.events.dispatchEvent(new Event('tele-session-available'));
  assert.equal(h.Socket.all.length, 1);
  assert.equal(h.timers.size, 0);
  connection.close();
});
