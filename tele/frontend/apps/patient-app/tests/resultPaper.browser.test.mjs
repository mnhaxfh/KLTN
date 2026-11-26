import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const url = process.env.PATIENT_URL || 'http://127.0.0.1:3082';
const authModule = '/@fs/' + fileURLToPath(new URL('../../../packages/api-client/src/authStore.ts', import.meta.url)).replaceAll('\\', '/');
async function fixture(options = {}) {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || undefined });
  const page = await browser.newPage(options.appointments ? { viewport: { width: 375, height: 812 }, timezoneId: 'America/Los_Angeles' } : {});
  if (options.useClock) await page.clock.install();
  await page.route(/fonts\.googleapis\.com|fonts\.gstatic\.com/, route => route.abort());
  await page.addInitScript(() => { localStorage.setItem('access_token', 'fixture'); localStorage.setItem('user', JSON.stringify({ id: 'patient-test', role: 'patient', full_name: 'Bệnh nhân kiểm thử' })); });
  const appointment = { id: '11111111-1111-4111-8111-111111111111', status: 'completed', patient_id: 'patient-test', doctor_id: 'doctor-test', doctor_name: 'Bác sĩ kiểm thử', scheduled_at: '2026-10-29T08:00:00Z', reason: 'Lý do khám thử', duration_minutes: 30 };
  const record = { id: 'record-test', doctor_id: appointment.doctor_id, appointment_id: appointment.id, created_at: appointment.scheduled_at, doctor_diagnosis: 'Chẩn đoán có dấu tiếng Việt.', prescription: 'Lời dặn đã lưu.', pdf_status: 'missing',
    report_source: { version: 'fixture:v2', ready: true, snapshot: {
      recordId: 'record-test', appointmentId: appointment.id, scheduledAt: appointment.scheduled_at, reportDate: appointment.scheduled_at,
      patientInfo: { patientId: 'patient-test', fullName: 'Nguyễn Thị Bệnh Nhân', dateOfBirth: '1990-01-01', gender: 'female' },
      doctorName: appointment.doctor_name, doctorConclusion: 'Chẩn đoán có dấu tiếng Việt.', prescription: 'Lời dặn đã lưu.',
      aiRecord: { annotatedUrl: '/media/medical-records/record-test/report-ai-image?version=selected', clinicalCaption: 'ĐÚNG ẢNH ĐÃ CHỌN',
        meta: { images: [{ caption: 'ĐÚNG ẢNH ĐÃ CHỌN', detections: [{ tooth_fdi: '21', mgi_level: 1 }] }] } },
    } } };
  if (options.unresolved) {
    record.report_source.ready = false;
    record.report_source.error = options.unresolved;
    record.pdf_status = 'ready';
    record.pdf_url = '/stored/old.pdf';
    record.pdf_source_version = 'old';
  }
  if (options.conclusion) record.report_source.snapshot.doctorConclusion = options.conclusion;
  if (options.pdf) Object.assign(record, { pdf_status: options.pdf.legacy ? 'legacy_ready' : 'ready',
    pdf_url: '/stored/current.pdf', pdf_source_version: options.pdf.legacy ? 'fixture:v1' : record.report_source.version });
  const nextAppointment = { ...appointment, id: '22222222-2222-4222-8222-222222222222', scheduled_at: '2026-10-30T08:00:00Z' };
  const nextRecord = options.secondVisit ? { ...record, id: 'next-record', appointment_id: nextAppointment.id,
    doctor_diagnosis: 'Kết luận lần khám kế tiếp.', prescription: null,
    pdf_status: 'ready', pdf_url: '/stored/next.pdf', pdf_source_version: 'fixture:next',
    report_source: { version: 'fixture:next', ready: true, snapshot: { ...record.report_source.snapshot,
      recordId: 'next-record', appointmentId: nextAppointment.id, scheduledAt: nextAppointment.scheduled_at,
      doctorConclusion: 'Kết luận lần khám kế tiếp.', prescription: null, aiRecord: null,
    } },
  } : null;
  let pdfFailed = false;
  let pdfAvailable = !!options.pdf?.available;
  let detailDenied = false;
  await page.route('**/api/v1/**', async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const requestUrl = new URL(route.request().url());
    const path = requestUrl.pathname.replace(/^.*\/api\/v1/, '');
    if (options.appointments) {
      if (path === '/appointments') {
        const status = requestUrl.searchParams.get('status');
        return route.fulfill({ headers, json: options.appointments.filter(item => !status || item.status === status) });
      }
      const match = options.appointments.find(item => path === '/appointments/' + item.id);
      if (match) return route.fulfill({ headers, json: match });
    }
    if (path === '/media/medical-records/record-test/pdf' && options.pdf) {
      if (pdfAvailable) {
        await options.pdf.download;
        return route.fulfill({ headers, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF' });
      }
      pdfFailed = true;
      return route.fulfill({ headers, status: 503, json: { detail: 'Fixture PDF storage unavailable' } });
    }
    if (path === '/media/medical-records/next-record/pdf' && nextRecord) {
      return route.fulfill({ headers, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF' });
    }
    if (path === '/medical-records/record-test' && pdfFailed && options.pdf) {
      const refreshed = await options.pdf.recheck?.(record);
      if (options.pdf.status) return route.fulfill({ headers, status: options.pdf.status, json: { detail: 'Fixture record unavailable' } });
      if (refreshed) return route.fulfill({ headers, json: refreshed });
    }
    if (path === '/medical-records/record-test' && detailDenied) {
      return route.fulfill({ headers, status: 403, json: { detail: 'Fixture permission revoked' } });
    }
    if (path.startsWith('/media/') && options.imageError) {
      return route.fulfill({ headers, status: 404, json: { detail: 'Fixture image missing' } });
    }
    if (path.startsWith('/media/')) return route.fulfill({ headers, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="lightblue"/></svg>' });
    const aiOnly = { ...record, id: 'ai-only', doctor_id: null, doctor_diagnosis: null, report_source: null };
    const data = path === '/appointments' ? (nextRecord ? [appointment, nextAppointment] : [appointment])
      : path === '/medical-records' ? (nextRecord ? [aiOnly, record, nextRecord] : [aiOnly, record])
      : path === '/medical-records/ai-only' ? aiOnly
      : path === '/medical-records/next-record' ? nextRecord
      : path.startsWith('/medical-records/') ? record
      : path === '/patients/me' ? { full_name: 'Nguyễn Thị Bệnh Nhân', phone_number: '0900000000', gender: 'female' }
      : { items: [], unread_count: 0 };
    return route.fulfill({ headers, json: data });
  });
  if (options.pdf?.status === 401) {
    await page.route(target => target.searchParams.get('login') === '1', route =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<h1>Đăng nhập lại</h1>' }));
  }
  await page.goto(url + '/appointments');
  async function open(index = 0) {
    await page.getByRole('button', { name: 'Xem kết quả', exact: true }).nth(index).click();
    if (!options.pdf) await page.locator('#a4-sheet-print-area h1').waitFor();
  }
  if (!options.appointments) await open();
  return { browser, page, open, record, denyDetail: () => { detailDenied = true; }, recoverPdf: () => { pdfAvailable = true; } };
}

test('Lịch khám của tôi lọc bốn tab, giữ liên kết cũ và hiện đủ giờ cùng ghi chú', async () => {
  const reason = 'Ghi chú dài ' + 'd'.repeat(150);
  const pendingId = '22222222-2222-4222-8222-222222222222';
  const make = (id, status, overrides = {}) => ({
    id, status, patient_id: 'patient-test', doctor_name: 'Bác sĩ kiểm thử',
    scheduled_at: '2099-11-19T01:00:00Z', duration_minutes: 30, reason: id, ...overrides,
  });
  const appointments = [
    make('confirmed', 'confirmed', { scheduled_end_at: '2099-11-19T01:45:00Z', join_too_early: true, join_opens_at: '2099-11-19T00:50:00Z' }),
    make(pendingId, 'pending', { reason: 'Lịch chờ', active_change_request: { id: 'request-fixture', status: 'open' } }),
    make('rescheduled', 'rescheduled', { scheduled_at: '2099-11-19T16:50:00Z' }),
    make('cancelled', 'cancelled', { cancel_reason: reason }),
    make('no-show', 'no_show', { no_show_history: [{ at: '2099-11-20T01:00:00Z', scheduled_at: '2099-11-19T01:00:00Z', reason: 'Ghi chú vắng mặt', actor_role: 'doctor' }] }),
    make('past-confirmed', 'confirmed', { scheduled_at: '2001-01-01T01:00:00Z' }),
    ...Array.from({ length: 6 }, (_, i) => make('completed-' + i, 'completed')),
  ];
  const { browser, page } = await fixture({ appointments });
  try {
    const tabs = page.locator('.p-tabmenu-nav .p-menuitem-text');
    const articles = page.locator('[role="article"]');
    await articles.first().waitFor();
    assert.deepEqual(await tabs.allTextContents(), ['Tất cả', 'Sắp tới', 'Hoàn thành', 'Đã hủy']);
    assert.equal(await articles.count(), 10);
    await page.getByText('Sắp tới', { exact: true }).click();
    await page.getByText('3 lịch khám', { exact: true }).waitFor();
    assert.equal(await articles.count(), 3);
    assert.deepEqual(await articles.evaluateAll(items => items.map(item => item.getAttribute('aria-label'))), [
      'Lịch khám 08:00 – 08:45 · 19/11/2099',
      'Lịch khám 08:00 – 08:30 · 19/11/2099',
      'Lịch khám 23:50 · 19/11/2099 – 00:20 · 20/11/2099',
    ]);
    assert.match(await articles.first().innerText(), /08:00 – 08:45 · 19\/11\/2099/);
    await articles.nth(1).getByRole('button', { name: 'Xem điều chỉnh lịch', exact: true }).click();
    await page.getByRole('dialog', { name: 'Điều chỉnh lịch khám' }).waitFor();
    await page.goto(url + '/appointments?status=changes&appointment_id=' + pendingId);
    await page.getByRole('dialog', { name: 'Điều chỉnh lịch khám' }).waitFor();
    await page.goto(url + '/appointments?status=pending');
    await page.getByText('12 lịch khám', { exact: true }).waitFor();
    await page.getByText('Hoàn thành', { exact: true }).first().click();
    await page.getByText('6 lịch khám', { exact: true }).waitFor();
    await page.goto(url + '/appointments?status=no_show');
    await page.getByText('2 lịch khám', { exact: true }).waitFor();
    await articles.first().getByText('Đã hủy', { exact: true }).waitFor();
    await articles.first().getByText(/Lý do hủy:/).waitFor();
    assert.ok((await articles.first().innerText()).includes(reason));
    await articles.nth(1).getByText('Vắng mặt', { exact: true }).waitFor();
    await articles.nth(1).getByText('Ghi chú vắng mặt', { exact: true }).waitFor();
    assert.equal(await articles.locator('.font-mono').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally { await browser.close(); }
});
test('Phiếu v1 đã xác minh mở được và có nhãn mẫu cũ', async () => {
  const { browser, page } = await fixture({ pdf: { legacy: true, available: true } });
  try {
    const dialog = page.getByRole('dialog', { name: 'Phiếu tư vấn A4', exact: true });
    await dialog.locator('iframe').waitFor();
    assert.equal(await dialog.getByText(/Phiếu đã lưu — mẫu cũ/).isVisible(), true);
    const savedText = dialog.getByRole('region', { name: 'Kết quả khám đã lưu', exact: true });
    assert.equal(await savedText.getByText('Lời dặn đã lưu.', { exact: true }).isVisible(), true);
    assert.equal(await dialog.getByRole('button', { name: 'Tạo và lưu PDF', exact: true }).count(), 0);
  } finally { await browser.close(); }
});

test('Phiếu bệnh nhân dùng Inter đóng gói trên màn hình/in, không cần Google Fonts', async () => {
  const { browser, page } = await fixture();
  try {
    await page.getByRole('button', { name: 'In tờ A4', exact: true }).and(page.locator(':enabled')).waitFor();
    const cdp = await page.context().newCDPSession(page); await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const media of ['screen', 'print']) {
        await page.emulateMedia({ media });
        await page.locator('#a4-sheet-print-area').evaluate(element => {
          // Lay out this media mode before waiting for the fonts it requests.
          element.getBoundingClientRect();
          return document.fonts.ready;
        });
        const { root } = await cdp.send('DOM.getDocument');
        for (const selector of ['#a4-sheet-print-area h1', '#a4-sheet-print-area h2', '#a4-sheet-print-area p']) {
          const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
          const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
          assert.ok(fonts.length && fonts.every(f => f.isCustomFont && /Inter/.test(f.familyName)), JSON.stringify({ width, media, fonts }));
        }
      }
    }
  } finally { await browser.close(); }
});

for (const unresolved of ['Thiếu ảnh AI đã chọn.', 'Có nhiều nguồn ảnh AI trùng tham chiếu.']) {
  test(`Patient reads saved text and can refresh when AI is unresolved: ${unresolved}`, async () => {
    const f = await fixture({ unresolved });
    const { page, record } = f;
    try {
      const dialog = page.getByRole('dialog', { name: 'Phiếu tư vấn A4', exact: true });
      await dialog.getByText(unresolved, { exact: true }).waitFor();
      await dialog.getByText(record.report_source.snapshot.doctorConclusion, { exact: true }).waitFor();
      await dialog.getByText(record.report_source.snapshot.prescription, { exact: true }).waitFor();
      assert.equal(await dialog.locator('img, iframe').count(), 0);
      assert.equal(await dialog.getByRole('button', { name: 'In tờ A4' }).isDisabled(), true);
      await page.emulateMedia({ media: 'print' });
      assert.equal(await page.locator('#a4-sheet-print-area').isVisible(), false);
      await page.emulateMedia({ media: 'screen' });
      Object.assign(record.report_source, { ready: true, version: 'fixture:restored' });
      record.pdf_status = 'missing';
      await dialog.getByRole('button', { name: 'Thử lại phiếu tư vấn' }).click();
      await dialog.locator('img').evaluate(image => image.decode());
      assert.equal(await dialog.getByText(unresolved, { exact: true }).count(), 0);
      // Authorization errors still hide cached clinical text.
      Object.assign(record.report_source, { ready: false, version: 'fixture:denied' });
      await page.keyboard.press('Escape');
      await f.open();
      await dialog.getByRole('button', { name: 'Thử lại phiếu tư vấn' }).waitFor();
      f.denyDetail();
      await dialog.getByRole('button', { name: 'Thử lại phiếu tư vấn' }).click();
      await dialog.getByText('Không tải được kết quả khám. Vui lòng thử lại.', { exact: true }).waitFor();
      assert.equal(await dialog.getByText(record.report_source.snapshot.doctorConclusion, { exact: true }).count(), 0);
    } finally { await f.browser.close(); }
  });
}

test('PDF có văn bản trong cây trợ năng trước iframe, đổi lịch chỉ hiện kết quả của hồ sơ mới', async () => {
  const download = Promise.withResolvers();
  const conclusion = `Kết luận tiếng Việt đã lưu.\n${'Dài'.repeat(240)}\nDòng kết luận cuối.`;
  const f = await fixture({ pdf: { available: true, download: download.promise }, conclusion, secondVisit: true });
  try {
    const dialog = f.page.getByRole('dialog', { name: 'Phiếu tư vấn A4', exact: true });
    const text = dialog.getByRole('region', { name: 'Kết quả khám đã lưu', exact: true });
    await text.waitFor();
    await dialog.getByRole('status').filter({ hasText: 'Đang tải PDF' }).waitFor();
    assert.equal(await dialog.locator('iframe').count(), 0);
    const tree = await text.ariaSnapshot();
    assert.match(tree, /heading "Kết luận của bác sĩ"/);
    assert.match(tree, /paragraph: Kết luận tiếng Việt đã lưu\..*Dòng kết luận cuối\./);
    assert.match(tree, /heading "Đơn thuốc \/ Lời dặn"/);
    assert.match(tree, /paragraph: Lời dặn đã lưu\./);
    const conclusionText = text.getByRole('paragraph').first();
    assert.equal(await conclusionText.textContent(), conclusion);
    for (const width of [375, 768, 1280]) {
      await f.page.setViewportSize({ width, height: 900 });
      assert.ok(await conclusionText.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
    }
    download.resolve();
    await dialog.locator('iframe').waitFor();
    assert.ok(await text.evaluate(element => element.nextElementSibling?.tagName === 'IFRAME'));
    await f.page.emulateMedia({ media: 'print' });
    assert.equal(await text.isVisible(), false);
    await f.page.emulateMedia({ media: 'screen' });
    await f.page.getByRole('button', { name: 'Đóng', exact: true }).click();
    await f.open(1);
    await dialog.locator('iframe').waitFor();
    await text.getByText('Kết luận lần khám kế tiếp.', { exact: true }).waitFor();
    assert.equal(await text.getByRole('paragraph').count(), 1);
    assert.equal(await text.getByRole('heading', { name: 'Đơn thuốc / Lời dặn', exact: true }).count(), 0);
  } finally { download.resolve(); await f.browser.close(); }
});

test('Lỗi tải PDF chờ quyền xem mới rồi hiện kết luận và lời dặn đã lưu, tải lại mở PDF', async () => {
  const gate = Promise.withResolvers();
  const f = await fixture({ pdf: { recheck: async record => {
    await gate.promise;
    record.report_source.snapshot.doctorConclusion = 'Kết luận mới từ lần tải lại.';
    record.report_source.snapshot.prescription = 'Lời dặn mới từ lần tải lại.';
  } } });
  try {
    const dialog = f.page.getByRole('dialog', { name: 'Phiếu tư vấn A4', exact: true });
    await dialog.getByText('Đang kiểm tra quyền xem bệnh án…', { exact: true }).waitFor();
    assert.equal(await dialog.getByText('Chẩn đoán có dấu tiếng Việt.', { exact: true }).count(), 0);
    assert.equal(await dialog.getByText('Lời dặn đã lưu.', { exact: true }).count(), 0);
    gate.resolve();
    await dialog.getByText('Không tải được PDF. Vui lòng thử lại.', { exact: true }).waitFor();
    await dialog.getByText('Kết luận mới từ lần tải lại.', { exact: true }).waitFor();
    await dialog.getByText('Lời dặn mới từ lần tải lại.', { exact: true }).waitFor();
    assert.equal(await dialog.locator('img, iframe').count(), 0);
    f.recoverPdf();
    await dialog.getByRole('button', { name: 'Tải lại PDF', exact: true }).click();
    await dialog.locator('iframe').waitFor();
    assert.equal(await dialog.getByText('Kết luận mới từ lần tải lại.', { exact: true }).count(), 1);
    assert.equal(await dialog.getByText('Lời dặn mới từ lần tải lại.', { exact: true }).count(), 1);
  } finally { gate.resolve(); await f.browser.close(); }
});

const verifyRecordRequest = request =>
  new URL(request.url()).pathname.endsWith('/medical-records/record-test');

test('PDF lỗi và xác minh treo: hết hạn, hủy request và chỉ hiện kết quả từ lần thử lại', { timeout: 45_000 }, async () => {
  const late = Promise.withResolvers();
  const checking = Promise.withResolvers();
  let reads = 0;
  const f = await fixture({ useClock: true, pdf: { recheck: async record => {
    const reply = structuredClone(record);
    if (++reads === 1) {
      reply.report_source.snapshot.prescription = 'Lời dặn từ phản hồi đã hết hạn.';
      checking.resolve();
      await late.promise;
    } else {
      reply.report_source.snapshot.prescription = 'Lời dặn từ lần xác minh mới.';
    }
    return reply;
  } } });
  try {
    const dialog = f.page.getByRole('dialog', { name: 'Phiếu tư vấn A4', exact: true });
    const pending = dialog.getByText('Đang kiểm tra quyền xem bệnh án…', { exact: true });
    await pending.waitFor();
    await checking.promise;
    const aborted = f.page.waitForEvent('requestfailed', { predicate: verifyRecordRequest });
    await f.page.clock.fastForward(15_100);
    await aborted;
    await dialog.getByText(/Quá thời gian xác minh quyền xem bệnh án/).waitFor();
    assert.equal(await pending.count(), 0);
    assert.equal(await dialog.getByText(f.record.prescription, { exact: true }).count(), 0);
    assert.equal(await dialog.getByRole('button', { name: 'Đóng', exact: true }).isEnabled(), true);
    await dialog.getByRole('button', { name: 'Thử lại xác minh', exact: true }).click();
    await dialog.getByText('Lời dặn từ lần xác minh mới.', { exact: true }).waitFor();
    late.resolve();
    assert.equal(reads, 2);
    assert.equal(await dialog.getByText('Lời dặn từ phản hồi đã hết hạn.', { exact: true }).count(), 0);
  } finally { late.resolve(); await f.browser.close(); }
});

for (const closeBy of ['đổi lịch', 'đăng xuất']) {
  test(`Hủy xác minh đang chờ khi ${closeBy}`, { timeout: 45_000 }, async () => {
    const late = Promise.withResolvers();
    const checking = Promise.withResolvers();
    const f = await fixture({ secondVisit: true, pdf: { recheck: async () => {
      checking.resolve();
      await late.promise;
    } } });
    try {
      const dialog = f.page.getByRole('dialog', { name: 'Phiếu tư vấn A4', exact: true });
      await dialog.getByText('Đang kiểm tra quyền xem bệnh án…', { exact: true }).waitFor();
      await checking.promise;
      const aborted = f.page.waitForEvent('requestfailed', { predicate: verifyRecordRequest });
      if (closeBy === 'đổi lịch') {
        await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();
        await f.open(1);
      } else {
        await f.page.evaluate(async module => {
          const { useAuthStore } = await import(module);
          useAuthStore.setState(state => ({ user: null, isAuthenticated: false, revision: state.revision + 1 }));
        }, authModule);
        await f.page.waitForURL(/\/login/);
      }
      await aborted;
      late.resolve();
      if (closeBy === 'đổi lịch') {
        await dialog.getByText('Kết luận lần khám kế tiếp.', { exact: true }).waitFor();
      } else {
        await dialog.waitFor({ state: 'hidden' });
      }
      assert.equal(await f.page.getByText(f.record.prescription, { exact: true }).count(), 0);
    } finally { late.resolve(); await f.browser.close(); }
  });
}

for (const [status, message] of [[403, 'Bạn không có quyền xem bệnh án này.'], [404, 'Không tìm thấy bệnh án.']]) {
  test(`Lỗi tải PDF ẩn nội dung khi bệnh án trả ${status}`, async () => {
    const f = await fixture({ pdf: { status } });
    try {
      const dialog = f.page.getByRole('dialog', { name: 'Phiếu tư vấn A4', exact: true });
      await dialog.getByText(message, { exact: true }).waitFor();
      assert.equal(await dialog.locator('[data-consultation-report], iframe').count(), 0);
      assert.equal(await dialog.getByRole('region', { name: 'Kết quả khám đã lưu', exact: true }).count(), 0);
      assert.equal(await dialog.getByText(f.record.prescription, { exact: true }).count(), 0);
    } finally { await f.browser.close(); }
  });
}

test('Lỗi tải PDF không giữ nội dung khi bệnh án trả 401 và phiên bị thu hồi', async () => {
  const f = await fixture({ pdf: { status: 401 } });
  try {
    await f.page.getByRole('heading', { name: 'Đăng nhập lại', exact: true }).waitFor();
    assert.equal(await f.page.locator('[data-consultation-report], iframe').count(), 0);
    assert.equal(await f.page.getByRole('region', { name: 'Kết quả khám đã lưu', exact: true }).count(), 0);
  } finally { await f.browser.close(); }
});

test('Image HTTP failure preserves text and blocks native print', async () => {
  const f = await fixture({ imageError: true });
  try {
    await f.page.getByText('Không tải được ảnh AI. Chưa thể in hoặc lưu PDF.', { exact: true }).waitFor();
    await f.page.getByText(f.record.report_source.snapshot.prescription, { exact: true }).waitFor();
    await f.page.emulateMedia({ media: 'print' });
    assert.equal(await f.page.locator('#a4-sheet-print-area').isVisible(), false);
  } finally { await f.browser.close(); }
});

test('Native print produces a long A4 document at a narrow viewport', async () => {
  const conclusion = Array.from({ length: 115 }, (_, i) =>
    `Dòng ${String(i + 1).padStart(3, '0')} — Kết luận tiếng Việt đã lưu.`).join('\n');
  const f = await fixture({ conclusion });
  try {
    await f.page.setViewportSize({ width: 375, height: 900 });
    await f.page.getByRole('img', { name: 'Ảnh phân tích AI đính kèm lịch hẹn' }).evaluate(image => image.decode());
    const output = process.env.PDF02_PRINT_OUTPUT;
    if (output) await mkdir(output, { recursive: true });
    const bytes = await f.page.pdf({ preferCSSPageSize: true, path: output ? resolve(output, 'native-long.pdf') : undefined });
    assert.ok((bytes.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length >= 3);
  } finally { await f.browser.close(); }
});
test('In chờ font, chống bấm lặp và hủy khi đóng/đổi danh tính', async () => {
  const { browser, page, open } = await fixture();
  let observedPrints = 0;
  await page.exposeFunction('__recordPrint', () => { observedPrints++; });
  try {
    async function hold() { await page.evaluate(() => { window.print = () => { window.__prints = (window.__prints || 0) + 1; void window.__recordPrint(); }; const wait = new Promise(r => { window.__releaseFont = r; }); Object.defineProperty(document.fonts, 'ready', { configurable: true, get: () => wait }); }); }
    await hold();
    await page.getByRole('button', { name: 'In tờ A4' }).click(); await page.getByRole('button', { name: 'In tờ A4' }).click();
    assert.equal(await page.evaluate(() => window.__prints || 0), 0);
    await page.evaluate(() => window.__releaseFont()); await page.waitForFunction(() => window.__prints === 1);
    await hold(); await page.getByRole('button', { name: 'In tờ A4' }).click();
    await page.getByRole('button', { name: 'Đóng', exact: true }).click(); await page.evaluate(() => window.__releaseFont());
    assert.equal(await page.evaluate(() => window.__prints), 1);
    await open(); await hold(); await page.getByRole('button', { name: 'In tờ A4' }).click();
    // Logout navigates away: release in the same context and observe prints outside it.
    await page.evaluate(async module => { const { useAuthStore } = await import(module); useAuthStore.setState({ user: null, isAuthenticated: false }); window.__releaseFont(); }, authModule);
    await page.waitForURL(/\/login/);
    assert.equal(observedPrints, 1);
  } finally { await browser.close(); }
});
