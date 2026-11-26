import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { auditCallAccessibility } from "./fixtures/callAccessibility.mjs";
import { fixture, joinCall } from "./fixtures/callScreenFixture.mjs";
const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/call-screen");
test("measure call targets, labels, contrast and keyboard tab semantics", { timeout: 120_000 }, async () => {
  const f = await fixture({ imagesMode: "annotated", historyMode: "many", scribeMode: "locked", reducedMotion: "reduce" }); const { page } = f;
  const report = {};
  try {
    await joinCall(page);
    for (const [width, height] of [[375, 812], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      report[width] = await auditCallAccessibility(page);
    }
    await mkdir(output, { recursive: true }); await writeFile(resolve(output, "accessibility-measurements.json"), JSON.stringify(report, null, 2));
    if (process.env.A11Y_BASELINE !== "1") for (const [width, result] of Object.entries(report)) {
      for (const key of ["smallTargets", "unlabelled", "textFailures", "iconFailures", "boundaryFailures"]) assert.deepEqual(result[key], [], `${width} ${key}: ${JSON.stringify(result[key])}`);
    }
    const tabs = page.getByRole("tab");
    assert.equal(await page.getByRole("tablist").count(), 1);
    const mappings = await tabs.evaluateAll(elements => elements.map(node => ({ id: node.id, selected: node.getAttribute("aria-selected"), tabindex: node.tabIndex, controls: node.getAttribute("aria-controls"), panel: !!document.getElementById(node.getAttribute("aria-controls")), panelRole: document.getElementById(node.getAttribute("aria-controls"))?.getAttribute("role") })));
    assert.equal(mappings.filter(item => item.tabindex === 0).length, 1);
    assert.ok(mappings.every(item => item.panel && item.panelRole === "tabpanel"), JSON.stringify(mappings));
    await tabs.nth(0).focus(); await page.keyboard.press("End"); assert.equal(await tabs.nth(2).evaluate(node => node === document.activeElement), true);
    await page.keyboard.press("Home"); assert.equal(await tabs.nth(0).evaluate(node => node === document.activeElement), true);
    await page.keyboard.press("ArrowRight"); assert.equal(await tabs.nth(1).evaluate(node => node === document.activeElement), true);
    await page.keyboard.press("Enter"); assert.equal(await tabs.nth(1).getAttribute("aria-selected"), "true");
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("highlight, warning, locked, doctor-edit and disabled states retain contrast", { timeout: 90_000 }, async () => {
  const f = await fixture({ scribeMode: "locked", reducedMotion: "reduce" }); const { page, editor } = f;
  try {
    await joinCall(page);
    await page.getByText("Bác sĩ sửa", { exact: true }).waitFor();
    assert.equal(await page.locator('[data-ai-insight-card] [aria-label="Đã khóa"]').count(), 1);
    f.setScribe("partial");
    await page.getByText("Chảy máu lợi khi chải răng.", { exact: true }).waitFor();
    assert.ok(await page.locator("li[data-insight-line-key].bg-primary-soft").count() > 0);
    const highlighted = await auditCallAccessibility(page);
    assert.deepEqual(highlighted.textFailures, []);
    assert.deepEqual(highlighted.iconFailures, []);
    await editor.fill("");
    assert.equal(await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).isDisabled(), true);
    const disabled = await auditCallAccessibility(page);
    assert.deepEqual(disabled.textFailures, []); assert.deepEqual(disabled.boundaryFailures, []);
    await writeFile(resolve(output, "accessibility-states.json"), JSON.stringify({ highlighted, disabled }, null, 2));
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("single-purpose live regions and dialogs retain trap, Escape, focus restore, scroll lock and reduced motion", { timeout: 120_000 }, async () => {
  const f = await fixture({ imagesMode: "annotated", scribeMode: "empty", pendingDraft: "Nháp kiểm tra accessibility.", reducedMotion: "reduce" }); const { page, editor } = f;
  try {
    await joinCall(page);
    assert.equal(await page.locator('[data-ai-line-announcer][aria-live="polite"]').count(), 1);
    assert.equal(await page.locator('[data-conclusion-announcer][aria-live="polite"]').count(), 1);
    assert.equal(await page.locator('.doctor-call-workspace [aria-live="polite"]').count(), 2);
    await page.getByRole("button", { name: "Bỏ bản nháp", exact: true }).click();
    f.setScribe("partial");
    await page.waitForFunction(() => document.querySelector("[data-ai-line-announcer]").textContent === "AI thêm 3 dòng: Triệu chứng, Chẩn đoán sơ bộ");
    const save = page.getByRole("button", { name: "Hoàn tất ca", exact: true });
    await save.click();
    const confirm = page.locator(".p-confirm-dialog"); await confirm.waitFor();
    for (let i = 0; i < 10; i++) { await page.keyboard.press("Tab"); assert.equal(await confirm.evaluate(node => node.contains(document.activeElement)), true); }
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflow === "hidden" || document.body.classList.contains("p-overflow-hidden")), true);
    await page.keyboard.press("Escape"); await confirm.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Hoàn tất ca");
    assert.equal(f.writes.filter(request => request.path === "/doctor/diagnose").length, 0);
    await page.getByRole("tab", { name: "Hồ sơ tư vấn online", exact: true }).click();
    await page.getByRole("button", { name: "Mở ảnh răng 1", exact: true }).click();
    const viewer = page.getByRole("dialog", { name: "Ảnh răng", exact: true }); await viewer.waitFor();
    for (let i = 0; i < 12; i++) { await page.keyboard.press("Tab"); assert.equal(await viewer.evaluate(node => node.contains(document.activeElement)), true); }
    const modalAudit = await auditCallAccessibility(page);
    assert.deepEqual(modalAudit.smallTargets, []); assert.deepEqual(modalAudit.textFailures, []); assert.deepEqual(modalAudit.boundaryFailures, []);
    await page.keyboard.press("Escape"); await viewer.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Mở ảnh răng 1");
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "Thu nhỏ video", exact: true }).click();
    assert.equal(await page.locator(".call-video-frame").evaluate(node => getComputedStyle(node).transitionDuration), "0s");
    await page.getByRole("button", { name: "Mở kết luận", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Kết luận của bác sĩ", exact: true });
    assert.equal(await sheet.evaluate(node => getComputedStyle(node).animationName), "none");
    await editor.fill("Nội dung kiểm tra một thông báo lưu.");
    await save.click(); await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
    await page.waitForURL('**/appointments?tab=completed&page=1');
    await page.getByText('Đã hoàn tất ca khám và lưu PDF', { exact: true }).waitFor();
    assert.equal(f.writes.filter(request => request.path === "/doctor/diagnose").length, 1);
    await writeFile(resolve(output, "accessibility-dialogs.json"), JSON.stringify({ aiRegions: 1, saveDraftRegions: 1, duplicateSaveToast: false, confirmTrapEscapeRestore: true, viewerTrapEscapeRestore: true, sheetTrap: true, scrollLock: true, reducedMotion: true }, null, 2));
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
