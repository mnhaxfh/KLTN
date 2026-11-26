import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fixture, baseUrl, joinCall } from "./fixtures/callScreenFixture.mjs";

const output = resolve(process.env.PDF02_OUTPUT || fileURLToPath(new URL("../../../../../.production-smoke/pdf02/browser", import.meta.url)));
const paginatorModule = "/@fs/" + fileURLToPath(new URL("../../../packages/ui/src/consultationReport.ts", import.meta.url)).replaceAll("\\", "/");
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS" };
async function openCall(f) {
  await f.page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).click();
  const dialog = f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
  await dialog.locator("[data-consultation-report]").waitFor();
  await dialog.locator("img").evaluate(image => image.decode());
  return dialog;
}
async function complete(f, text) {
  await f.editor.fill(text);
  await f.page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
  await f.page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
  await f.page.waitForURL("**/appointments?tab=completed&page=1");
}

test("Một snapshot dùng cùng giấy, ảnh và lời dặn ở cuộc gọi, lịch và bệnh án", { timeout: 90000 }, async () => {
  const appointment = { id: "appointment-test", doctor_id: "doctor-test", patient_id: "patient-test", doctor_name: "Bác sĩ kiểm thử", patient_name: "Bệnh nhân kiểm thử", status: "completed", scheduled_at: "2026-11-10T08:00:00Z", duration_minutes: 30 };
  const f = await fixture({ appointments: [appointment] });
  try {
    const record = f.getRecord();
    record.prescription = record.report_source.snapshot.prescription = "Lời dặn đã lưu có dấu tiếng Việt.";
    f.setRecord(record);
    const dialog = await openCall(f);
    const expected = await dialog.locator("[data-consultation-report]").innerText();
    assert.match(expected, /Lời dặn đã lưu có dấu tiếng Việt/);
    assert.match(expected, /Răng 11.*MGI: 2/);
    await mkdir(output, { recursive: true });
    for (const width of [375, 768, 1280]) {
      await f.page.setViewportSize({ width, height: 900 });
      await f.page.waitForTimeout(100);
      assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.equal(await dialog.locator("[data-consultation-report]").innerText(), expected);
      await f.page.screenshot({ path: resolve(output, `preview-${width}.png`) });
    }
    await f.page.keyboard.press("Escape");
    await f.page.goto(new URL("/appointments?tab=completed", baseUrl).href);
    await f.page.getByRole("button", { name: "Bệnh án", exact: true }).click();
    const fromList = f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await fromList.locator("[data-consultation-report]").waitFor();
    await fromList.locator("img").evaluate(image => image.decode());
    assert.equal(await fromList.locator("[data-consultation-report]").innerText(), expected);
    await f.page.keyboard.press("Escape");
    await f.page.goto(new URL("/medical-records/current-record", baseUrl).href);
    await f.page.getByRole("button", { name: "Tạo phiếu tư vấn A4", exact: true }).click();
    const fromDetail = f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await fromDetail.locator("[data-consultation-report]").waitFor();
    await fromDetail.locator("img").evaluate(image => image.decode());
    assert.equal(await fromDetail.locator("[data-consultation-report]").innerText(), expected);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Hoàn tất tự lưu PDF; lỗi PDF vẫn kết thúc và retry không ghi lại kết luận", { timeout: 90000 }, async () => {
  const f = await fixture({ failPdf: true });
  try {
    await joinCall(f.page);
    await complete(f, "Kết luận sau xác nhận - kiểm thử PDF tự lưu.");
    assert.equal(f.writes.filter(w => w.path === "/doctor/diagnose").length, 1);
    assert.equal(f.writes.filter(w => w.path === "/video/end").length, 1);
    assert.equal(f.writes.filter(w => w.path.endsWith("/upload-pdf")).length, 1);
    assert.equal(f.getRecord().pdf_status, "missing");
    f.recoverPdf();
    await f.page.goto(new URL("/medical-records/current-record", baseUrl).href);
    await f.page.getByRole("button", { name: "Tạo phiếu tư vấn A4", exact: true }).click();
    await f.page.getByRole("button", { name: "Tạo và lưu PDF", exact: true }).click();
    await f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true }).waitFor({ state: "hidden" });
    assert.equal(f.getRecord().pdf_status, "ready");
    assert.equal(f.writes.filter(w => w.path === "/doctor/diagnose").length, 1);
    assert.equal(f.writes.filter(w => w.path === "/video/end").length, 1);
    assert.equal(f.writes.filter(w => w.path.endsWith("/upload-pdf")).length, 2);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Nháp không được in/lưu; nguồn AI chưa đồng bộ có lỗi và retry", async () => {
  const f = await fixture();
  try {
    await f.editor.fill("Nháp chưa lưu.");
    let dialog = await openCall(f);
    await dialog.getByText("Nháp chưa lưu.", { exact: true }).waitFor();
    assert.equal(await dialog.getByText(/Bản xem trước chưa lưu/).count(), 0);
    assert.equal(await dialog.getByRole("button", { name: "In tờ A4" }).isDisabled(), true);
    assert.equal(await dialog.getByRole("button", { name: "Tạo và lưu PDF" }).count(), 0);
    await f.page.emulateMedia({ media: "print" });
    assert.equal(await f.page.locator("#a4-sheet-print-area").isVisible(), false);
    await f.page.emulateMedia({ media: "screen" });
    await f.page.keyboard.press("Escape");
    const record = f.getRecord();
    record.report_source = { ...record.report_source, ready: false, error: "Không tìm thấy đúng ảnh AI kiểm thử." };
    f.setRecord(record);
    await f.page.reload();
    await f.page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).click();
    dialog = f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await dialog.getByText("Không tìm thấy đúng ảnh AI kiểm thử.", { exact: true }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Tạo và lưu PDF" }).isDisabled(), true);
    assert.equal(await dialog.getByRole("button", { name: "Thử lại phiếu tư vấn" }).count(), 1);
    assert.equal(f.writes.filter(w => w.path.endsWith("/upload-pdf")).length, 0);
  } finally { await f.browser.close(); }
});

test("PDF nhiều trang giữ đoạn dài và ảnh; upload timeout được đối soát", { timeout: 90000 }, async () => {
  const f = await fixture();
  try {
    const record = f.getRecord();
    const longText = Array.from({ length: 85 }, (_, i) => `Dòng ${i + 1}: Kết luận tiếng Việt được lưu đầy đủ, không cắt nội dung hoặc kéo méo ảnh.`).join("\n");
    record.doctor_diagnosis = record.report_source.snapshot.doctorConclusion = longText;
    record.report_source.snapshot.prescription = "Dòng cuối lời dặn kiểm thử.";
    f.setRecord(record);
    await f.page.reload();
    let uploaded;
    await f.page.route("**/medical-records/current-record/upload-pdf", route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const body = route.request().postDataBuffer();
      const begin = body.indexOf("%PDF-"), end = body.indexOf("%%EOF", begin);
      uploaded = body.subarray(begin, end + 5);
      f.setRecord({ pdf_status: "ready", pdf_url: "/stored/long.pdf", pdf_source_version: record.report_source.version });
      return route.fulfill({ status: 504, headers, json: { detail: "Lost acknowledgement" } });
    });
    const dialog = await openCall(f);
    await dialog.getByRole("button", { name: "Tạo và lưu PDF", exact: true }).click();
    await dialog.locator("iframe").waitFor();
    assert.ok(uploaded?.length > 10000);
    const count = Number(uploaded.toString("latin1").match(/\/Type \/Pages[\s\S]*?\/Count (\d+)/)?.[1]);
    assert.ok(count >= 2, `PDF has ${count} pages`);
    await mkdir(output, { recursive: true });
    await writeFile(resolve(output, "long-report.pdf"), uploaded);
    assert.equal(f.writes.filter(w => w.path === "/doctor/diagnose").length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Ảnh AI tải lỗi chặn in/xuất và cho tải lại đúng ảnh", async () => {
  const f = await fixture();
  try {
    let failing = true;
    await f.page.route("**/media/appointments/appointment-test/assets/image", route => failing
      ? route.fulfill({ status: 403, headers, json: { detail: "Synthetic image failure" } })
      : route.fallback());
    await f.page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).click();
    const dialog = f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await dialog.getByText("Không tải được ảnh AI. Chưa thể in hoặc lưu PDF.", { exact: true }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "In tờ A4" }).isDisabled(), true);
    assert.equal(await dialog.getByRole("button", { name: "Tạo và lưu PDF" }).isDisabled(), true);
    assert.equal(f.writes.filter(write => write.path.endsWith("/upload-pdf")).length, 0);
    failing = false;
    await dialog.getByRole("button", { name: "Tải lại ảnh AI", exact: true }).click();
    await dialog.locator("img").evaluate(image => image.decode());
    await f.page.waitForFunction(() => !document.querySelector('[aria-label="In tờ A4"]').disabled);
    assert.equal(await dialog.getByRole("button", { name: "Tạo và lưu PDF" }).isDisabled(), false);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Hồ sơ bệnh nhân mở tab Hoàn thành và chỉ xem kết quả, đúng ca được bấm", { timeout: 90_000 }, async () => {
  const confirmed = { id: "appointment-test", patient_id: "patient-test", doctor_id: "doctor-test", doctor_name: "Sĩ Bắc",
    patient_name: "Bệnh nhân kiểm thử", status: "confirmed", scheduled_at: "2026-11-10T08:00:00Z", reason: "Lý do ca đang xem." };
  const completed = { ...confirmed, id: "previous-visit", status: "completed", scheduled_at: "2026-09-19T01:30:00Z", reason: "Lý do lần khám đã hoàn thành." };
  const historicalRows = [
    { appointment_id: completed.id, doctor_id: completed.doctor_id, doctor_name: completed.doctor_name,
      scheduled_at: completed.scheduled_at, reason: completed.reason, record_id: "old-record" },
    ...Array.from({ length: 10 }, (_, index) => ({
      appointment_id: `missing-result-${index + 1}`, doctor_id: completed.doctor_id, doctor_name: completed.doctor_name,
      scheduled_at: "2026-08-05T02:30:00Z", reason: null, record_id: null,
    })),
  ];
  const f = await fixture({ historyMode: "one", appointments: [confirmed, completed],
    patientAppointments: [confirmed, completed], profileCompletedAppointments: historicalRows });
  const { page } = f;
  try {
    const openProfile = async appointment => {
      await page.goto(new URL("/appointments?tab=all", baseUrl).href);
      await page.getByRole("link", { name: "Hồ sơ bệnh nhân", exact: true })
        .and(page.locator(`[href$="?appointment_id=${appointment}"]`)).click();
      await page.waitForURL(`**/doctor/patients/patient-test?appointment_id=${appointment}`);
      const tab = page.getByRole("tab", { name: "Hoàn thành", exact: true });
      await tab.waitFor();
      assert.equal(await tab.getAttribute("aria-selected"), "true");
    };
    await openProfile(confirmed.id);
    const rows = page.locator("[data-completed-appointment-id]");
    const time = rows.first().locator("time").filter({ hasText: "08:30 · 19/09/2026" });
    await time.waitFor();
    assert.equal(await time.getAttribute("datetime"), completed.scheduled_at);
    assert.deepEqual(await rows.evaluateAll(items => items.map(item => item.dataset.completedAppointmentId)),
      historicalRows.slice(0, 10).map(row => row.appointment_id));
    await rows.first().getByText(completed.reason, { exact: false }).waitFor();
    await rows.nth(1).getByText("Chưa có kết quả", { exact: true }).waitFor();
    assert.equal(await rows.nth(1).getByRole("button").count(), 0);
    await rows.first().getByRole("button", { name: "Xem kết quả", exact: true }).click();
    const report = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await report.locator("iframe").waitFor();
    await report.getByText("Kết luận lần khám trước.", { exact: true }).waitFor();
    assert.equal(await report.getByRole("button", { name: "Tạo và lưu PDF" }).count(), 0);
    await page.keyboard.press("Escape");
    await report.waitFor({ state: "hidden" });
    await page.locator(".p-paginator-page").filter({ hasText: /^2$/ }).click();
    await page.locator('[data-completed-appointment-id="missing-result-10"]').waitFor();
    assert.equal(await rows.count(), 1);
    await page.getByRole("tab", { name: "Hồ sơ hiện tại", exact: true }).click();
    await page.getByText(confirmed.reason, { exact: false }).waitFor();
    await page.getByText("Kết luận đã lưu trên server.", { exact: true }).waitFor();
    assert.equal(await page.getByText("Kết luận lần khám trước.", { exact: true }).count(), 0);
    await openProfile(completed.id);
    await page.getByRole("tab", { name: "Hồ sơ hiện tại", exact: true }).click();
    await page.getByText("Kết luận lần khám trước.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("textbox", { name: "Chẩn đoán chính thức" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Lưu chẩn đoán" }).count(), 0);
    assert.equal(f.writes.filter(write => write.path === "/doctor/diagnose" || write.path.endsWith("/upload-pdf")).length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

for (const pdfStatus of ["ready", "missing"]) {
  test(`PDF 409 trong Hồ sơ bệnh nhân cập nhật bản ghi khi PDF mới ${pdfStatus}`, { timeout: 90_000 }, async () => {
    const row = { appointment_id: "previous-visit", doctor_id: "doctor-test", doctor_name: "Bác sĩ kiểm thử",
      record_id: "old-record", scheduled_at: "2026-09-19T01:30:00Z", reason: null };
    const f = await fixture({ profileCompletedAppointments: [row] });
    const { page } = f;
    const freshConclusion = "Kết luận mới đã được lưu (v2).";
    const pdfRequests = [];
    let requestsBeforeRefresh;
    try {
      await page.route("**/medical-records/old-record", route => {
        const version = pdfRequests.length ? "v2" : "v1";
        if (version === "v2") requestsBeforeRefresh ??= pdfRequests.length;
        const status = version === "v1" ? "ready" : pdfStatus;
        const conclusion = version === "v1" ? "Kết luận cũ (v1)." : freshConclusion;
        return route.fulfill({ headers, json: {
          id: row.record_id, patient_id: "patient-test", doctor_id: row.doctor_id, appointment_id: row.appointment_id,
          doctor_diagnosis: conclusion, access_scope: "standard",
          pdf_status: status, pdf_url: status === "ready" ? `/stored/${version}.pdf` : null,
          pdf_source_version: status === "ready" ? version : null,
          report_source: { version, ready: true, snapshot: {
            recordId: row.record_id, appointmentId: row.appointment_id, scheduledAt: row.scheduled_at,
            reportDate: row.scheduled_at, patientInfo: { fullName: "Bệnh nhân kiểm thử" },
            doctorName: row.doctor_name, doctorConclusion: conclusion,
          } },
        } });
      });
      await page.route("**/media/medical-records/old-record/pdf?*", route => {
        const version = new URL(route.request().url()).searchParams.get("source_version");
        pdfRequests.push(version);
        return version === "v2" && pdfStatus === "ready"
          ? route.fulfill({ headers, contentType: "application/pdf", body: "%PDF-1.4\n% v2\n%%EOF" })
          : route.fulfill({ headers, status: 409, json: { detail: "Phiên bản PDF đã thay đổi." } });
      });

      await page.goto(new URL("/doctor/patients/patient-test", baseUrl).href);
      await page.getByRole("button", { name: "Xem kết quả", exact: true }).click();
      const report = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
      await report.getByText(freshConclusion, { exact: true }).waitFor();
      assert.deepEqual([...new Set(pdfRequests.slice(0, requestsBeforeRefresh))], ["v1"]);
      const retry = report.getByRole("button", { name: "Tải lại PDF", exact: true });
      if (pdfStatus === "ready") {
        await report.locator("iframe").waitFor();
        assert.deepEqual([...new Set(pdfRequests.slice(requestsBeforeRefresh))], ["v2"]);
        const requestsBeforeRetry = pdfRequests.length;
        const reloaded = page.waitForResponse(response => response.url().includes("/old-record/pdf?") && response.ok());
        await retry.click();
        assert.equal(new URL((await reloaded).url()).searchParams.get("source_version"), "v2");
        await report.locator("iframe").waitFor();
        assert.deepEqual([...new Set(pdfRequests.slice(requestsBeforeRetry))], ["v2"]);
      } else {
        await report.getByText(/Chưa có PDF hợp lệ cho nội dung hiện tại/).waitFor();
        assert.equal(await retry.count(), 0);
        assert.equal(await report.locator("iframe").count(), 0);
        assert.equal(pdfRequests.length, requestsBeforeRefresh);
      }
      assert.deepEqual(f.errors, []);
    } finally { await f.browser.close(); }
  });
}

test("Hồ sơ hiện tại hiển thị AI đã lưu và bỏ qua mã lịch ngoài hồ sơ", { timeout: 90_000 }, async () => {
  const appointment = { id: "appointment-test", patient_id: "patient-test", doctor_id: "doctor-test",
    status: "confirmed", scheduled_at: "2026-11-10T08:00:00Z" };
  const f = await fixture({ patientAppointments: [appointment, { ...appointment, id: "foreign-visit", patient_id: "other-patient" }] });
  const { page } = f;
  try {
    f.setRecord({ doctor_id: null, doctor_diagnosis: null, prescription: null, source: "dentai" });
    await page.goto(new URL("/doctor/patients/patient-test?appointment_id=appointment-test&tab=current", baseUrl).href);
    await page.getByText("Nhận định AI của ca hiện tại.", { exact: true }).waitFor();
    await page.getByRole("img", { name: "Ảnh AI của ca khám 1" }).waitFor();
    assert.equal(await page.getByText("Kết quả bác sĩ đã lưu", { exact: true }).count(), 0);
    const recordRequests = [];
    page.on("request", request => { if (/\/medical-records\/[^/]+$/.test(new URL(request.url()).pathname)) recordRequests.push(request); });
    for (const query of ["tab=current", "appointment_id=foreign-visit&tab=current"]) {
      await page.goto(new URL(`/doctor/patients/patient-test?${query}`, baseUrl).href);
      await page.getByText("Mở Hồ sơ bệnh nhân từ lịch hẹn cần xem để hiển thị thông tin của ca khám đó.", { exact: true }).waitFor();
      assert.equal(await page.getByText("Nhận định AI của ca hiện tại.", { exact: true }).count(), 0);
    }
    assert.equal(recordRequests.length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Tiêu đề sát cuối trang đi cùng dòng đầu của đoạn dài", async () => {
  const f = await fixture();
  try {
    const result = await f.page.evaluate(async module => {
      const { paginateConsultationReport } = await import(module);
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm";
      const source = document.createElement("article");
      source.style.cssText = "width:210mm;height:297mm;min-height:297mm;box-sizing:border-box;padding:48px;font-size:14px;line-height:24px";
      host.append(source); document.body.append(host);
      const spacer = document.createElement("div");
      spacer.style.height = `${source.clientHeight - 96 - 32}px`;
      const heading = document.createElement("h2");
      heading.dataset.reportHeading = "true";
      heading.style.cssText = "margin:0;font-size:14px;line-height:24px";
      heading.textContent = "KẾT LUẬN CỦA BÁC SĨ";
      const text = document.createElement("p");
      text.dataset.reportText = "true";
      text.style.cssText = "margin:0;white-space:pre-wrap;overflow-wrap:anywhere";
      text.textContent = "Dòng kết luận kiểm thử.\n".repeat(100);
      source.append(spacer, heading, text);
      try {
        const pages = paginateConsultationReport(source);
        return { pages: pages.length, orphan: !!pages[0].lastElementChild.previousElementSibling?.dataset.reportHeading,
          headingPage: pages.findIndex(page => page.querySelector("h2")),
          content: pages.flatMap(page => [...page.querySelectorAll("p")].map(p => p.textContent)).join(""), expected: text.textContent };
      } finally { host.remove(); }
    }, paginatorModule);
    assert.ok(result.pages >= 3);
    assert.equal(result.headingPage, 1);
    assert.equal(result.orphan, false);
    assert.equal(result.content, result.expected);
  } finally { await f.browser.close(); }
});
