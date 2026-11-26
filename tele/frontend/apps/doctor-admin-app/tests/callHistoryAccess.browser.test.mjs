import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, joinCall } from "./fixtures/callScreenFixture.mjs";

const history = page => page.getByRole("tab", { name: /^Hồ sơ cũ(?: \(\d+\))?$/, exact: true });

test("thu quyền mở rộng đóng PDF, hủy Blob và giữ DOM/media cùng kết luận hiện tại", { timeout: 90000 }, async () => {
  const f = await fixture({ historyMode: "one", callHistory: true });
  const { page } = f;
  try {
    await joinCall(page);
    await history(page).click();
    await page.locator('[data-history-appointment-id="previous-visit"]').waitFor();
    await page.getByText("Bác sĩ hồ sơ cũ", { exact: true }).waitFor();
    await page.evaluate(() => {
      window.__historyVideoNodes = [...document.querySelectorAll("video")];
      window.__historyVideoStreams = window.__historyVideoNodes.map(video => video.srcObject);
      window.__revokedHistoryBlobs = [];
      const original = URL.revokeObjectURL;
      URL.revokeObjectURL = url => { window.__revokedHistoryBlobs.push(url); original(url); };
    });
    await f.editor.fill("Kết luận hiện tại cần giữ.");
    if (process.env.CALL_HISTORY_GUIDE_DIR) {
      const output = process.env.CALL_HISTORY_GUIDE_DIR;
      await mkdir(output, { recursive: true });
      await page.screenshot({ path: join(output, "bac-si-benh-an-trong-cuoc-goi.png") });
      const targets = [history(page), page.locator('[data-history-appointment-id="previous-visit"]'),
        page.getByRole("button", { name: "Xem kết quả", exact: true }), f.editor,
        page.getByRole("button", { name: "Kết thúc cuộc gọi", exact: true })];
      await writeFile(join(output, "bac-si-benh-an-callouts.json"), JSON.stringify(await Promise.all(targets.map(target => target.boundingBox()))));
    }
    await page.getByRole("button", { name: "Xem kết quả", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await dialog.locator("iframe").waitFor();
    const savedText = dialog.getByRole("region", { name: "Kết quả khám đã lưu", exact: true });
    await savedText.getByText("Kết luận lần khám trước.", { exact: true }).waitFor();
    await savedText.getByText("Dặn dò lần trước.", { exact: true }).waitFor();
    f.revokeHistory();
    await dialog.waitFor({ state: "hidden", timeout: 12000 });
    await savedText.waitFor({ state: "detached" });
    await page.locator('[data-history-appointment-id="previous-visit"]').waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "tab" && document.activeElement?.textContent?.startsWith("Hồ sơ cũ"));
    assert.equal(await f.editor.inputValue(), "Kết luận hiện tại cần giữ.");
    const state = await page.evaluate(() => ({
      sameNodes: [...document.querySelectorAll("video")].every((node, i) => node === window.__historyVideoNodes[i]),
      sameStreams: [...document.querySelectorAll("video")].every((node, i) => node.srcObject === window.__historyVideoStreams[i]),
      blobCleared: window.__revokedHistoryBlobs.some(url => url.startsWith("blob:")),
      horizontal: document.documentElement.scrollWidth > innerWidth,
    }));
    assert.deepEqual(state, { sameNodes: true, sameStreams: true, blobCleared: true, horizontal: false });
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Chèn AI, lưu kết luận và đóng phiếu cũ khi đang tạo PDF ca hiện tại", { timeout: 90000 }, async () => {
  const f = await fixture({ historyMode: "one", callHistory: true, scribeMode: "full" });
  const { page } = f;
  const releaseEnd = Promise.withResolvers();
  const releasePdf = Promise.withResolvers();
  const endStarted = Promise.withResolvers();
  const pdfStarted = Promise.withResolvers();
  let endPosts = 0;
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  try {
    await joinCall(page);
    const original = "Kết luận của ca hiện tại, dữ liệu kiểm thử.";
    await f.editor.fill(original);
    const assistant = page.locator("[data-ai-insight-card]");
    await assistant.getByRole("button", { name: "Dùng toàn bộ gợi ý", exact: true }).click();
    const conclusion = await f.editor.inputValue();
    assert.ok(conclusion.startsWith(original + "\n\n"));
    assert.match(conclusion, /Triệu chứng:/);
    assert.match(conclusion, /Kết luận:/);
    await history(page).click();
    const historyPdf = page.getByRole("button", { name: "Xem kết quả", exact: true });
    await historyPdf.waitFor();
    await page.evaluate(() => {
      window.__revokedHistoryBlobs = [];
      const revoke = URL.revokeObjectURL;
      URL.revokeObjectURL = url => { window.__revokedHistoryBlobs.push(url); revoke(url); };
    });
    await page.route("**/video/room/appointment-test", route => route.fulfill({ headers, json: {
      room_name: "test-room", call_state: "ongoing", can_join: true,
      schedule_revision: 1, history_access_call_id: "history-call-test",
    } }));
    await page.route("**/video/end", async route => {
      if (route.request().method() !== "POST") return route.fallback();
      endPosts++;
      endStarted.resolve();
      await releaseEnd.promise;
      return route.fulfill({ headers, json: { room_name: "test-room", status: "completed", ended_at: "2026-11-11T08:30:00Z" } });
    });
    await page.route("**/medical-records/current-record", async route => {
      if (route.request().method() !== "GET") return route.fallback();
      pdfStarted.resolve();
      await releasePdf.promise;
      return route.fallback();
    });
    await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
    await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
    await Promise.all([endStarted.promise, pdfStarted.promise]);
    await historyPdf.click();
    const dialog = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    const blob = await dialog.locator("iframe").getAttribute("src");
    assert.ok(blob?.startsWith("blob:"));
    const savedText = dialog.getByRole("region", { name: "Kết quả khám đã lưu", exact: true });
    await savedText.getByText("Kết luận lần khám trước.", { exact: true }).waitFor();
    releaseEnd.resolve();
    await dialog.waitFor({ state: "hidden" });
    await savedText.waitFor({ state: "detached" });
    await page.locator('[data-history-appointment-id="previous-visit"]').waitFor({ state: "detached" });
    await page.waitForFunction(url => window.__revokedHistoryBlobs.includes(url), blob);
    assert.match(page.url(), /\/call\//);
    assert.equal(f.getRecord().pdf_status, "missing");
    releasePdf.resolve();
    await page.waitForURL("**/appointments?tab=completed&page=1");
    const saved = f.getRecord();
    assert.equal(saved.pdf_status, "ready");
    assert.equal(saved.pdf_source_version, saved.report_source.version);
    assert.equal(saved.report_source.snapshot.doctorConclusion, conclusion);
    assert.deepEqual(f.writes.filter(entry => entry.path === "/doctor/diagnose").map(entry => entry.body.diagnosis), [conclusion]);
    assert.equal(endPosts, 1);
  } finally {
    releaseEnd.resolve(); releasePdf.resolve();
    await f.browser.close();
  }
});

test("phản hồi bệnh án cũ đến sau khi thu quyền không mở lại phiếu", { timeout: 90_000 }, async () => {
  const f = await fixture({ historyMode: "one", callHistory: true });
  const { page } = f;
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const responded = Promise.withResolvers();
  try {
    await page.route("**/medical-records/old-record", async route => {
      started.resolve();
      await release.promise;
      try {
        await route.fulfill({ json: {
          id: "old-record", appointment_id: "previous-visit", patient_id: "patient-test",
          doctor_id: "another-doctor", access_scope: "call_history", access_call_id: "history-call-test",
          report_source: { version: "stale", snapshot: { recordId: "old-record", doctorConclusion: "Kết luận từ phản hồi cũ." } },
        } });
      } finally { responded.resolve(); }
    });
    await joinCall(page);
    await history(page).click();
    await page.getByRole("button", { name: "Xem kết quả", exact: true }).click();
    await started.promise;
    const dialog = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await dialog.waitFor();
    f.revokeHistory();
    await dialog.waitFor({ state: "hidden", timeout: 12_000 });
    release.resolve();
    await responded.promise;
    await page.getByText("Chưa có lịch khám cũ đã hoàn thành.", { exact: true }).waitFor();
    assert.equal(await dialog.count(), 0);
    assert.equal(await page.getByText("Kết luận từ phản hồi cũ.", { exact: true }).count(), 0);
    assert.deepEqual(f.errors, []);
  } finally { release.resolve(); await f.browser.close(); }
});

test("reconnect và tải lại khi server còn cuộc gọi không thu quyền; đóng ảnh lịch sử khi server kết thúc", { timeout: 90000 }, async () => {
  const f = await fixture({ historyMode: "many", imagesMode: "annotated", callHistory: true, ongoingHistory: true });
  const { page } = f;
  try {
    await joinCall(page);
    await history(page).click();
    await page.locator('[data-history-appointment-id="previous-visit"]').waitFor();
    await page.evaluate(() => window.__fixtureRoom.handlers.get("reconnecting")?.());
    await page.waitForTimeout(4500);
    assert.equal(await page.locator('[data-history-appointment-id="previous-visit"]').count(), 1);
    await page.reload();
    await history(page).click();
    await page.locator('[data-history-appointment-id="previous-visit"]').waitFor();
    await page.evaluate(() => {
      window.__revokedHistoryImages = [];
      const revoke = URL.revokeObjectURL;
      URL.revokeObjectURL = url => { window.__revokedHistoryImages.push(url); revoke(url); };
    });
    const current = page.getByRole("tab", { name: "Hồ sơ tư vấn online", exact: true });
    await current.click();
    await page.getByRole("button", { name: "Xem ảnh lần trước", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Ảnh răng", exact: true });
    const oldImage = dialog.locator('[data-image-viewport="old:old-record:0"] img');
    const blob = await oldImage.getAttribute("src");
    assert.ok(blob?.startsWith("blob:"));
    assert.equal(await dialog.locator('[data-image-viewport^="current:"]').count(), 0);
    assert.equal(await current.getAttribute("aria-selected"), "true");
    f.revokeHistory();
    await dialog.waitFor({ state: "hidden", timeout: 12000 });
    await page.waitForFunction(url => window.__revokedHistoryImages.includes(url), blob);
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "tab" && document.activeElement?.textContent === "Hồ sơ tư vấn online");
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

for (const [historyMode, name] of [
  ["ai-only", "ảnh AI cũ duy nhất vẫn so sánh được và đóng khi mất quyền đọc tạm"],
  ["many", "mất quyền ảnh đang so sánh đóng trình xem dù còn lựa chọn khác"],
]) test(name, { timeout: 90_000 }, async () => {
  const f = await fixture({ historyMode, imagesMode: "annotated", callHistory: true });
  const { page } = f;
  try {
    await joinCall(page);
    await history(page).click();
    if (historyMode === "ai-only") {
      await page.getByText("Chưa có lịch khám cũ đã hoàn thành.", { exact: true }).waitFor();
      assert.equal(await history(page).innerText(), "Hồ sơ cũ");
    } else {
      await page.locator('[data-history-appointment-id="previous-visit"]').waitFor();
    }

    const current = page.getByRole("tab", { name: "Hồ sơ tư vấn online", exact: true });
    await current.click();
    const compare = page.getByRole("button", { name: "So sánh với lần trước", exact: true });
    await compare.click();
    const viewer = page.locator(".image-viewer");
    const oldImage = viewer.locator('[data-image-viewport="old:old-record:0"] img');
    await oldImage.waitFor();
    await viewer.getByRole("img", { name: "Hiện tại", exact: true }).waitFor();

    f.revokeHistory();
    await oldImage.waitFor({ state: "detached", timeout: 12_000 });
    await viewer.waitFor({ state: "hidden" });
    if (historyMode === "ai-only") {
      assert.equal(await compare.isDisabled(), true);
      await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "tab" && document.activeElement?.textContent === "Hồ sơ tư vấn online");
    } else {
      await compare.and(page.locator(":enabled")).waitFor();
    }
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
