import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, joinCall, baseUrl, appointmentId, transcriptStartTs } from './fixtures/callScreenFixture.mjs';

const gap = { event_id: 'gap-test', speaker: 'patient', start_ts: transcriptStartTs, end_ts: transcriptStartTs + 1,
  gap_count: 2, dropped_duration_ms: 2000, dropped_frames: 100, recovered: true };

test('lỗi metadata báo chưa xác minh, thử lại nhận cảnh báo thật', { timeout: 60000 }, async () => {
  const f = await fixture({ transcriptGaps: [gap], transcriptError: true });
  try {
    await joinCall(f.page);
    await f.page.getByText('Không tải được transcript hoặc chưa xác minh được khoảng gián đoạn.', { exact: true }).waitFor();
    f.recoverTranscript();
    await f.page.getByRole('button', { name: 'Thử lại transcript', exact: true }).click();
    await f.page.getByLabel('Khoảng transcript có thể thiếu', { exact: true }).getByText(/có thể thiếu/).waitFor();
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
  test(`cảnh báo khoảng thiếu còn sau phục hồi/reload và giữ video/nháp tại ${width}px`, { timeout: 60000 }, async () => {
    const f = await fixture({ transcriptGaps: [gap] });
    try {
      await joinCall(f.page);
      await f.page.setViewportSize({ width, height });
      if (width < 768) await f.page.getByRole('button', { name: 'Thu nhỏ video', exact: true }).click();
      const warning = f.page.getByLabel('Khoảng transcript có thể thiếu', { exact: true });
      await warning.getByText(/2 đợt quá tải/).waitFor();
      assert.match(await warning.innerText(), /Đã tiếp tục nhận âm thanh/);
      const videos = await f.page.locator('video').elementHandles();
      if (width < 768) await f.page.getByRole('button', { name: 'Mở kết luận', exact: true }).click();
      await f.editor.fill('Nháp kiểm thử cảnh báo transcript');
      if (width < 768) await f.page.getByRole('button', { name: 'Đóng kết luận', exact: true }).click();
      await f.page.evaluate(() => window.__streamsBeforeGap = [...document.querySelectorAll('video')].map(video => video.srcObject));
      await f.page.getByRole('button', { name: /Ghi chép cuộc gọi/ }).click();
      await warning.waitFor();
      assert.equal(await f.page.evaluate(nodes => [...document.querySelectorAll('video')].every((video, i) => video === nodes[i] && video.srcObject === window.__streamsBeforeGap[i]), videos), true);
      assert.equal(await f.editor.inputValue(), 'Nháp kiểm thử cảnh báo transcript');
      assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (width === 1280) {
        await f.page.reload(); await joinCall(f.page);
        await warning.getByText(/có thể thiếu/).waitFor();
      }
      assert.deepEqual(f.errors, []);
    } finally { await f.browser.close(); }
  });
}

test('xem lại/sao chép giữ cảnh báo nhưng không thêm đoạn lời thoại giả', { timeout: 60000 }, async () => {
  const appointment = { id: appointmentId, patient_id: 'patient-test', doctor_id: 'doctor-test', patient_name: 'Kiểm thử',
    doctor_name: 'Bác sĩ kiểm thử', status: 'completed', scheduled_at: '2026-10-27T08:00:00Z', duration_minutes: 30 };
  const f = await fixture({ transcriptGaps: [gap], appointments: [appointment] });
  try {
    await f.page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__copy = text; } } }));
    await f.page.goto(`${baseUrl}/appointments?tab=completed`);
    await f.page.getByRole('button', { name: 'Transcript', exact: true }).click();
    const dialog = f.page.getByRole('dialog', { name: 'Transcript cuộc hẹn', exact: true });
    await dialog.getByLabel('Khoảng transcript có thể thiếu').waitFor();
    assert.equal(await dialog.locator('time').count(), 1);
    await dialog.getByRole('button', { name: 'Sao chép toàn bộ', exact: true }).click();
    await f.page.waitForFunction(() => typeof window.__copy === 'string');
    assert.match(await f.page.evaluate(() => window.__copy), /có thể thiếu/);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
