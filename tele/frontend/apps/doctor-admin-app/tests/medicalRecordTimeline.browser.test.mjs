import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixture, joinCall, serverConclusion } from "./fixtures/callScreenFixture.mjs";

const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/call-screen");
const evidence = {};
async function report(name, value) {
  evidence[name] = value;
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, "phase3-evidence.json"), JSON.stringify(evidence, null, 2));
}
const historyTab = page => page.getByRole("tab", { name: /^Hồ sơ cũ(?: \(\d+\))?$/, exact: true });
const region = page => page.getByRole("region", { name: "Hồ sơ cũ", exact: true });
const saveButton = page => page.getByRole("button", { name: "Hoàn tất ca", exact: true });

for (const [mode, count] of [["first", 0], ["unconsulted", 0], ["one", 1], ["many", 4], ["error", 0]]) {
  test(`history ${mode} at 375/768/1280; current visit excluded; conclusion and streams stay in place`, { timeout: 90_000 }, async () => {
    const f = await fixture({ historyMode: mode === "error" ? "many" : mode, recordError: mode === "error", extraCurrentRecord: true });
    const { page, editor } = f;
    try {
      await joinCall(page);
      const videos = await page.locator("video").elementHandles();
      await page.evaluate(() => { window.__historyStreams = [...document.querySelectorAll("video")].map(video => video.srcObject); });
      await historyTab(page).click();
      if (mode === "error") await region(page).getByText("Không tải được lịch khám cũ.", { exact: true }).waitFor();
      else if (!count) await region(page).getByText("Chưa có lịch khám cũ đã hoàn thành.", { exact: true }).waitFor();
      else await page.locator('[data-history-appointment-id="previous-visit"]').waitFor();
      assert.equal(await historyTab(page).innerText(), count ? `Hồ sơ cũ (${count})` : "Hồ sơ cũ");
      assert.equal(await region(page).locator("[data-history-appointment-id]").count(), count);
      assert.equal(await region(page).locator('[data-history-appointment-id="appointment-test"]').count(), 0);
      assert.equal(await saveButton(page).isDisabled(), mode === "error");
      if (count) {
        assert.equal(await page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true }).count(), 0);
        assert.equal(await region(page).getByRole("button", { name: /^Chèn/ }).count(), 0);
        assert.equal(await region(page).locator("time").first().innerText(), "08:30 · 19/09/2026");
      }
      const frames = [];
      for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
        await page.setViewportSize({ width, height });
        await region(page).evaluate(element => { element.scrollTop = 0; });
        await editor.blur();
        await page.screenshot({ path: resolve(output, `history-${mode}-${width}.png`) });
        const frame = await page.evaluate(nodes => {
          const save = document.querySelector('button[aria-label="Hoàn tất ca"]');
          const box = save.getBoundingClientRect();
          const videos = [...document.querySelectorAll("video")];
          const region = document.querySelector('[aria-label="Hồ sơ cũ"]');
          return { width: innerWidth, noHorizontalScroll: document.documentElement.scrollWidth <= innerWidth, noPageScroll: document.documentElement.scrollHeight <= innerHeight,
            saveVisible: box.top >= 0 && box.bottom <= innerHeight, conclusionOutsideScroll: !save.closest(".doctor-call-tab-scroll"),
            ownsScrollArea: getComputedStyle(region).overflowY === "auto",
            continuity: videos.every((video, index) => video === nodes[index] && video.srcObject === window.__historyStreams[index] && video.srcObject.getVideoTracks().every(track => track.readyState === "live")) };
        }, videos);
        assert.deepEqual(frame, { width, noHorizontalScroll: true, noPageScroll: true, saveVisible: true, conclusionOutsideScroll: true, ownsScrollArea: true, continuity: true });
        const targets = await region(page).locator("button,a,summary").evaluateAll(elements => elements.filter(element => element.checkVisibility()).map(element => ({ text: element.textContent, height: element.getBoundingClientRect().height })));
        assert.ok(targets.every(target => target.height >= 44), JSON.stringify(targets));
        frames.push(frame);
        if (mode === "many") {
          await region(page).evaluate(element => { element.scrollTop = element.scrollHeight; });
          await page.screenshot({ path: resolve(output, `history-many-${width}-scrolled.png`) });
        }
      }
      if (count) {
        const oldEditorValue = await editor.inputValue();
        await page.getByRole("tab", { name: "AI hỗ trợ tư vấn online", exact: true }).click();
        assert.equal(await saveButton(page).isEnabled(), true);
        await page.getByRole("tab", { name: "Hồ sơ tư vấn online", exact: true }).click();
        await page.locator("[data-tooth-images-panel]").waitFor();
        await historyTab(page).click();
        assert.equal(await page.getByText("Đang xem hồ sơ trước", { exact: true }).count(), 0);
        assert.equal(await page.getByRole("button", { name: "Về ca hiện tại", exact: true }).count(), 0);
        assert.equal(await editor.inputValue(), oldEditorValue);
        await region(page).locator('[data-history-appointment-id="previous-visit"]').getByRole("button", { name: "Xem kết quả" }).click();
        const reportDialog = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
        await reportDialog.waitFor();
        await page.keyboard.press("Escape");
        await reportDialog.waitFor({ state: "hidden" });
        assert.equal(await saveButton(page).isEnabled(), true);
      }
      assert.equal(f.writes.filter(write => write.path === "/doctor/diagnose").length, 0);
      assert.deepEqual(f.errors, []);
      await report(mode, { previousRecords: count, screenshots: frames, historyDoesNotLockSave: true });
    } finally { await f.browser.close(); }
  });
}

test("shows completed visits without a result and opens the matching protected A4", { timeout: 90_000 }, async () => {
  const f = await fixture({ historyMode: "many", extraCurrentRecord: true });
  const { page, editor } = f;
  const pdfRequests = [];
  page.on("request", request => {
    if (request.method() === "GET" && new URL(request.url()).pathname.endsWith("/media/medical-records/old-record/pdf")) {
      pdfRequests.push(request);
    }
  });
  try {
    await joinCall(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await historyTab(page).click();
    const list = region(page);
    const old = list.locator('[data-history-appointment-id="previous-visit"]');
    await old.getByText("Lý do khám lần trước.", { exact: true }).waitFor();
    const ids = await list.locator("[data-history-appointment-id]").evaluateAll(rows => rows.map(row => row.dataset.historyAppointmentId));
    assert.deepEqual(ids, ["previous-visit", "previous-visit-3", "previous-visit-2", "previous-visit-1"]);
    const missing = list.locator('[data-history-appointment-id="previous-visit-2"]');
    await missing.getByText("Chưa có kết quả", { exact: true }).waitFor();
    assert.equal(await missing.getByRole("button").count(), 0);

    await old.getByRole("button", { name: "Xem kết quả", exact: true }).click();
    const pdf = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await pdf.getByTitle("Phiếu tư vấn A4", { exact: true }).waitFor();
    const saved = pdf.getByRole("region", { name: "Kết quả khám đã lưu", exact: true });
    await saved.getByText(/Dòng chẩn đoán tiếp theo/).waitFor();
    assert.ok(pdfRequests.length >= 1);
    assert.ok(pdfRequests.every(request => request.headers().authorization === "Bearer test-token"
      && new URL(request.url()).searchParams.has("source_version")));
    assert.equal(await pdf.getByRole("button", { name: "Tạo và lưu PDF" }).count(), 0);
    await page.keyboard.press("Escape");
    await pdf.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await list.locator('[data-history-appointment-id="previous-visit-1"]').getByRole("button", { name: "Xem kết quả" }).click();
    await pdf.getByText("Kết luận kiểm thử tháng 1.", { exact: true }).first().waitFor();
    assert.equal(await pdf.locator("iframe").count(), 0);
    assert.equal(await editor.inputValue(), serverConclusion);
    assert.equal(f.writes.filter(write => write.path === "/doctor/diagnose").length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
