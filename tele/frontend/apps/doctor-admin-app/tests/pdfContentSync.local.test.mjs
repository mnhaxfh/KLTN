import assert from "node:assert/strict";
import test from "node:test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const configured = Boolean(process.env.PDF01_CONFIG);
const output = resolve(process.env.PDF01_OUTPUT || "test-results/pdf01-local");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

test("PDF-01 local: export, edit and complete, regenerate, doctor/patient PDF and permissions", { skip: !configured, timeout: 240000 }, async () => {
  const config = JSON.parse(await readFile(process.env.PDF01_CONFIG, "utf8"));
  const { chromium, request } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
  assert.equal(new URL(config.api).hostname, "127.0.0.1");
  const api = await request.newContext({ baseURL: config.api, extraHTTPHeaders: { Authorization: `Bearer ${config.doctor.token}` } });
  const patApi = await request.newContext({ baseURL: config.api, extraHTTPHeaders: { Authorization: `Bearer ${config.patient.token}` } });
  const relative = path => config.api + path;
  const ready = await api.get("http://127.0.0.1:18091/_pdf01/ready");
  assert.deepEqual(await ready.json(), { synthetic: true, required: true });
  const reset = await api.post(relative("/doctor/diagnose"), { data: { appointment_id: config.appointmentId, diagnosis: config.old } });
  assert.equal(reset.status(), 200);
  if (config.aiExpected) {
    const clinical = await api.get(relative(`/appointments/${config.appointmentId}/clinical-context`));
    assert.equal(clinical.status(), 200);
    const context = await clinical.json();
    assert.equal(context.ai_result.summary, config.aiExpected);
    assert.equal(context.ai_result.assets.length, 1);
    const detail = await api.get(relative(`/medical-records/${config.recordId}`));
    const current = await detail.json();
    assert.equal(current.ai_result_metadata, null);
    assert.equal(current.report_source.snapshot.aiRecord.clinicalCaption, config.aiExpected);
    assert.equal(current.report_source.snapshot.aiRecord.meta.images.length, 1);
  }
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || undefined });
  await mkdir(output, { recursive: true });
  async function context(actor, origin) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "Asia/Ho_Chi_Minh" });
    await ctx.addInitScript(({ actor, origin }) => {
      if (location.origin !== origin || !["http:", "https:"].includes(location.protocol)) return;
      localStorage.setItem("access_token", actor.token);
      const { token: _token, ...user } = actor;
      localStorage.setItem("user", JSON.stringify(user));
    }, { actor, origin });
    return ctx;
  }
  const doctor = await context(config.doctor, config.doctorUrl);
  const patient = await context(config.patient, config.patientUrl);
  const page = await doctor.newPage();
  const patientPage = await patient.newPage();
  let ended = false;
  // Only media/AI transport is synthetic. All medical-record, diagnosis and PDF HTTP stays real.
  await page.route("**/api/v1/video/**", route => route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: {
    room_name: "pdf01-local", call_state: ended ? "ended" : "not_started", can_join: false,
    schedule_revision: 0,
  } }));
  if (!config.aiExpected) await page.route("**/api/v1/appointments/*/clinical-context", route => route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { appointment_id: config.appointmentId, ai_result: null } }));
  await page.route("**/api/v1/transcripts/**", route => route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: [] }));
  async function exportPdf(openName, filename, expected) {
    await page.getByRole("button", { name: openName, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await dialog.locator("#print-a4-consultation-report").getByText(expected, { exact: true }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (config.aiExpected) {
      await dialog.locator("#print-a4-consultation-report").getByText(config.aiExpected, { exact: true }).waitFor();
      assert.equal(await dialog.getByText("OTHER IMAGE - MUST NOT APPEAR", { exact: true }).count(), 0);
      await page.waitForFunction(() => [...document.querySelectorAll(".call-report-dialog img")].every(img => img.complete && img.naturalWidth > 0));
    }
    if (expected === config.final) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
    for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const doc = await cdp.send("DOM.getDocument");
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: ".call-report-dialog h1" });
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      assert.ok(fonts.length && fonts.every(font => font.isCustomFont && /Inter/.test(font.familyName)));
      await page.screenshot({ path: resolve(output, `doctor-a4-${width}.png`) });
    }
    }
    const save = dialog.getByRole("button", { name: "Xác nhận và lưu PDF vĩnh viễn", exact: true });
    await save.waitFor();
    await page.waitForFunction(() => !document.querySelector('button[aria-label="Xác nhận và lưu PDF vĩnh viễn"]')?.disabled);
    const response = page.waitForResponse(r => r.url().endsWith(`/medical-records/${config.recordId}/upload-pdf`) && r.request().method() === "POST");
    await save.click();
    const saved = await response;
    assert.equal(saved.status(), 200, await saved.text());
    const record = await saved.json();
    assert.equal(record.doctor_diagnosis, expected);
    assert.equal(record.pdf_status, "ready");
    if (openName === "Lưu phiếu tư vấn") await dialog.getByText("Đã lưu PDF vào hồ sơ", { exact: true }).waitFor();
    else await dialog.waitFor({ state: "hidden" });
    const pdf = await api.get(relative(`/media/medical-records/${config.recordId}/pdf?source_version=${encodeURIComponent(record.pdf_source_version)}`));
    assert.equal(pdf.status(), 200);
    assert.equal(pdf.headers()["cache-control"], "private, no-store");
    const bytes = await pdf.body();
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
    await writeFile(resolve(output, filename), bytes);
    return { dialog, record, bytes };
  }
  try {
    await page.goto(`${config.doctorUrl}/call/${config.appointmentId}`);
    const editor = page.getByRole("textbox", { name: "Kết luận của bác sĩ", exact: true, includeHidden: true });
    await editor.waitFor({ state: "attached" });
    await page.waitForFunction(text => document.querySelector("textarea")?.value === text, config.old);
    const old = await exportPdf("Lưu phiếu tư vấn", "before-doctor.pdf", config.old);
    await old.dialog.getByRole("button", { name: "Đóng modal", exact: true }).click();
    await patientPage.goto(`${config.patientUrl}/medical-records/${config.recordId}`);
    await patientPage.getByRole("button", { name: "Xem phiếu tư vấn", exact: true }).waitFor();
    await editor.fill(config.final);
    await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
    await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
    await page.waitForURL("**/appointments?tab=completed&page=1");
    ended = true;
    const missing = await api.get(relative(`/medical-records/${config.recordId}`));
    const missingRecord = await missing.json();
    assert.equal(missingRecord.doctor_diagnosis, config.final);
    assert.equal(missingRecord.pdf_url, null);
    const obsolete = await patApi.get(relative(`/media/medical-records/${config.recordId}/pdf?source_version=${encodeURIComponent(old.record.pdf_source_version)}`));
    assert.ok([404, 409].includes(obsolete.status()));
    await patientPage.reload();
    await patientPage.getByText(/Chưa có PDF cho kết luận hiện tại/).waitFor();
    assert.equal(await patientPage.getByRole("button", { name: "Xem phiếu tư vấn", exact: true }).count(), 0);
    await page.goto(`${config.doctorUrl}/medical-records/${config.recordId}`);
    const final = await exportPdf("Tạo phiếu tư vấn A4", "after-doctor.pdf", config.final);
    const noop = await api.put(relative(`/medical-records/${config.recordId}`), { data: { doctor_diagnosis: config.final } });
    assert.equal(noop.status(), 200);
    assert.equal((await noop.json()).pdf_source_version, final.record.pdf_source_version);
    const patientPdf = await patApi.get(relative(`/media/medical-records/${config.recordId}/pdf?source_version=${encodeURIComponent(final.record.pdf_source_version)}`));
    assert.equal(patientPdf.status(), 200);
    const patientBytes = await patientPdf.body();
    assert.equal(digest(patientBytes), digest(final.bytes));
    await writeFile(resolve(output, "after-patient.pdf"), patientBytes);
    await patientPage.reload();
    await patientPage.getByRole("button", { name: "Xem phiếu tư vấn", exact: true }).click();
    await patientPage.locator('iframe[title="Phiếu kết quả tư vấn trực tuyến"]').waitFor();
    const unauthenticated = await request.newContext();
    assert.equal((await unauthenticated.get(relative(`/media/medical-records/${config.recordId}/pdf`))).status(), 401);
    const foreign = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${config.foreign.token}` } });
    assert.equal((await foreign.get(relative(`/media/medical-records/${config.recordId}/pdf`))).status(), 403);
    if (config.priorRecordId) {
      const prior = await api.get(relative(`/medical-records/${config.priorRecordId}`));
      const saved = await prior.json();
      assert.equal(saved.doctor_diagnosis, "PRIOR RESULT - SYNTHETIC");
      assert.notEqual(saved.appointment_id, config.appointmentId);
    }
    const evidence = { aiExpected: config.aiExpected || null, conclusion: config.final, sourceVersion: final.record.pdf_source_version,
      doctorSha256: digest(final.bytes), patientSha256: digest(patientBytes), staleDownloadStatus: obsolete.status(),
      required: true, viewports: [375, 768, 1280], fonts: "Inter Variable", medicalHttpMocked: false };
    await writeFile(resolve(output, "evidence.json"), JSON.stringify(evidence, null, 2));
    await foreign.dispose(); await unauthenticated.dispose();
  } finally {
    await browser.close(); await api.dispose(); await patApi.dispose();
  }
});
