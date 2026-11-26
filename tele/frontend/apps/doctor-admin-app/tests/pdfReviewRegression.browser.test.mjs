import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { fixture, baseUrl, joinCall } from "./fixtures/callScreenFixture.mjs";

const moduleUrl = "/@fs/" + fileURLToPath(new URL("../../../packages/ui/src/consultationReport.ts", import.meta.url)).replaceAll("\\", "/");
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const completedAppointment = {
  id: "appointment-test", doctor_id: "doctor-test", patient_id: "patient-test",
  doctor_name: "Bác sĩ kiểm thử", patient_name: "Bệnh nhân kiểm thử",
  status: "completed", scheduled_at: "2026-11-10T08:00:00Z", duration_minutes: 30,
};

test("Unbroken conclusion splits with a heading and preserves every character", async () => {
  const f = await fixture();
  try {
    const result = await f.page.evaluate(async module => {
      const { paginateConsultationReport } = await import(module);
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;left:-10000px;top:0";
      host.innerHTML = '<article style="width:210mm;min-height:297mm;box-sizing:border-box;padding:48px;font-size:14px;line-height:24px"><h2 data-report-heading="true">Kết luận</h2><p data-report-text="true" style="margin:0;overflow-wrap:anywhere"></p></article>';
      document.body.append(host);
      const original = "KếtLuậnKhôngCóKhoảngTrắng".repeat(450);
      host.querySelector("p").textContent = original;
      try {
        const pages = paginateConsultationReport(host.firstElementChild);
        return { count: pages.length, text: pages.flatMap(p => [...p.querySelectorAll("p")].map(n => n.textContent)).join(""), original,
          fits: pages.every(p => [...p.querySelectorAll("p")].every(n => n.getBoundingClientRect().bottom <= p.getBoundingClientRect().bottom - 48 + 1)),
          heading: pages[0].querySelector("h2")?.textContent };
      } finally { host.remove(); }
    }, moduleUrl);
    assert.ok(result.count > 1);
    assert.equal(result.text, result.original);
    assert.equal(result.fits, true);
    assert.equal(result.heading, "Kết luận");
  } finally { await f.browser.close(); }
});

for (const stage of ["initial read", "upload", "reconciliation read"]) {
  test(`Pending PDF ${stage} cannot hold completion or a later retry`, { timeout: 90000 }, async () => {
    const f = await fixture();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let stalled = false;
    try {
      await joinCall(f.page);
      // Accelerate only the PDF operation deadline, not navigation/clinical timers.
      await f.page.evaluate(() => {
        const original = window.setTimeout.bind(window);
        window.setTimeout = (fn, ms, ...args) => original(fn, ms === 90_000 ? 6000 : ms, ...args);
      });
      await f.page.route("**/medical-records/current-record", async route => {
        if (route.request().method() !== "GET") return route.fallback();
        if (stage === "initial read" || stage === "reconciliation read" && stalled) {
          stalled = true; await gate;
          return route.fulfill({ headers, json: f.getRecord() }).catch(() => {});
        }
        return route.fallback();
      });
      if (stage !== "initial read") await f.page.route("**/medical-records/current-record/upload-pdf", async route => {
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        stalled = true;
        if (stage === "reconciliation read") return route.fulfill({ status: 504, headers, json: { detail: "Uncertain upload" } });
        await gate;
        return route.fulfill({ headers, json: f.getRecord() }).catch(() => {});
      });
      await f.editor.fill("Kết luận đã xác nhận - kiểm thử request PDF treo.");
      await f.page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
      await f.page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
      await f.page.waitForURL("**/appointments?tab=completed&page=1");
      assert.equal(stalled, true);
      assert.equal(f.writes.filter(w => w.path === "/doctor/diagnose").length, 1);
      assert.equal(f.writes.filter(w => w.path === "/video/end").length, 1);
      await f.page.getByText("Đã lưu kết luận, PDF chưa lưu", { exact: true }).waitFor();
      assert.equal(await f.page.locator("[data-report-export]").count(), 0);
      release();
      await f.page.unroute("**/medical-records/current-record");
      await f.page.unroute("**/medical-records/current-record/upload-pdf");
      await f.page.goto(new URL("/medical-records/current-record", baseUrl).href);
      await f.page.getByRole("button", { name: "Tạo phiếu tư vấn A4", exact: true }).click();
      await f.page.getByRole("button", { name: "Tạo và lưu PDF", exact: true }).click();
      await f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true }).waitFor({ state: "hidden" });
      assert.equal(f.getRecord().pdf_status, "ready");
      assert.equal(f.writes.filter(w => w.path === "/doctor/diagnose").length, 1);
      assert.equal(f.writes.filter(w => w.path === "/video/end").length, 1);
      assert.deepEqual(f.errors, []);
    } finally { release(); await f.browser.close(); }
  });
}

for (const entry of ["call", "schedule"]) {
  for (const outcome of ["saved", "failed"]) {
    test(`Manual PDF ${entry} unlocks after ${outcome} while refresh stalls`, { timeout: 45000 }, async () => {
      const f = await fixture({ appointments: [completedAppointment] });
      let release;
      let refreshStarted;
      const gate = new Promise(resolve => { release = resolve; });
      const refreshing = new Promise(resolve => { refreshStarted = resolve; });
      let posted = false;
      let checkedAfterUpload = false;
      const detail = "**/medical-records/current-record";
      const lookup = "**/medical-records/by-patient/*";
      const upload = "**/medical-records/current-record/upload-pdf";
      try {
        if (entry === "schedule") await f.page.goto(new URL("/appointments?tab=completed", baseUrl).href);
        const open = () => f.page.getByRole("button", { name: entry === "call" ? "Lưu phiếu tư vấn" : "Bệnh án", exact: true }).click();
        await open();
        const dialog = f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
        const save = dialog.getByRole("button", { name: "Tạo và lưu PDF", exact: true });
        const waitForRelease = async route => {
          refreshStarted();
          await gate;
          await route.fallback().catch(() => {});
        };
        await f.page.route(detail, route => {
          if (!posted || route.request().method() !== "GET") return route.fallback();
          if (!checkedAfterUpload) {
            checkedAfterUpload = true;
            return route.fallback();
          }
          return waitForRelease(route);
        });
        if (entry === "schedule" && outcome === "saved") {
          await f.page.route(lookup, route => posted && route.request().method() === "GET" ? waitForRelease(route) : route.fallback());
        }
        await f.page.route(upload, route => {
          if (route.request().method() !== "POST") return route.fallback();
          posted = true;
          return outcome === "saved" ? route.fallback() : route.fulfill({ status: 503, headers, json: { detail: "PDF lỗi kiểm thử." } });
        });
        await save.click();
        if (outcome === "saved") await dialog.locator("iframe").waitFor();
        else await dialog.getByText("PDF lỗi kiểm thử.", { exact: true }).waitFor();
        await refreshing;
        assert.equal(await dialog.getByRole("button", { name: "Đóng", exact: true }).isDisabled(), false);
        if (outcome === "failed") assert.equal(await save.isDisabled(), false);
        if (entry === "call") await f.page.keyboard.press("Escape");
        else await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
        await dialog.waitFor({ state: "hidden" });
        release();
        await f.page.unroute(detail);
        await f.page.unroute(lookup);
        await f.page.unroute(upload);
        if (outcome === "failed") {
          await open();
          await save.click();
          await dialog.locator("iframe").waitFor();
        }
        assert.equal(f.getRecord().pdf_status, "ready");
        assert.equal(f.writes.filter(w => w.path === "/doctor/diagnose").length, 0);
      } finally { release(); await f.browser.close(); }
    });
  }
}

test("Completing the call does not wait for the appointment cache refresh", { timeout: 45000 }, async () => {
  const f = await fixture();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    await joinCall(f.page);
    let stalled = false;
    await f.page.route("**/appointments/appointment-test", async route => {
      if (route.request().method() === "GET" && f.writes.some(w => w.path === "/video/end")) {
        stalled = true;
        await gate;
      }
      await route.fallback().catch(() => {});
    });
    await f.editor.fill("Kết luận thử nghiệm khi cache lịch hẹn bị treo.");
    await f.page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
    await f.page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
    await f.page.waitForURL("**/appointments?tab=completed&page=1");
    assert.equal(stalled, true);
    assert.equal(f.getRecord().pdf_status, "ready");
    assert.equal(f.writes.filter(w => w.path === "/video/end").length, 1);
  } finally { release(); await f.browser.close(); }
});

test("Doctor schedule keeps saved clinical text with the PDF", async () => {
  const f = await fixture({ appointments: [completedAppointment] });
  try {
    const record = f.getRecord();
    record.report_source.snapshot.prescription = "Lời dặn đã lưu cùng phiếu tư vấn.";
    f.setRecord({ ...record, pdf_status: "ready", pdf_url: "/stored/current.pdf", pdf_source_version: record.report_source.version });
    await f.page.goto(new URL("/appointments?tab=completed", baseUrl).href);
    await f.page.getByRole("button", { name: "Bệnh án", exact: true }).click();
    const dialog = f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await dialog.locator("iframe").waitFor();
    const savedText = dialog.getByRole("region", { name: "Kết quả khám đã lưu", exact: true });
    await savedText.getByText(record.report_source.snapshot.doctorConclusion, { exact: true }).waitFor();
    await savedText.getByText(record.report_source.snapshot.prescription, { exact: true }).waitFor();
  } finally { await f.browser.close(); }
});

test("Doctor schedule shows saved clinical text only for the matching appointment", async () => {
  const f = await fixture({ appointments: [completedAppointment] });
  try {
    const record = f.getRecord();
    record.report_source.snapshot.prescription = "Lời dặn của lịch hiện tại.";
    record.report_source.ready = false;
    record.report_source.error = "Thiếu hoặc trùng ảnh AI.";
    f.setRecord(record);
    await f.page.goto(new URL("/appointments?tab=completed", baseUrl).href);
    await f.page.getByRole("button", { name: "Bệnh án", exact: true }).click();
    const dialog = f.page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await dialog.getByText(record.report_source.error, { exact: true }).waitFor();
    await dialog.getByText(record.doctor_diagnosis, { exact: true }).waitFor();
    await dialog.getByText(record.report_source.snapshot.prescription, { exact: true }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Tạo và lưu PDF" }).isDisabled(), true);
    await f.page.route("**/medical-records/current-record", route => route.request().method() === "GET"
      ? route.fulfill({ headers, json: { ...record, appointment_id: "different-appointment" } })
      : route.fallback());
    await dialog.getByRole("button", { name: "Thử lại phiếu tư vấn", exact: true }).click();
    await dialog.getByText(/Bệnh án không thuộc lịch hẹn hiện tại/).waitFor();
    assert.equal(await dialog.getByText(record.doctor_diagnosis, { exact: true }).count(), 0);
  } finally { await f.browser.close(); }
});
