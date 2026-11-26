import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
test('Lễ tân đổi bác sĩ giữ giờ, đổi giờ giữ bác sĩ và loại lựa chọn hết chỗ', { timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('pageerror', error => console.error('Lỗi trang:', error.message));
    page.on('requestfailed', req => console.error('Lỗi tải:', req.url(), req.failure()?.errorText));
    await page.addInitScript(() => { localStorage.setItem('access_token', 'fixture'); localStorage.setItem('user', JSON.stringify({ id: 'reception-test', role: 'receptionist', email: 'reception@example.test', full_name: 'Lễ tân kiểm thử', approval_status: 'approved' })); });
    const id = '11111111-1111-4111-8111-111111111111';
    const at = '2030-11-15T08:00:00Z';
    const appt = { id, patient_id: 'patient-test', patient_name: 'Bệnh nhân giả lập', doctor_id: 'a', doctor_name: 'Bác sĩ An', scheduled_at: at, status: 'confirmed', duration_minutes: 30, schedule_revision: 1 };
    const request = { id: 'request-test', appointment_id: id, kind: 'doctor_change', status: 'in_progress', original_scheduled_at: at, original_duration_minutes: 30, version: 1, is_current: true, created_at: at, server_time: '2030-11-14T08:00:00Z', received_by_id: 'reception-test' };
    let options = [{ doctor_id: 'b', doctor_name: 'Bác sĩ Bình', scheduled_at: at }, { doctor_id: 'a', doctor_name: 'Bác sĩ An', scheduled_at: '2030-11-15T09:00:00Z' }, { doctor_id: 'b', doctor_name: 'Bác sĩ Bình', scheduled_at: '2030-11-15T09:00:00Z' }].map(o => ({ ...o, expires_at: '2030-11-15T07:00:00Z' }));
    const writes = [];
    await page.route('**/api/v1/**', route => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
      const send = data => route.fulfill({ json: data });
      if (route.request().method() === 'POST') { writes.push(route.request().postDataJSON()); return send({}); }
      if (path === '/appointments') return send([appt]);
      if (path === `/appointments/${id}`) return send(appt);
      if (path.endsWith('/change-options')) return send({ appointment_id: id, schedule_revision: 1, server_time: request.server_time, options });
      if (path === '/appointment-change-requests') return send({ items: [request], total: 1 });
      if (path.endsWith('/proposals')) return send([]);
      if (path.endsWith('/request-test')) return send({ request, history: [] });
      return send({ items: [], unread_count: 0 });
    });
    await page.goto((process.env.CALL_SCREEN_URL || 'http://127.0.0.1:3085') + '/appointments?appointment_id=' + id);
    const dialog = page.getByRole('dialog', { name: 'Xử lý điều chỉnh lịch hẹn', exact: true });
    async function choose(id, label) {
      await dialog.locator('#' + id).locator('xpath=ancestor::div[contains(@class,"p-dropdown")]').first().click();
      await page.getByRole('option', { name: label, exact: true }).click();
    }
    await dialog.locator('#reception-proposal-mode').waitFor().catch(async error => { console.error(await page.locator('body').innerText()); throw error; });
    await choose('reception-proposal-doctor', 'Bác sĩ Bình');
    assert.equal(await dialog.locator('#reception-proposal-time').count(), 0);
    await dialog.getByLabel('Tóm tắt phương án').getByText('Đề xuất: Bác sĩ Bình', { exact: false }).waitFor();
    await dialog.locator('#reception-patient-message').fill('Đề xuất thay bác sĩ theo yêu cầu.');
    await dialog.getByRole('button', { name: 'Gửi phương án cho bệnh nhân', exact: true }).click();
    await page.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#reception-patient-message')?.value === '');
    assert.equal(Date.parse(writes[0].scheduled_at), Date.parse(at)); assert.equal(writes[0].doctor_id, 'b');
    await choose('reception-proposal-mode', 'Đổi giờ, chọn bác sĩ cụ thể');
    assert.equal(await dialog.locator('#reception-proposal-doctor').inputValue(), 'Bác sĩ An');
    await choose('reception-proposal-time', '16:00:00 15/11/2030');
    await dialog.locator('#reception-patient-message').fill('Đề xuất giờ mới.');
    assert.equal(await dialog.getByRole('button', { name: 'Gửi phương án cho bệnh nhân', exact: true }).isEnabled(), true);
    options = options.filter(o => o.doctor_id !== 'a');
    await dialog.getByRole('button', { name: 'Làm mới tiến độ', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#reception-proposal-doctor')?.value === '');
    assert.equal(await dialog.getByRole('button', { name: 'Gửi phương án cho bệnh nhân', exact: true }).isDisabled(), true);
    await choose('reception-proposal-doctor', 'Bác sĩ Bình');
    await dialog.locator('#reception-proposal-time').locator('xpath=ancestor::div[contains(@class,"p-dropdown")]').first().click();
    const visible = await page.locator('.p-dropdown-panel:visible [role=option]').allTextContents();
    assert.ok(visible.includes('16:00:00 15/11/2030')); assert.ok(!visible.includes('15:00:00 15/11/2030'));
  } finally { await browser.close(); }
});

