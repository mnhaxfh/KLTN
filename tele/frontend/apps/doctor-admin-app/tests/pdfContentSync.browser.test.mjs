import assert from "node:assert/strict";
import test from "node:test";
import { fixture, serverConclusion } from "./fixtures/callScreenFixture.mjs";
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const saveName = "Tạo và lưu PDF";
async function open(f) {
  const source = f.page.waitForResponse(r => /\/medical-records\/current-record$/.test(r.url()) && r.request().method() === "GET");
  await f.page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).click();
  const record = await (await source).json();
  const dialog = f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
  await f.page.evaluate(() => document.fonts.ready);
  return { dialog, record, save: dialog.getByRole("button", { name: saveName, exact: true }) };
}
async function holdFonts(page) {
  await page.evaluate(() => {
    const ready = new Promise(resolve => { window.__releasePdf01Fonts = resolve; });
    window.__pdf01FontWaits = 0;
    Object.defineProperty(document.fonts, "ready", { configurable: true, get() { window.__pdf01FontWaits++; return ready; } });
  });
}

test("PDF upload failure stays visible and retry creates a fresh capture", { timeout: 90000 }, async () => {
  const f = await fixture();
  let posts = 0;
  try {
    await f.page.route("**/medical-records/current-record/upload-pdf", route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const version = route.request().postDataBuffer().toString().match(/name="source_version"\r\n\r\n([^\r]+)/)?.[1];
      posts++;
      if (posts === 1) return route.fulfill({ status: 503, headers, json: { detail: "Không lưu được PDF kiểm thử. Hãy thử lại." } });
      f.setRecord({ pdf_url: "/saved.pdf", pdf_status: "ready", pdf_source_version: version });
      return route.fulfill({ headers, json: f.getRecord() });
    });
    const { dialog, save } = await open(f);
    await save.click();
    await dialog.getByText("Không lưu được PDF kiểm thử. Hãy thử lại.", { exact: true }).waitFor();
    assert.equal(await dialog.locator("iframe").count(), 0);
    assert.equal(await dialog.getByText(serverConclusion, { exact: true }).count(), 1);
    await save.click();
    await dialog.locator("iframe").waitFor();
    assert.equal(posts, 2);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Only a confirmed missing object offers same-version recovery to the responsible doctor", { timeout: 90000 }, async () => {
  const f = await fixture();
  const version = f.getRecord().report_source.version;
  const uploaded = () => f.writes.filter(write => write.path.endsWith("/upload-pdf"));
  let storageUnavailable = true;
  let verifiedMissing = false;
  try {
    f.setRecord({ pdf_url: "/missing.pdf", pdf_status: "ready", pdf_source_version: version });
    await f.page.route("**/media/medical-records/current-record/pdf*", route => {
      if (uploaded().length) return route.fallback();
      const code = storageUnavailable ? "pdf_storage_unavailable" : "pdf_object_missing";
      return route.fulfill({ status: storageUnavailable ? 503 : 404, headers, json: { detail: { code } } });
    });
    await f.page.route("**/medical-records/current-record?verify_pdf=true", route => {
      if (uploaded().length) return route.fallback();
      verifiedMissing = true;
      return route.fulfill({ headers, json: { ...f.getRecord(), pdf_status: "missing", pdf_url: null, pdf_source_version: null } });
    });
    const { dialog, save } = await open(f);
    await dialog.getByText("Kho PDF tạm thời không phản hồi. Vui lòng thử lại.", { exact: true }).waitFor();
    await dialog.getByText(serverConclusion, { exact: true }).waitFor();
    assert.equal(await save.count(), 0);

    storageUnavailable = false;
    await dialog.getByRole("button", { name: "Tải lại PDF", exact: true }).click();
    await dialog.getByText("Tệp PDF đã mất khỏi kho lưu trữ.", { exact: true }).waitFor();
    await save.click();
    await dialog.locator("iframe").waitFor();
    assert.equal(verifiedMissing, true);
    assert.equal(uploaded().length, 1);
    assert.equal(uploaded()[0].version, version);
    assert.equal(f.writes.filter(write => ["/doctor/diagnose", "/video/end"].includes(write.path)).length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("An unsaved conclusion cannot be attached using the saved record version", { timeout: 90000 }, async () => {
  const f = await fixture();
  let posts = 0;
  try {
    await f.page.route("**/medical-records/current-record/upload-pdf", route => { posts++; return route.abort(); });
    await f.editor.fill("Bản nhập chưa lưu dùng dữ liệu giả.");
    const { dialog, save } = await open(f);
    await dialog.getByText("Bản nhập chưa lưu dùng dữ liệu giả.", { exact: true }).waitFor();
    assert.equal(await dialog.getByText(/Bản xem trước chưa lưu/).count(), 0);
    assert.equal(await save.count(), 0);
    assert.equal(posts, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Empty authoritative fields never fall back to unversioned preview data", { timeout: 90000 }, async () => {
  const f = await fixture();
  try {
    await f.page.route("**/medical-records/current-record", route => route.fulfill({ headers, json: {
      id: "current-record", appointment_id: "appointment-test", doctor_id: "doctor-test", doctor_diagnosis: serverConclusion, pdf_status: "missing",
      report_source: { version: "fixture:empty-fields", snapshot: {
        recordId: "current-record", patientInfo: { fullName: "Bệnh nhân từ snapshot", patientId: "patient-test" },
        doctorConclusion: serverConclusion, doctorName: null, appointmentReason: null,
        appointmentId: null, scheduledAt: "2026-10-27T08:00:00Z", reportDate: "2026-10-27T08:00:00Z", aiRecord: { meta: { images: [{ detections: [{}] }] } },
      } },
    } }));
    const { dialog, save } = await open(f);
    const report = dialog.locator("[data-consultation-report]");
    await report.getByText("Họ và tên: Bệnh nhân từ snapshot", { exact: true }).waitFor();
    assert.equal(await report.getByText("BS. Kiểm thử", { exact: true }).count(), 0);
    assert.equal(await report.getByText("Tái khám tình trạng răng miệng", { exact: true }).count(), 0);
    assert.equal(await report.getByText(/Mô tả AI trong dữ liệu kiểm thử/).count(), 0);
    assert.equal(await report.getByRole("heading", { name: "KẾT QUẢ PHÂN TÍCH AI ĐÍNH KÈM", exact: true }).count(), 0);
    assert.equal(await save.isEnabled(), true);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Changing identity while fonts are pending cannot upload the old capture", { timeout: 90000 }, async () => {
  const f = await fixture();
  let posts = 0;
  try {
    await f.page.route("**/medical-records/current-record/upload-pdf", route => { posts++; return route.abort(); });
    const { save } = await open(f);
    await holdFonts(f.page);
    await save.click();
    await f.page.waitForFunction(() => window.__pdf01FontWaits > 0);
    await f.page.evaluate(() => {
      const user = JSON.stringify({ id: "another-synthetic-doctor", email: "another-doctor@example.test", role: "doctor", full_name: "Bác sĩ kiểm thử khác", approval_status: "approved" });
      localStorage.setItem("user", user);
      window.dispatchEvent(new StorageEvent("storage", { key: "user", newValue: user }));
      window.__releasePdf01Fonts();
    });
    await f.page.evaluate(() => new Promise(requestAnimationFrame));
    assert.equal(posts, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("A delayed successful response is not shown as current after a newer source arrives", { timeout: 90000 }, async () => {
  const f = await fixture();
  try {
    const { dialog, record, save } = await open(f);
    let current = record;
    await f.page.route("**/medical-records/current-record", route => route.fulfill({ headers, json: current }));
    await f.page.route("**/medical-records/current-record/upload-pdf", route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      current = { ...record, doctor_diagnosis: "Kết luận mới đã lưu bằng dữ liệu giả.", pdf_url: null, pdf_status: "missing",
        report_source: { version: "fixture:new-source", snapshot: { ...record.report_source.snapshot, doctorConclusion: "Kết luận mới đã lưu bằng dữ liệu giả." } } };
      return route.fulfill({ headers, json: { id: record.id, pdf_url: "/old-response.pdf", pdf_status: "ready", pdf_source_version: record.report_source.version } });
    });
    await save.click();
    await save.waitFor({ state: "hidden" });
    assert.equal(await dialog.getByText(/Bản xem trước chưa lưu/).count(), 0);
    assert.equal(await dialog.locator("iframe").count(), 0);
    assert.equal(await save.count(), 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});


test("An unresolved appointment AI source blocks official export with a retry state", async () => {
  const f = await fixture();
  try {
    await f.page.route("**/medical-records/current-record", route => route.fulfill({ headers, json: {
      id: "current-record", appointment_id: "appointment-test", doctor_id: "doctor-test", doctor_diagnosis: serverConclusion,
      report_source: { version: "unresolved", ready: false, error: "Chưa đồng bộ đúng ảnh AI kiểm thử.", snapshot: {
        recordId: "current-record", patientInfo: { fullName: "Bệnh nhân kiểm thử", patientId: "patient-test" },
        doctorConclusion: serverConclusion, prescription: "Lời dặn đã lưu khi thiếu ảnh.", aiRecord: null,
      } },
    } }));
    const { dialog, save } = await open(f);
    await dialog.getByText("Chưa đồng bộ đúng ảnh AI kiểm thử.", { exact: true }).waitFor();
    await dialog.getByText(serverConclusion, { exact: true }).waitFor();
    await dialog.getByText("Lời dặn đã lưu khi thiếu ảnh.", { exact: true }).waitFor();
    assert.equal(await save.isDisabled(), true);
    assert.equal(await dialog.getByRole("button", { name: "Thử lại phiếu tư vấn", exact: true }).count(), 1);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("AI changes during capture discard old pixels; retry uses the current source", { timeout: 90000 }, async () => {
  const f = await fixture();
  try {
    const { dialog, record, save } = await open(f);
    await holdFonts(f.page);
    await save.click();
    await f.page.waitForFunction(() => window.__pdf01FontWaits > 0);
    const changed = structuredClone(record);
    changed.report_source.version = "fixture:changed-ai";
    changed.report_source.snapshot.aiRecord.clinicalCaption = "Ảnh AI đã được cập nhật trong lúc xuất.";
    // Keep the same URL to also verify readiness after a new snapshot version.
    f.setRecord(changed);
    await f.page.evaluate(() => window.__releasePdf01Fonts());
    await dialog.getByText(changed.report_source.snapshot.aiRecord.clinicalCaption, { exact: true }).waitFor();
    await dialog.locator("img").evaluate(image => image.decode());
    await f.page.waitForFunction(() => !document.querySelector('[aria-label="Tạo và lưu PDF"]').disabled);
    assert.equal(f.writes.filter(write => write.path.endsWith("/upload-pdf")).length, 0);
    await save.click();
    await dialog.locator("iframe").waitFor();
    assert.equal(f.getRecord().pdf_source_version, "fixture:changed-ai");
    assert.equal(f.writes.filter(write => write.path.endsWith("/upload-pdf")).length, 1);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
