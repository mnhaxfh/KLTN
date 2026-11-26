import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');

const apps = [
  { name: 'bác sĩ', url: process.env.STAFF_SESSION_TEST_URL || 'http://127.0.0.1:5183', role: 'doctor', path: '/schedule' },
  { name: 'bệnh nhân', url: process.env.PATIENT_SESSION_TEST_URL || 'http://127.0.0.1:5184', role: 'patient', path: '/appointments' },
];

for (const app of apps) {
  for (const expired of [false, true]) {
    test(`${app.name}: ${expired ? 'token bị từ chối 401' : 'không còn phiên'} mở thẳng đăng nhập dentAI`, { timeout: 60_000 }, async () => {
      const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
      try {
        for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
          const context = await browser.newContext({ viewport: { width, height } });
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', error => errors.push(error.message));
          await context.route('**/api/v1/**', route => route.fulfill({
            status: 401, contentType: 'application/json', body: JSON.stringify({ detail: 'Token đã hết hạn' }),
          }));
          // Quan sát URL và trạng thái Tele; không gửi request tới dentAI thật.
          await context.route('**/?login=1', route => route.fulfill({
            contentType: 'text/html', body: '<!doctype html><title>Đích đăng nhập dentAI</title>',
          }));
          if (expired) {
            await context.addInitScript(({ origin, role }) => {
              if (window.location.origin !== origin) return;
              localStorage.setItem('access_token', 'expired-test-token');
              localStorage.setItem('user', JSON.stringify({
                id: 'session-test', role, approval_status: 'approved',
                email: 'session@example.test', full_name: 'Kiểm thử phiên',
              }));
            }, { origin: app.url, role: app.role });
          }
          await page.goto(`${app.url}${expired ? app.path : '/login'}`, { waitUntil: 'commit' });
          await page.waitForURL(url => url.searchParams.get('login') === '1', { waitUntil: 'commit' });
          const destination = new URL(page.url());
          assert.equal(destination.pathname, '/');
          assert.equal(destination.searchParams.get('login'), '1');
          assert.equal(destination.searchParams.has('logout'), false);
          const state = await context.storageState();
          const tele = state.origins.find(item => item.origin === app.url);
          assert.equal(tele?.localStorage.some(item => ['access_token', 'user'].includes(item.name)) ?? false, false);
          assert.deepEqual(errors, []);
          await context.close();
        }
      } finally {
        await browser.close();
      }
    });
  }
}
