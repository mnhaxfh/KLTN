import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const base = process.env.PATIENT_URL || "http://127.0.0.1:3182";
const record = (id, caseId, eligible) => ({ id, dental_case_id: caseId, source: "dentai", booking_eligible: eligible,
  patient_id: "synthetic-patient", created_at: "2026-11-01T08:00:00Z", ai_diagnosis_text: "AI synthetic " + caseId });
async function fixture(records, query = "", failOnce = false) {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || undefined });
  const page = await browser.newPage();
  await page.clock.setFixedTime(new Date("2035-11-10T02:00:00Z"));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "synthetic-token");
    localStorage.setItem("user", JSON.stringify({ id: "synthetic-patient", email: "patient@test.invalid", role: "patient", full_name: "Bệnh nhân kiểm thử" }));
  });
  let failing = failOnce;
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, "");
    if (path === "/schedule/booking/dates") return route.fulfill({ json: [{ date: "2035-11-12", has_available_slot: true }] });
    if (path === "/schedule/booking/doctor-dates") return route.fulfill({ json: [{ date: "2035-11-12", has_available_slot: true }] });
    if (path === "/schedule/booking/doctor-directory") return route.fulfill({ json: [{ doctor_id: "synthetic-doctor", full_name: "Bác sĩ kiểm thử", specialty: null }] });
    if (path === "/schedule/booking/doctors") return route.fulfill({ json: [{ doctor_id: "synthetic-doctor", full_name: "Bác sĩ kiểm thử", specialty: null, available_slot_count: 1, can_book: true }] });
    if (path === "/schedule/booking/slots") return route.fulfill({ json: {
      doctor_id: "synthetic-doctor",
      target_date: "2035-11-12",
      server_time: "2035-11-10T02:00:00Z",
      earliest_booking_at: "2035-11-10T02:05:00Z",
      slots: [{ start_time: "2035-11-12T07:00:00+07:00", end_time: "2035-11-12T07:30:00+07:00", status: "AVAILABLE", can_book: true, unavailable_reason: null }],
    } });
    if (path === "/medical-records") {
      return route.fulfill(failing ? { status: 503, json: { detail: "Synthetic failure" } } : { json: records });
    }
    if (path.startsWith("/medical-records/dental-case/")) return route.fulfill({ json: { summary: "AI selected", assets: [] } });
    return route.fulfill({ json: path.startsWith("/schedule/") || path === "/appointments" ? [] : { items: [], unread_count: 0 } });
  });
  const loaded = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/medical-records"));
  await page.goto(base + "/book" + query);
  await loaded;
  await page.locator('[aria-label="12/11/2035, có giờ trống"]').click();
  await page.locator(".booking-doctor-picker").click();
  await page.getByRole("option", { name: "BS. Bác sĩ kiểm thử", exact: true }).click();
  await page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
  await page.getByRole("textbox", { name: /Lý do khám/ }).waitFor();
  return { browser, page, errors, recover: () => { failing = false; } };
}

test("No eligible cases hides the entire optional AI picker", async () => {
  const f = await fixture([record("old", 99, false)]);
  try {
    await f.page.waitForFunction(() => !document.querySelector('[aria-label="Đang tải danh sách ca khám"]'));
    for (const width of [375, 768, 1280]) {
      await f.page.setViewportSize({ width, height: 900 });
      assert.equal(await f.page.locator("#booking-case").count(), 0);
      assert.equal(await f.page.getByText("Chưa có kết quả AI để đính kèm.", { exact: true }).count(), 0);
    }
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Only fresh or released-after-cancellation cases appear in the dropdown", async () => {
  const f = await fixture([record("old", 99, false), record("new", 101, true), record("cancelled", 102, true)]);
  try {
    await f.page.getByRole("button", { name: "Đính kèm ca AI (không bắt buộc)", exact: true }).click();
    await f.page.locator(".p-dropdown-label").filter({ hasText: "Không đính kèm ca AI" }).click();
    await f.page.getByRole("option", { name: /Ca #101/ }).waitFor();
    assert.equal(await f.page.getByRole("option", { name: /Ca #99/ }).count(), 0);
    assert.equal(await f.page.getByRole("option", { name: /Ca #102/ }).count(), 1);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("SSO pointing to an unavailable case requires an explicit detach", async () => {
  const f = await fixture([record("old", 99, false)], "?dental_case_id=99");
  try {
    await f.page.getByText(/Không tìm thấy đúng ca\/ảnh AI/).waitFor();
    await f.page.getByRole("button", { name: "Bỏ ca AI đính kèm", exact: true }).click();
    assert.equal(await f.page.getByText(/Không tìm thấy đúng ca\/ảnh AI/).count(), 0);
    assert.equal(await f.page.locator("#booking-case").count(), 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("A loading failure offers retry before showing eligible cases", async () => {
  const f = await fixture([record("new", 101, true)], "", true);
  try {
    const retry = f.page.getByRole("button", { name: "Thử lại kết quả AI", exact: true });
    await retry.waitFor();
    assert.equal(await f.page.locator("#booking-case").count(), 0);
    f.recover();
    await retry.click();
    await f.page.getByRole("button", { name: "Đính kèm ca AI (không bắt buộc)", exact: true }).waitFor();
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
