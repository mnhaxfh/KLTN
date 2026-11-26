import assert from "node:assert/strict";
import test from "node:test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const configured = !!process.env.PDF02_CONFIG;
const output = resolve(process.env.PDF02_OUTPUT || fileURLToPath(new URL("../../../../../.production-smoke/pdf02/real", import.meta.url)));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

test("PDF02 real HTTP: auto-save, same stored PDF at every entry, selected image and prescription", { skip: !configured, timeout: 240000 }, async () => {
  const config = JSON.parse(await readFile(process.env.PDF02_CONFIG, "utf8"));
  assert.equal(config.api, "http://127.0.0.1:18191/api/v1");
  const { chromium, request } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
  const doctorApi = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${config.doctor.token}` } });
  const patientApi = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${config.patient.token}` } });
  assert.deepEqual(await (await doctorApi.get("http://127.0.0.1:18191/_pdf02/ready")).json(), { synthetic: true, required: true });
  const conclusion = "KẾT LUẬN PDF02 - dữ liệu giả dùng kiểm thử tự lưu.";
  const prescription = "LỜI DẶN PDF02 - giữ đúng nội dung đã lưu.";
  const reset = await doctorApi.put(`${config.api}/medical-records/${config.recordId}`, { data: { doctor_diagnosis: config.old, prescription } });
  assert.equal(reset.status(), 200);
  const prior = await (await doctorApi.get(`${config.api}/medical-records/${config.priorRecordId}`)).json();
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
  const doctor = await context(config.doctor, config.doctorUrl), patient = await context(config.patient, config.patientUrl);
  const page = await doctor.newPage(), patientPage = await patient.newPage();
  const errors = [];
  let diagnoses = 0;
  page.on("request", request => { if (request.method() === "POST" && request.url().endsWith("/doctor/diagnose")) diagnoses++; });
  page.on("pageerror", e => errors.push(e.message));
  patientPage.on("pageerror", e => errors.push(e.message));
  // Only call transport is mocked. All record/image/upload/download APIs are real.
  await page.route("**/api/v1/video/**", route => route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: { room_name: "pdf02-synthetic", call_state: "not_started", can_join: false, schedule_revision: 0 } }));
  try {
    await page.goto(`${config.doctorUrl}/call/${config.appointmentId}`);
    const editor = page.getByRole("textbox", { name: "Kết luận của bác sĩ", exact: true });
    await editor.waitFor();
    await page.waitForFunction(value => [...document.querySelectorAll("textarea")].some(editor => editor.value === value), config.old);
    await editor.fill(conclusion);
    await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
    await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
    await page.waitForURL("**/appointments?tab=completed&page=1", { timeout: 90000 });
    const record = await (await doctorApi.get(`${config.api}/medical-records/${config.recordId}`)).json();
    assert.equal(record.pdf_status, "ready");
    assert.equal(record.pdf_source_version, record.report_source.version);
    assert.equal(record.report_source.snapshot.doctorConclusion, conclusion);
    assert.equal(record.report_source.snapshot.prescription, prescription);
    assert.equal(record.report_source.snapshot.aiRecord.clinicalCaption, config.aiExpected);
    assert.equal(record.report_source.snapshot.aiRecord.meta.images.length, 1);
    const image = await patientApi.get(config.api + record.report_source.snapshot.aiRecord.annotatedUrl);
    assert.equal(image.status(), 200);
    assert.equal((await image.body()).subarray(1, 4).toString(), "PNG");
    const url = `${config.api}/media/medical-records/${record.id}/pdf?source_version=${encodeURIComponent(record.pdf_source_version)}`;
    const doctorFile = await doctorApi.get(url), patientFile = await patientApi.get(url);
    assert.equal(doctorFile.status(), 200); assert.equal(patientFile.status(), 200);
    const bytes = await doctorFile.body();
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
    assert.equal(digest(bytes), digest(await patientFile.body()));
    await writeFile(resolve(output, "stored-report.pdf"), bytes);
    const selectedRecord = await (await doctorApi.get(`${config.api}/medical-records/${config.priorRecordId}`)).json();
    assert.equal(selectedRecord.doctor_diagnosis, prior.doctor_diagnosis);
    assert.equal(selectedRecord.appointment_id, prior.appointment_id);

    async function verifyViewer(target, open) {
      const received = target.waitForResponse(response => response.request().method() === "GET" && response.url().includes(`/media/medical-records/${record.id}/pdf?`) && response.status() === 200);
      await open();
      const dialog = target.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
      const frame = dialog.locator("iframe");
      await frame.waitFor();
      assert.equal(new URL((await received).url()).searchParams.get("source_version"), record.pdf_source_version);
      // Hash the actual Blob displayed by the viewer. StrictMode can cancel an
      // earlier GET after its headers arrive, leaving its CDP body empty.
      const shownDigest = await target.evaluate(async src => {
        const shown = await (await fetch(src)).arrayBuffer();
        return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", shown)), value => value.toString(16).padStart(2, "0")).join("");
      }, await frame.getAttribute("src"));
      assert.equal(shownDigest, digest(bytes));
      await target.keyboard.press("Escape");
    }
    await page.goto(`${config.doctorUrl}/call/${config.appointmentId}`);
    await verifyViewer(page, () => page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).click());
    await page.goto(`${config.doctorUrl}/appointments?tab=completed`);
    await verifyViewer(page, () => page.getByRole("button", { name: "Bệnh án", exact: true }).first().click());
    await page.goto(`${config.doctorUrl}/medical-records/${record.id}`);
    await verifyViewer(page, () => page.getByRole("button", { name: "Xem phiếu tư vấn A4", exact: true }).click());
    await patientPage.goto(`${config.patientUrl}/appointments`);
    await verifyViewer(patientPage, () => patientPage.getByRole("article", { name: `Lịch khám ${config.appointmentId.replaceAll("-", "").slice(0, 8)}`, exact: true }).getByRole("button", { name: "Xem kết quả", exact: true }).click());
    await patientPage.goto(`${config.patientUrl}/medical-records/${record.id}`);
    await verifyViewer(patientPage, () => patientPage.getByRole("button", { name: "Xem phiếu tư vấn", exact: true }).click());
    const forbidden = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${config.foreign.token}` } });
    assert.equal((await forbidden.get(url)).status(), 403);
    await forbidden.dispose();
    // Editing only the prescription invalidates the old file and automatically
    // uploads a new version, without diagnosing/completing the appointment again.
    await page.getByRole("textbox", { name: "Đơn thuốc / Lời dặn", exact: true }).fill(`${prescription} Đã cập nhật.`);
    const uploaded = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith(`/medical-records/${record.id}/upload-pdf`) && response.status() === 200);
    await page.getByRole("button", { name: "Lưu thay đổi", exact: true }).click();
    await uploaded;
    const revised = await (await doctorApi.get(`${config.api}/medical-records/${record.id}`)).json();
    assert.equal(revised.pdf_status, "ready");
    assert.equal(revised.pdf_source_version, revised.report_source.version);
    assert.notEqual(revised.pdf_source_version, record.pdf_source_version);
    assert.equal(revised.report_source.snapshot.prescription, `${prescription} Đã cập nhật.`);
    assert.equal((await patientApi.get(url)).status(), 409);
    const revisedUrl = `${config.api}/media/medical-records/${record.id}/pdf?source_version=${encodeURIComponent(revised.pdf_source_version)}`;
    const revisedBytes = await (await doctorApi.get(revisedUrl)).body();
    assert.equal(digest(revisedBytes), digest(await (await patientApi.get(revisedUrl)).body()));
    assert.notEqual(digest(revisedBytes), digest(bytes));
    assert.equal(diagnoses, 1);
    await writeFile(resolve(output, "revised-report.pdf"), revisedBytes);
    assert.deepEqual(errors, []);
    await writeFile(resolve(output, "evidence.json"), JSON.stringify({ synthetic: true, sha256: digest(bytes), bytes: bytes.length, version: record.pdf_source_version, views: 5, revisedSha256: digest(revisedBytes), revisedVersion: revised.pdf_source_version, diagnoses }, null, 2));
  } finally { await browser.close(); await doctorApi.dispose(); await patientApi.dispose(); }
});
