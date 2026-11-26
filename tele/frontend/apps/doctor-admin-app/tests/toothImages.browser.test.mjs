import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixture, joinCall, serverConclusion } from "./fixtures/callScreenFixture.mjs";

const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/call-screen");
const evidence = {};
async function record(key, value) {
  evidence[key] = value;
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, "phase4-evidence.json"), JSON.stringify(evidence, null, 2));
}
const imagesTab = page => page.getByRole("tab", { name: "Hồ sơ tư vấn online", exact: true });
const save = page => page.getByRole("button", { name: "Hoàn tất ca", exact: true });
async function settled(page, dialog) {
  await page.waitForFunction(element => getComputedStyle(element).opacity === "1" && !element.classList.contains("p-dialog-enter-active"), await dialog.elementHandle());
  await dialog.locator("img").evaluateAll(images => Promise.all(images.map(image => image.decode().catch(() => {}))));
}
async function ready(page) {
  await imagesTab(page).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-tooth-thumbnail] img').length === 4 && [...document.querySelectorAll('[data-tooth-thumbnail] img')].every(image => image.naturalWidth > 0));
}
async function frame(page, nodes, modal = false) {
  const result = await page.evaluate(({ nodes, modal }) => {
    const videos = [...document.querySelectorAll("video")];
    const save = document.querySelector('button[aria-label="Hoàn tất ca"]');
    const rect = save.getBoundingClientRect();
    const dialog = document.querySelector('[role="dialog"]');
    return { noHorizontalScroll: document.documentElement.scrollWidth <= innerWidth, noPageScroll: document.documentElement.scrollHeight <= innerHeight,
      continuity: videos.every((video, index) => video === nodes[index] && video.srcObject === window.__imageStreams[index] && video.srcObject.getVideoTracks().every(track => track.readyState === "live")),
      conclusionOutsideScroll: !save.closest(".doctor-call-tab-scroll"), saveWithinViewport: rect.bottom <= innerHeight && rect.top >= 0,
      modalFits: !modal || (dialog.getBoundingClientRect().width <= innerWidth && dialog.getBoundingClientRect().height <= innerHeight + 1) };
  }, { nodes, modal });
  assert.ok(Object.values(result).every(Boolean), JSON.stringify(result));
  return result;
}

test("current record, grid/viewer/compare at 375/768/1280 with stable video", { timeout: 120_000 }, async () => {
  const f = await fixture({ historyMode: "many", imagesMode: "annotated" });
  const { page, editor } = f;
  try {
    await joinCall(page);
    await ready(page);
    const nodes = await page.locator("video").elementHandles();
    await page.evaluate(() => { window.__imageStreams = [...document.querySelectorAll("video")].map(video => video.srcObject); });
    assert.equal(await imagesTab(page).innerText(), "Hồ sơ tư vấn online");
    assert.equal(await page.getByText("Độ tin cậy tổng thể: 87%", { exact: true }).count(), 1);
    assert.equal(await page.getByText("Phân tích lúc 27/10/2026 14:05", { exact: true }).count(), 4);
    assert.equal(await page.getByText("1 phát hiện", { exact: true }).count(), 3);
    const snapshots = [];
    for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      await page.getByRole("region", { name: "Hồ sơ tư vấn online", exact: true }).evaluate(element => { element.scrollTop = 0; });
      await page.screenshot({ path: resolve(output, `current-record-${width}.png`), animations: "disabled" });
      await page.locator("[data-tooth-thumbnail]").first().scrollIntoViewIfNeeded();
      const columns = await page.getByLabel("Ảnh răng của ca hiện tại", { exact: true }).evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length);
      assert.equal(columns, width >= 1280 ? 3 : 2);
      await page.screenshot({ path: resolve(output, `images-grid-${width}.png`) });
      snapshots.push({ width, mode: "grid", ...(await frame(page, nodes)) });
      const opener = page.getByRole("button", { name: "Mở ảnh răng 1", exact: true });
      await opener.click();
      const dialog = page.getByRole("dialog", { name: "Ảnh răng", exact: true });
      await dialog.waitFor();
      await dialog.getByRole("img", { name: "Hiện tại", exact: true }).waitFor();
      await dialog.getByText("Răng FDI 11", { exact: true }).waitFor();
      await dialog.getByText("MGI 0", { exact: true }).waitFor();
      await dialog.getByText("Khớp 83%", { exact: true }).waitFor();
      assert.equal(await dialog.getByRole("button", { name: /overlay|lớp AI/i }).count(), 0);
      await settled(page, dialog);
      if (width < 768) {
        const rect = await dialog.boundingBox();
        assert.ok(Math.abs(rect.width - width) <= 1 && Math.abs(rect.height - height) <= 1, JSON.stringify(rect));
      }
      await page.screenshot({ path: resolve(output, `images-viewer-${width}.png`) });
      snapshots.push({ width, mode: "viewer", ...(await frame(page, nodes, true)) });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Mở ảnh răng 1");
      await page.getByRole("button", { name: "So sánh với lần trước", exact: true }).click();
      const comparison = page.getByRole("dialog", { name: "So sánh ảnh răng", exact: true });
      await comparison.waitFor();
      await comparison.getByRole("img", { name: "Hồ sơ 20/09/2026", exact: true }).waitFor();
      const panes = await comparison.locator(".image-viewer-pane").evaluateAll(elements => elements.map(element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y }; }));
      assert.equal(panes.length, 2);
      assert.ok(width < 768 ? panes[1].y > panes[0].y : panes[1].x > panes[0].x, JSON.stringify(panes));
      await settled(page, comparison);
      await page.screenshot({ path: resolve(output, `images-compare-${width}.png`) });
      if (width < 768) {
        await comparison.locator(".image-viewer-body").evaluate(element => { element.scrollTop = element.scrollHeight; });
        await page.screenshot({ path: resolve(output, `images-compare-${width}-scrolled.png`) });
      }
      snapshots.push({ width, mode: "compare", ...(await frame(page, nodes, true)) });
      await page.keyboard.press("Escape");
      await comparison.waitFor({ state: "hidden" });
      assert.equal(await save(page).isEnabled(), true);
      assert.equal(await editor.inputValue(), serverConclusion);
    }
    const media = f.reads.filter(request => request.path.startsWith("/media/") && !request.path.endsWith("/pdf"));
    assert.ok(media.length > 4 && media.every(request => request.headers.authorization === "Bearer test-token"));
    assert.equal(f.reads.filter(request => request.path.endsWith("/clinical-context")).length, 1);
    assert.equal(f.writes.filter(request => request.path === "/doctor/diagnose").length, 0);
    assert.deepEqual(f.errors, []);
    await record("screenshots", snapshots);
    await record("authorizedAccess", { protectedImagesUseExistingBearerMechanism: true, noNewClinicalContextRequestsOnTabsOrResize: true });
  } finally { await f.browser.close(); }
});

test("viewer zoom buttons, wheel, keyboard, drag, pinch, focus trap and reset", { timeout: 90_000 }, async () => {
  const f = await fixture({ historyMode: "many", imagesMode: "annotated" });
  const { page } = f;
  try {
    await joinCall(page);
    await ready(page);
    await page.getByRole("button", { name: "Mở ảnh răng 1", exact: true }).click();
    const dialog = page.getByRole("dialog");
    const stage = dialog.locator('[data-image-viewport="current:0"]');
    const scale = async () => Number(await stage.getAttribute("data-scale"));
    await dialog.getByRole("button", { name: "Phóng to Hiện tại", exact: true }).click();
    assert.equal(await scale(), 1.25);
    await stage.focus();
    await page.keyboard.press("+");
    assert.equal(await scale(), 1.5625);
    await page.keyboard.press("-");
    assert.equal(await scale(), 1.25);
    await stage.hover();
    await page.mouse.wheel(0, -120);
    await page.waitForFunction(() => Number(document.querySelector('[data-image-viewport="current:0"]').dataset.scale) > 1.25);
    const box = await stage.boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 48, cy + 32, { steps: 4 }); await page.mouse.up();
    assert.ok(Number(await stage.getAttribute("data-pan-x")) > 0);
    await dialog.getByRole("button", { name: "Đặt lại Hiện tại", exact: true }).click();
    assert.equal(await scale(), 1);
    assert.equal(Number(await stage.getAttribute("data-pan-x")), 0);
    const cdp = await f.context.newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx - 30, y: cy, id: 1 }, { x: cx + 30, y: cy, id: 2 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: cx - 60, y: cy, id: 1 }, { x: cx + 60, y: cy, id: 2 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForFunction(() => Number(document.querySelector('[data-image-viewport="current:0"]').dataset.scale) >= 1.9);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    for (let index = 0; index < 18; index++) { await page.keyboard.press("Tab"); assert.equal(await dialog.evaluate(element => element.contains(document.activeElement)), true); }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Mở ảnh răng 1");
    assert.deepEqual(f.errors, []);
    await record("viewerInteractions", { buttons: true, keyboard: true, wheel: true, drag: true, twoFingerPinch: true, reset: true, focusTrap: true, escapeAndFocusRestore: true });
  } finally { await f.browser.close(); }
});

test("comparison record/image choices and history image buttons never bind the conclusion to history", { timeout: 90_000 }, async () => {
  const f = await fixture({ historyMode: "many", imagesMode: "annotated" });
  const { page, editor } = f;
  try {
    await joinCall(page); await ready(page);
    await page.getByRole("button", { name: "So sánh với lần trước", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Chọn ảnh hồ sơ trước", exact: true }).click();
    await page.getByRole("option", { name: "Ảnh 2", exact: true }).click();
    await dialog.locator('[data-image-viewport="old:old-record:1"]').waitFor();
    await dialog.getByRole("button", { name: "Chọn hồ sơ so sánh", exact: true }).click();
    const recordOptions = page.getByRole("listbox").filter({ has: page.getByRole("option", { name: "Hồ sơ 10/03/2026", exact: true }) });
    await recordOptions.waitFor();
    assert.deepEqual(await recordOptions.getByRole("option").allTextContents(), [
      "Hồ sơ 20/09/2026", "Hồ sơ 01/08/2026", "Hồ sơ 01/07/2026", "Hồ sơ 10/03/2026", "Hồ sơ 10/02/2026",
    ]);
    await recordOptions.getByRole("option", { name: "Hồ sơ 10/03/2026", exact: true }).click();
    await dialog.locator('[data-image-viewport="old:older-record-3:0"]').waitFor();
    await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" });
    const historyOpener = page.getByRole("button", { name: "Xem ảnh lần trước", exact: true });
    await historyOpener.click();
    const oldViewer = page.getByRole("dialog", { name: "Ảnh răng", exact: true });
    await oldViewer.getByRole("button", { name: "Chọn hồ sơ trước", exact: true }).click();
    await page.getByRole("option", { name: "Hồ sơ 20/09/2026", exact: true }).click();
    await oldViewer.locator('[data-image-viewport="old:old-record:0"] img').waitFor();
    assert.equal(await oldViewer.locator(".image-viewer-pane").count(), 1);
    await oldViewer.getByRole("button", { name: "Chọn ảnh hồ sơ trước", exact: true }).click();
    await page.getByRole("option", { name: "Ảnh 2", exact: true }).click();
    await oldViewer.locator('[data-image-viewport="old:old-record:1"] img').waitFor();
    await settled(page, oldViewer);
    await page.screenshot({ path: resolve(output, "old-record-image-viewer.png") });
    await page.keyboard.press("Escape");
    await oldViewer.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Xem ảnh lần trước");
    assert.equal(await imagesTab(page).getAttribute("aria-selected"), "true");
    assert.equal(await editor.inputValue(), serverConclusion);
    assert.equal(await save(page).isEnabled(), true);
    assert.equal(f.reads.filter(request => /^\/medical-records\/[^/]+$/.test(request.path)).length, 0);
    assert.equal(f.writes.filter(request => request.path === "/doctor/diagnose").length, 0);
    assert.deepEqual(f.errors, []);
    await record("comparisonSelection", { latestOldImageDefault: true, oldImageChoice: true, oldRecordChoice: true, historyButtonOpensRequestedRecord: true, currentConclusionUnchanged: true, noRecordLookupRequests: true });
  } finally { await f.browser.close(); }
});

for (const mode of ["text-only", "empty", "error"]) test(`images ${mode} at 375/768/1280 with independent patient information and retry`, { timeout: 90_000 }, async () => {
  const f = await fixture({ imagesMode: mode === "text-only" ? "empty" : mode, historyMode: "one", noAiSummary: mode !== "text-only" });
  const { page } = f;
  try {
    await joinCall(page); await imagesTab(page).click();
    const text = mode === "error" ? "Không tải được ảnh răng của ca này." : "Chưa có ảnh răng cho ca này";
    await page.getByText(text, { exact: true }).waitFor();
    assert.equal(await imagesTab(page).innerText(), "Hồ sơ tư vấn online");
    await page.getByRole("region", { name: "Tóm tắt lịch khám", exact: true }).waitFor();
    const patient = page.locator("[data-patient-card]");
    const name = patient.getByRole("button", { name: "Bệnh nhân kiểm thử", exact: true });
    await name.waitFor();
    assert.equal(await name.getAttribute("aria-expanded"), "false");
    await name.click();
    await patient.getByText("Địa chỉ kiểm thử", { exact: true }).waitFor();
    await name.click();
    const diagnosis = page.getByRole("region", { name: "Chẩn đoán AI", exact: true });
    if (mode === "text-only") await diagnosis.getByText("Nhận định AI của ca hiện tại.", { exact: true }).waitFor();
    if (mode === "empty") await diagnosis.getByText("Chưa có chẩn đoán AI cho ca này.", { exact: true }).waitFor();
    const nodes = await page.locator("video").elementHandles();
    await page.evaluate(() => { window.__imageStreams = [...document.querySelectorAll("video")].map(video => video.srcObject); });
    for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: resolve(output, `images-${mode}-${width}.png`) });
      await frame(page, nodes);
    }
    if (mode === "error") {
      assert.equal(await diagnosis.count(), 0);
      f.recoverContext(); await page.getByRole("button", { name: "Thử lại ảnh răng", exact: true }).click(); await ready(page);
      await diagnosis.getByText(/Phân tích ảnh của ca hiện tại/).waitFor();
    } else assert.equal(await page.getByRole("button", { name: "So sánh với lần trước", exact: true }).isDisabled(), true);
    assert.deepEqual(f.errors, []);
    await record(mode, { widths: [375, 768, 1280], patientInfoRemainsVisible: true, retryRecovers: mode === "error" });
  } finally { await f.browser.close(); }
});

test("first-fetch skeleton, context-only assets, absent confidence/detections, and per-image retry", { timeout: 90_000 }, async () => {
  const f = await fixture({ imagesMode: "context", historyMode: "first", contextDelay: 1500, imageFailure: true, noConfidence: true, noAiSummary: true });
  const { page } = f;
  try {
    await imagesTab(page).click();
    await page.getByRole("status", { name: "Đang tải ảnh răng", exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Thử lại Ảnh răng hiện tại 1", exact: true }).waitFor();
    await page.getByRole("region", { name: "Chẩn đoán AI", exact: true }).getByText(/Phân tích ảnh của ca hiện tại/).waitFor();
    assert.equal(await page.getByText(/Độ tin cậy tổng thể:/).count(), 0);
    assert.equal(await page.getByText(/phát hiện/).count(), 0);
    f.recoverImages();
    await page.getByRole("button", { name: "Thử lại Ảnh răng hiện tại 1", exact: true }).click();
    await ready(page);
    await page.getByRole("button", { name: "Mở ảnh răng 1", exact: true }).click();
    await page.getByRole("dialog").getByText("Phân tích ảnh của ca hiện tại.", { exact: false }).waitFor();
    assert.equal(await page.getByRole("dialog").getByRole("region", { name: "Kết quả phân tích AI", exact: true }).count(), 0);
    assert.deepEqual(f.errors, []);
    await record("optionalAndRetry", { firstFetchSkeleton: true, clinicalContextAssetsSupported: true, noFabricatedConfidenceOrDetections: true, imageRetryRecovers: true });
  } finally { await f.browser.close(); }
});
