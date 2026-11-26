import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixture, joinCall, serverConclusion } from "./fixtures/callScreenFixture.mjs";
const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/call-screen");
const rows = [];
const names = { patient: "Thẻ bệnh nhân", ai: "AI hỗ trợ tư vấn online", records: "Hồ sơ", images: "Ảnh răng", viewer: "Viewer / so sánh", conclusion: "Kết luận", a4: "Lưu phiếu tư vấn" };
const prescription = "Lời dặn đã lưu của ca hiện tại.";
const currentReportPath = "/api/v1/medical-records/current-record";
async function saveTable() {
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, "state-audit.json"), JSON.stringify(rows, null, 2));
  const lines = ["# Doctor call screen — state audit", "", "Dữ liệu kiểm thử; mỗi ô có screenshot 375px và 1280px. Viewer rỗng: không mở modal, giữ hướng dẫn ở tab ảnh.", "", "| Khu vực | Trạng thái | 375px | 1280px | Kết quả | Ghi chú |", "|---|---|---|---|---|---|"];
  for (const row of rows) lines.push(`| ${names[row.area]} | ${row.state} | [Ảnh](${row.files?.[0]?.replaceAll("\\", "/") || ""}) | [Ảnh](${row.files?.[1]?.replaceAll("\\", "/") || ""}) | ${row.result} | ${row.note || ""} |`);
  await writeFile(resolve(output, "state-audit.md"), lines.join("\n") + "\n");
}
for (const area of Object.keys(names)) for (const state of ["loading", "empty", "error", "data"]) {
  test(`state audit ${area} ${state}`, { timeout: 90_000 }, async () => {
    const options = { imagesMode: "annotated", historyMode: "many", scribeMode: "partial", reducedMotion: "reduce" };
    if (area === "patient") Object.assign(options, state === "loading" ? { holdPatient: true } : state === "empty" ? { noPatient: true } : state === "error" ? { patientError: true } : {});
    if (area === "ai") Object.assign(options, state === "loading" ? { holdScribe: true } : state === "empty" ? { scribeMode: "empty", emptyTranscript: true } : state === "error" ? { scribeError: true } : {});
    if (area === "records") Object.assign(options, state === "loading" ? { holdRecords: true } : state === "empty" ? { historyMode: "first" } : state === "error" ? { recordError: true } : {});
    if (area === "images") Object.assign(options, state === "loading" ? { holdContext: true } : state === "empty" ? { imagesMode: "empty" } : state === "error" ? { imagesMode: "error" } : {});
    if (area === "viewer") Object.assign(options, state === "loading" ? { holdMedia: true } : state === "empty" ? { imagesMode: "empty", historyMode: "first" } : state === "error" ? { holdMedia: true, imageFailure: true } : {});
    if (area === "conclusion") Object.assign(options, state === "loading" ? { holdRecords: true } : state === "error" ? { failSave: true } : {});
    if (["conclusion", "a4"].includes(area) && state === "empty") {
      Object.assign(options, { noRecords: true, imagesMode: "empty", scribeMode: "empty", emptyTranscript: true });
    }
    if (area === "a4" && state !== "empty") {
      Object.assign(options, { prescription, holdRecordDetail: state === "loading", recordDetailError: state === "error" });
    }
    const f = await fixture(options); const { page, editor } = f;
    const row = { area, state, result: "FAIL", files: [] };
    try {
      await joinCall(page);
      if (area === "records") await page.getByRole("tab", { name: /^Hồ sơ cũ/ }).click();
      if (["patient", "images", "viewer"].includes(area)) await page.getByRole("tab", { name: "Hồ sơ tư vấn online", exact: true }).click();
      if (area === "conclusion" && state === "error") {
        await editor.fill("Kết luận kiểm thử trạng thái lỗi."); await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
        await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click(); await page.getByRole("alert").filter({ hasText: "Chưa xác nhận được kết quả lưu" }).waitFor();
      }
      if (area === "viewer" && state !== "empty") {
        await page.locator("[data-tooth-thumbnail]").first().waitFor();
        if (state === "data") await page.getByRole("button", { name: "So sánh với lần trước", exact: true }).click();
        else await page.getByRole("button", { name: "Mở ảnh răng 1", exact: true }).click();
        if (state === "error") f.releaseMedia();
      }
      let pdfResponse;
      if (area === "a4") {
        if (state !== "empty") await page.waitForFunction(expected =>
          [...document.querySelectorAll(".conclusion-panel textarea")].some(field => field.value === expected), serverConclusion);
        if (state === "data") {
          const record = f.getRecord();
          const version = record.report_source.version;
          f.setRecord({ pdf_status: "ready", pdf_url: "/stored/current.pdf", pdf_source_version: version });
          pdfResponse = page.waitForResponse(response => {
            const url = new URL(response.url());
            return response.ok() && url.pathname === `/api/v1/media/medical-records/${record.id}/pdf`
              && url.searchParams.get("source_version") === version;
          });
          void pdfResponse.catch(() => {});
        }
        await page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).click();
      }
      const target = area === "patient" ? page.locator("[data-patient-card]") : area === "ai" ? page.locator("[data-ai-insight-card]") : area === "records" ? page.getByRole("region", { name: "Hồ sơ cũ", exact: true }) : area === "images" || (area === "viewer" && state === "empty") ? page.locator("[data-tooth-images-panel]") : area === "viewer" ? page.locator(".image-viewer") : area === "conclusion" ? page.locator(".conclusion-panel") : page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
      async function validate() {
        if (area === "patient") {
          await page.getByRole("region", { name: "Tóm tắt lịch khám", exact: true })
            .getByText("15:00 – 15:30 (GMT+7)", { exact: true }).waitFor();
          if (state === "loading") await target.locator('[aria-busy="true"], [role="status"]').first().waitFor();
          if (state === "empty") await target.getByText("Chưa có thông tin bệnh nhân. Kiểm tra lại lịch hẹn.", { exact: true }).waitFor();
          if (state === "error") {
            await target.getByRole("button", { name: "Thử lại thông tin bệnh nhân", exact: true }).waitFor();
            await page.getByRole("button", { name: "Mở ảnh răng 1", exact: true }).waitFor();
          }
          if (state === "data") await target.getByRole("button", { name: /Bệnh nhân kiểm thử/ }).waitFor();
        } else if (area === "ai") {
          if (state === "loading") await target.getByRole("status", { name: "Đang tải bản nháp AI", exact: true }).waitFor();
          if (state === "empty") { await target.getByText("AI đang lắng nghe…", { exact: true }).waitFor(); assert.equal(await target.getByText("Chưa có gợi ý", { exact: true }).count(), 6); }
          if (state === "error") await target.getByRole("button", { name: "Tải lại bản nháp", exact: true }).waitFor();
          if (state === "data") await target.getByRole("heading", { name: "AI tóm tắt 3 dòng", exact: true }).waitFor();
        } else if (area === "records") {
          if (state === "loading") await target.getByRole("status", { name: "Đang tải lịch khám cũ", exact: true }).waitFor();
          if (state === "empty") await target.getByText("Chưa có lịch khám cũ đã hoàn thành.", { exact: true }).waitFor();
          if (state === "error") await target.getByRole("button", { name: "Thử lại lịch khám cũ", exact: true }).waitFor();
          if (state === "data") await target.locator('[data-history-appointment-id="previous-visit"]').waitFor();
        } else if (area === "images" || (area === "viewer" && state === "empty")) {
          if (state === "loading") await target.getByRole("status", { name: "Đang tải ảnh răng", exact: true }).first().waitFor();
          if (state === "empty") { await target.getByText("Chưa có ảnh răng cho ca này", { exact: true }).waitFor(); if (area === "viewer") assert.equal(await page.getByRole("dialog").count(), 0); }
          if (state === "error") await target.getByRole("button", { name: "Thử lại ảnh răng", exact: true }).waitFor();
          if (state === "data") await page.waitForFunction(() => document.querySelectorAll('[data-tooth-thumbnail] img').length === 4);
        } else if (area === "viewer") {
          if (state === "loading") await target.getByRole("status", { name: "Đang tải ảnh răng", exact: true }).first().waitFor();
          if (state === "error") await target.getByRole("button", { name: "Thử lại Hiện tại", exact: true }).waitFor();
          if (state === "data") await target.getByRole("img", { name: "Hồ sơ 20/09/2026", exact: true }).waitFor();
        } else if (area === "conclusion") {
          if (state === "loading") await target.getByLabel("Đang tải nội dung kết luận", { exact: true }).waitFor();
          if (state === "empty") { assert.equal(await editor.inputValue(), ""); assert.equal(await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).isDisabled(), true); }
          if (state === "error") await target.getByRole("alert").filter({ hasText: "Chưa xác nhận được kết quả lưu" }).waitFor();
          if (state === "data") assert.equal(await editor.inputValue(), serverConclusion);
        } else {
          if (state === "loading") await target.getByLabel("Đang tải phiếu tư vấn", { exact: true }).waitFor();
          if (state === "error") {
            await target.getByText("Không tải được nguồn phiếu. Vui lòng thử lại.", { exact: true }).waitFor();
            await target.getByRole("button", { name: "Thử lại phiếu tư vấn", exact: true }).waitFor();
          }
          if (state === "empty") {
            await target.getByText("Bệnh nhân kiểm thử", { exact: false }).waitFor();
            assert.equal(await target.getByRole("heading", { name: "KẾT LUẬN CỦA BÁC SĨ", exact: true }).count(), 0);
            assert.equal(await target.getByRole("button", { name: "In tờ A4", exact: true }).isDisabled(), true);
            assert.equal(await target.getByRole("button", { name: "Tạo và lưu PDF", exact: true }).count(), 0);
          }
          if (state === "data") {
            await target.getByText(serverConclusion, { exact: true }).waitFor();
            await target.getByText(prescription, { exact: true }).waitFor();
            await target.locator('iframe[title="Phiếu tư vấn A4"]').waitFor();
            const response = await pdfResponse;
            const { authorization } = await response.request().allHeaders();
            assert.match(authorization ?? "", /^Bearer \S+$/);
          }
        }
      }
      for (const [width, height] of [[375, 812], [1280, 900]]) {
        await page.setViewportSize({ width, height });
        if (area === "conclusion" && width < 768) await page.getByRole("button", { name: "Mở kết luận", exact: true }).click();
        await validate();
        if (area === "patient") await target.scrollIntoViewIfNeeded();
        if (area === "a4" && state === "data") await target.getByText(serverConclusion, { exact: true }).scrollIntoViewIfNeeded();
        const modal = page.locator('.p-dialog:visible, .conclusion-panel [role="dialog"]');
        for (const element of await modal.elementHandles()) await page.waitForFunction(node => getComputedStyle(node).opacity === "1" && !node.classList.contains("p-dialog-enter-active"), element);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        const file = resolve(output, `state-${area}-${state}-${width}.png`); await page.screenshot({ path: file }); row.files.push(file);
      }
      if (state === "error") {
        if (area === "patient") { f.recoverPatient(); await target.getByRole("button", { name: "Thử lại thông tin bệnh nhân", exact: true }).click(); await target.getByText("Bệnh nhân kiểm thử", { exact: true }).waitFor(); }
        if (area === "records") { f.recoverRecords(); await target.getByRole("button", { name: "Thử lại lịch khám cũ", exact: true }).click(); await target.locator('[data-history-appointment-id="previous-visit"]').waitFor(); }
        if (area === "images") { f.recoverContext(); await target.getByRole("button", { name: "Thử lại ảnh răng", exact: true }).click(); await target.locator('[data-tooth-thumbnail]').first().waitFor(); }
        if (area === "viewer") { f.recoverImages(); await target.getByRole("button", { name: "Thử lại Hiện tại", exact: true }).click(); await target.getByRole("img", { name: "Hiện tại", exact: true }).waitFor(); }
        if (area === "ai") { f.setScribeError(false); await target.getByRole("button", { name: "Tải lại bản nháp", exact: true }).click(); await target.getByRole("heading", { name: "AI tóm tắt 3 dòng", exact: true }).waitFor(); }
        if (area === "conclusion") { f.allowSave(); await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click(); await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click(); await page.waitForURL("**/appointments?tab=completed&page=1"); }
      }
      if (area === "a4") {
        if (state === "loading") f.releaseRecordDetail();
        if (state === "error") {
          f.recoverRecordDetail();
          const [response] = await Promise.all([
            page.waitForResponse(response => new URL(response.url()).pathname === currentReportPath && response.ok()),
            target.getByRole("button", { name: "Thử lại phiếu tư vấn", exact: true }).click(),
          ]);
          assert.equal((await response.json()).id, f.getRecord().id);
        }
        if (state === "loading" || state === "error") {
          await target.getByText(serverConclusion, { exact: true }).waitFor();
          await target.getByText(prescription, { exact: true }).waitFor();
        }
        await target.getByRole("button", { name: "Đóng", exact: true }).press("Escape");
        await target.waitFor({ state: "hidden" });
        assert.equal(f.writes.filter(write => write.path.endsWith("/upload-pdf")).length, 0);
      }
      assert.deepEqual(f.errors, []); row.result = "PASS";
      if (area === "viewer" && state === "empty") row.note = "Không mở modal khi không có ảnh; hướng dẫn ở tab ảnh.";
    } catch (error) { row.note = error.message; throw error; }
    finally { rows.push(row); await saveTable(); f.releaseAll(); await f.browser.close(); }
  });
}
