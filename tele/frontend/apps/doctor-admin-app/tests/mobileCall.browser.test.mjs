import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixture, joinCall, serverConclusion } from "./fixtures/callScreenFixture.mjs";
const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/call-screen");
const save = page => page.getByRole("button", { name: "Hoàn tất ca", exact: true });

test("mobile explicit video/reading modes, dragged PiP, corner alternative and stable streams", { timeout: 90_000 }, async () => {
  const f = await fixture({ imagesMode: "annotated", historyMode: "many" });
  const { page } = f;
  try {
    await joinCall(page);
    const nodes = await page.locator("video").elementHandles();
    await page.evaluate(() => { window.__mobileStreams = [...document.querySelectorAll("video")].map(node => node.srcObject); window.__mobileTracks = window.__mobileStreams.map(stream => stream.getTracks()); });
    const frames = [];
    for (const [width, height] of [[320, 740], [375, 812]]) {
      await page.setViewportSize({ width, height });
      assert.equal(await page.locator(".doctor-call-workspace").getAttribute("data-reading-mode"), "false");
      const beforeReading = await page.getByRole("region", { name: "AI hỗ trợ tư vấn online", exact: true }).evaluate(node => node.clientHeight);
      await page.getByRole("button", { name: "Thu nhỏ video", exact: true }).click();
      const afterReading = await page.getByRole("region", { name: "AI hỗ trợ tư vấn online", exact: true }).evaluate(node => node.clientHeight);
      assert.ok(afterReading > beforeReading, `${width}: ${beforeReading} -> ${afterReading}`);
      const pip = page.locator(".call-video-frame");
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".call-video-frame")).position === "fixed");
      const initial = await pip.boundingBox();
      assert.ok(initial.width >= 120 && initial.width <= 140 && Math.abs(initial.width / initial.height - 16 / 9) < .05);
      const corners = new Set();
      for (let count = 0; count < 4; count++) {
        const cycle = page.getByRole("button", { name: /^Đổi góc PiP/ });
        await cycle.focus(); await page.keyboard.press("Enter");
        corners.add(await cycle.getAttribute("aria-label"));
      }
      assert.equal(corners.size, 4);
      const box = await pip.boundingBox();
      await page.mouse.move(box.x + 40, box.y + 30); await page.mouse.down(); await page.mouse.move(-20, height + 30, { steps: 10 }); await page.mouse.up();
      assert.equal(await page.locator(".doctor-call-workspace").getAttribute("data-reading-mode"), "true");
      await page.getByRole("button", { name: "Tắt Mic", exact: true }).click(); await page.getByRole("button", { name: "Bật Mic", exact: true }).click();
      assert.equal(await page.getByRole("button", { name: "Kết thúc cuộc gọi", exact: true }).isVisible(), true);
      await page.screenshot({ path: resolve(output, `mobile-reading-${width}.png`) });
      const continuity = await page.evaluate(nodes => [...document.querySelectorAll("video")].every((node, index) => node === nodes[index] && node.srcObject === window.__mobileStreams[index] && node.srcObject.getTracks().length === window.__mobileTracks[index].length && node.srcObject.getTracks().every((track, trackIndex) => track === window.__mobileTracks[index][trackIndex] && track.readyState === "live")), nodes);
      assert.equal(continuity, true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      frames.push({ width, corners: corners.size, stableVideoNodesStreamsTracks: continuity });
      await page.getByRole("button", { name: "Xem video lớn", exact: true }).click();
      await page.waitForFunction(() => document.querySelector(".doctor-call-workspace").dataset.readingMode === "false");
      await page.screenshot({ path: resolve(output, `mobile-video-${width}.png`) });
    }
    assert.deepEqual(f.errors, []);
    await mkdir(output, { recursive: true }); await writeFile(resolve(output, "mobile-video-evidence.json"), JSON.stringify(frames, null, 2));
  } finally { await f.browser.close(); }
});

test("in-place conclusion sheet traps focus, handles simulated visual keyboard, restores focus and confirms completion", { timeout: 90_000 }, async () => {
  const f = await fixture(); const { page, editor } = f;
  try {
    await joinCall(page); await page.setViewportSize({ width: 375, height: 812 });
    assert.equal(await editor.isVisible(), false);
    assert.equal(await save(page).isVisible(), true);
    await page.getByRole("button", { name: "Mở kết luận", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Kết luận của bác sĩ", exact: true });
    await sheet.waitFor(); await editor.fill("Kết luận trong sheet.");
    assert.equal(await page.locator(".doctor-call-tabs").evaluate(node => node.inert), true);
    for (let i = 0; i < 16; i++) { await page.keyboard.press("Tab"); assert.equal(await sheet.evaluate(node => node.contains(document.activeElement)), true); }
    await editor.focus();
    await page.evaluate(() => { Object.defineProperty(visualViewport, "height", { configurable: true, value: 360 }); visualViewport.dispatchEvent(new Event("resize")); });
    await page.waitForFunction(() => document.querySelector('.conclusion-panel [role="dialog"]').getBoundingClientRect().bottom <= 361);
    const bounds = await editor.boundingBox(); assert.ok(bounds.bottom === undefined ? bounds.y + bounds.height <= 360 : bounds.bottom <= 360);
    await page.evaluate(() => { delete visualViewport.height; visualViewport.dispatchEvent(new Event("resize")); });
    await save(page).click();
    await page.getByText("Lưu kết luận và hoàn tất ca khám?", { exact: true }).waitFor();
    assert.equal(f.writes.filter(request => request.path === "/doctor/diagnose").length, 0);
    await page.getByRole("button", { name: "Kiểm tra lại", exact: true }).click();
    await page.getByText("Lưu kết luận và hoàn tất ca khám?", { exact: true }).waitFor({ state: "hidden" });
    await editor.focus();
    await page.keyboard.press("Escape"); await sheet.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Mở kết luận");
    await page.getByRole("button", { name: "Mở kết luận", exact: true }).click();
    assert.equal(await editor.inputValue(), "Kết luận trong sheet.");
    await sheet.evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
    await page.screenshot({ path: resolve(output, "mobile-conclusion-sheet-375.png") });
    await page.getByRole("button", { name: "Đóng kết luận", exact: true }).click();
    assert.deepEqual(f.errors, []);
    await writeFile(resolve(output, "mobile-sheet-evidence.json"), JSON.stringify({ focusTrap: true, escapeFocusRestore: true, simulatedVisualViewportKeyboard: true, conclusionPreserved: true, diagnoseBeforeConfirm: 0, serverConclusion }, null, 2));
  } finally { await f.browser.close(); }
});
