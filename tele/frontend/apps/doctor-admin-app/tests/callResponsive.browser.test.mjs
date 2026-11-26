import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixture, joinCall } from "./fixtures/callScreenFixture.mjs";
const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/call-screen");
test("tablet defaults to collapsed existing sidebar and scans 320–1920 without page overflow or video remount", { timeout: 120_000 }, async () => {
  const f = await fixture({ imagesMode: "annotated", historyMode: "many" });
  const { page } = f;
  try {
    await joinCall(page);
    const nodes = await page.locator("video").elementHandles();
    await page.evaluate(() => { window.__responsiveStreams = [...document.querySelectorAll("video")].map(node => node.srcObject); window.__responsiveTracks = window.__responsiveStreams.map(stream => stream.getTracks()); });
    const frames = [];
    for (const [width, height] of [[320, 740], [375, 812], [768, 1024], [1024, 768], [1280, 900], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => innerWidth < 768 || innerWidth >= 1280 || document.querySelector('aside[aria-label="Thanh điều hướng bác sĩ"]').getBoundingClientRect().width === 64);
      const frame = await page.evaluate(nodes => {
        const call = document.querySelector(".call-stage-consultation").getBoundingClientRect();
        const tab = document.querySelector('[aria-label="AI hỗ trợ tư vấn online"]');
        const save = document.querySelector('button[aria-label="Hoàn tất ca"]').getBoundingClientRect();
        return { width: innerWidth, height: innerHeight, callHeight: call.height, videoHeight: document.querySelector(".call-video-frame").getBoundingClientRect().height, tabHeight: tab.clientHeight,
          sidebar: document.querySelector('aside[aria-label="Thanh điều hướng bác sĩ"]').getBoundingClientRect().width,
          noHorizontal: document.documentElement.scrollWidth <= innerWidth, noPageScroll: document.documentElement.scrollHeight <= innerHeight,
          saveVisible: save.top >= 0 && save.bottom <= innerHeight,
          stableVideo: [...document.querySelectorAll("video")].every((node, index) => node === nodes[index] && node.srcObject === window.__responsiveStreams[index] && node.srcObject.getTracks().length === window.__responsiveTracks[index].length && node.srcObject.getTracks().every((track, trackIndex) => track === window.__responsiveTracks[index][trackIndex] && track.readyState === "live")) };
      }, nodes);
      assert.ok(frame.noHorizontal && frame.noPageScroll && frame.saveVisible && frame.stableVideo, JSON.stringify(frame));
      if (width >= 768 && width < 1280) { assert.ok(frame.videoHeight <= height * .4, JSON.stringify(frame)); assert.ok(frame.tabHeight >= 120, JSON.stringify(frame)); assert.equal(frame.sidebar, 64); }
      frames.push(frame);
      await page.screenshot({ path: resolve(output, `responsive-${width}.png`) });
    }
    for (let width = 320; width <= 1920; width += 32) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `overflow at ${width}`);
    }
    assert.deepEqual(f.errors, []);
    await mkdir(output, { recursive: true }); await writeFile(resolve(output, "responsive-evidence.json"), JSON.stringify(frames, null, 2));
  } finally { await f.browser.close(); }
});
