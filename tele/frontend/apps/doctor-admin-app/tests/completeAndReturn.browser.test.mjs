import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, joinCall } from './fixtures/callScreenFixture.mjs';

test('Lưu xong kết thúc phòng, về lịch hoàn thành; lỗi kết thúc chỉ thử lại bước end', { timeout: 90000 }, async () => {
  const f = await fixture();
  try {
    await joinCall(f.page);
    let ended = false, fails = true, endWrites = 0;
    await f.page.route('**/api/v1/video/room/*', route => route.fulfill({ json: { room_name: 'test-room', call_state: ended ? 'ended' : 'ongoing', can_join: !ended, schedule_revision: 1 } }));
    await f.page.route('**/api/v1/video/end', route => { endWrites++; if (!fails) ended = true; return route.fulfill({ status: fails ? 503 : 200, json: fails ? { detail: 'Lỗi LiveKit thử nghiệm' } : {} }); });
    await f.editor.fill('Kết luận cần giữ lại sau lỗi kết thúc.');
    const save = f.page.getByRole('button', { name: 'Hoàn tất ca', exact: true });
    await save.click(); await f.page.getByRole('button', { name: 'Lưu & hoàn tất ca', exact: true }).click();
    await f.page.getByRole('alert').filter({ hasText: 'Đã lưu kết luận, chưa kết thúc được cuộc gọi' }).waitFor();
    assert.equal(f.writes.filter(w => w.path === '/doctor/diagnose').length, 1);
    assert.ok(f.page.url().includes('/call/')); assert.equal(await f.editor.inputValue(), 'Kết luận cần giữ lại sau lỗi kết thúc.');
    fails = false;
    await save.click(); await f.page.getByRole('button', { name: 'Lưu & hoàn tất ca', exact: true }).click();
    await f.page.waitForURL('**/appointments?tab=completed&page=1');
    assert.equal(f.writes.filter(w => w.path === '/doctor/diagnose').length, 1);
    assert.equal(endWrites, 2);
  } finally { await f.browser.close(); }
});
test('Lưu lỗi giữ nội dung và không kết thúc phòng', { timeout: 90000 }, async () => {
  const f = await fixture({ failSave: true });
  try {
    await f.editor.fill('Nội dung chưa lưu cần được giữ.');
    await f.page.getByRole('button', { name: 'Hoàn tất ca', exact: true }).click();
    await f.page.getByRole('button', { name: 'Lưu & hoàn tất ca', exact: true }).click();
    await f.page.getByRole('alert').filter({ hasText: 'Chưa xác nhận được kết quả lưu' }).waitFor();
    assert.equal(await f.editor.inputValue(), 'Nội dung chưa lưu cần được giữ.');
    assert.equal(f.writes.filter(w => w.path === '/video/end').length, 0);
    assert.ok(f.page.url().includes('/call/'));
  } finally { await f.browser.close(); }
});

test('Mất phản hồi sau lưu được đối soát, không POST lần hai', { timeout: 90000 }, async () => {
  const f = await fixture();
  try {
    let committed = false, posts = 0;
    const text = 'Kết luận đã commit nhưng phản hồi bị mất.';
    await f.page.route('**/api/v1/doctor/diagnose', route => { committed = true; posts++; return route.fulfill({ status: 500, json: { detail: 'Mất phản hồi sau commit' } }); });
    await f.page.route('**/api/v1/medical-records/by-patient/*', route => route.fulfill({ json: [{ id: 'reconciled', appointment_id: 'appointment-test', doctor_id: 'doctor-test', doctor_diagnosis: committed ? text : null }] }));
    await f.page.route('**/api/v1/appointments/appointment-test', route => route.fulfill({ json: { id: 'appointment-test', patient_id: 'patient-test', doctor_id: 'doctor-test', status: committed ? 'completed' : 'confirmed', schedule_revision: 1 } }));
    await f.editor.fill(text);
    await f.page.getByRole('button', { name: 'Hoàn tất ca', exact: true }).click();
    await f.page.getByRole('button', { name: 'Lưu & hoàn tất ca', exact: true }).click();
    await f.page.waitForURL('**/appointments?tab=completed&page=1');
    assert.equal(posts, 1);
  } finally { await f.browser.close(); }
});
