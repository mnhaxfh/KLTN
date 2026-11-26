import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { fixture, joinCall } from "./fixtures/callScreenFixture.mjs";
const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/call-screen");
test("viewer receives page timer, existing MGI meaning and equal comparison image boxes", { timeout: 90_000 }, async () => {
  const f = await fixture({ imagesMode: "annotated", historyMode: "many" }); const { page } = f;
  try {
    await joinCall(page); await page.getByRole("tab", { name: "Hồ sơ tư vấn online", exact: true }).click();
    await page.getByRole("button", { name: "So sánh với lần trước", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "So sánh ảnh răng", exact: true });
    await dialog.getByText(/^Đang gọi · \d\d:\d\d$/).waitFor();
    await dialog.getByTitle("Bình thường", { exact: true }).getByText("MGI 0", { exact: true }).waitFor();
    await dialog.getByTitle("Viêm vừa", { exact: true }).getByText("MGI 2", { exact: true }).waitFor();
    for (const [width, height] of [[375, 812], [768, 1024], [1024, 768], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      const boxes = await dialog.locator(".image-viewer-viewport").evaluateAll(elements => elements.map(node => { const rect = node.getBoundingClientRect(); return { y: rect.y, height: rect.height }; }));
      assert.ok(Math.abs(boxes[0].height - boxes[1].height) < 1, JSON.stringify(boxes));
      if (width >= 768) assert.ok(Math.abs(boxes[0].y - boxes[1].y) < 1, JSON.stringify(boxes));
      else {
        const panes = await dialog.locator(".image-viewer-pane").evaluateAll(elements => elements.map(node => { const rect = node.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom }; }));
        assert.ok(panes[1].top >= panes[0].bottom, JSON.stringify(panes));
        const first = await dialog.locator(".image-viewer-pane").first().evaluate(node => node.getBoundingClientRect().bottom >= node.lastElementChild.getBoundingClientRect().bottom);
        assert.equal(first, true, "comparison details must fit in their pane");
      }
      assert.ok((await dialog.locator(".image-viewer-details").evaluateAll(elements => elements.map(node => node.getBoundingClientRect().height))).every(height => height >= 112));
      await page.waitForFunction(node => getComputedStyle(node).opacity === "1", await dialog.elementHandle());
      await page.screenshot({ path: resolve(output, `viewer-polish-${width}.png`) });
    }
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
