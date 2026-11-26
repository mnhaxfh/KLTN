import assert from "node:assert/strict";
import test from "node:test";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { appointmentId, baseUrl, fixture, joinCall } from "./fixtures/callScreenFixture.mjs";

const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/transcript-time");
const seconds = iso => Date.parse(iso) / 1000;
const transcript = [
  { id: "time-1", speaker: "doctor", text: "Nội dung giả lập trước nửa đêm.", start_ts: seconds("2026-10-29T16:59:59.999Z"), end_ts: seconds("2026-10-29T17:00:00Z") },
  { id: "time-2", speaker: "patient", text: "Nội dung giả lập sau nửa đêm.", start_ts: seconds("2026-10-29T17:00:01Z"), end_ts: seconds("2026-10-29T17:00:04Z") },
];

for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
  test(`cuộc gọi hiển thị giờ Việt Nam, ngày đổi và giữ video tại ${width}px`, { timeout: 60_000 }, async () => {
    const f = await fixture({ transcript, timezoneId: "America/Los_Angeles" });
    const { page } = f;
    try {
      await joinCall(page);
      const nodes = await page.locator("video").elementHandles();
      await page.evaluate(() => { window.__timeStreams = [...document.querySelectorAll("video")].map(video => video.srcObject); });
      await page.setViewportSize({ width, height });
      if (width < 768) await page.getByRole("button", { name: "Thu nhỏ video", exact: true }).click();
      const panel = page.getByRole("region", { name: "Transcript cuộc gọi", exact: true });
      await panel.getByRole("button", { name: "Ghi chép cuộc gọi (2)", exact: true }).click();
      await panel.getByText("23:59:59", { exact: true }).waitFor();
      assert.deepEqual(await panel.locator("time").allTextContents(), ["23:59:59", "00:00:01"]);
      assert.equal(await panel.locator("time").first().getAttribute("datetime"), "2026-10-29T16:59:59.999Z");
      assert.match(await panel.locator("time").last().getAttribute("title"), /30\/10\/2026 00:00:01/);
      await panel.getByText("Ngày 29/10/2026 · giờ Việt Nam", { exact: true }).waitFor();
      await panel.getByText("Ngày 30/10/2026 · giờ Việt Nam", { exact: true }).waitFor();
      assert.doesNotMatch(await panel.innerText(), /\d{7,}:\d{2}|Invalid Date/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.equal(await page.evaluate(nodes => [...document.querySelectorAll("video")].every((video, index) => video === nodes[index] && video.srcObject === window.__timeStreams[index] && video.srcObject.getTracks().every(track => track.readyState === "live")), nodes), true);
      await mkdir(output, { recursive: true });
      await panel.screenshot({ path: resolve(output, `transcript-${width}.png`) });
      if (width === 1280) {
        await page.reload();
        await joinCall(page);
        await panel.getByRole("button", { name: "Ghi chép cuộc gọi (2)", exact: true }).click();
        await panel.getByText("23:59:59", { exact: true }).waitFor();
        assert.deepEqual(await panel.locator("time").allTextContents(), ["23:59:59", "00:00:01"]);
      }
      assert.deepEqual(f.errors, []);
    } finally { await f.browser.close(); }
  });
}

test("dữ liệu thiếu timestamp vẫn đọc được, không mượn thời điểm lưu để thay lời thoại", { timeout: 60_000 }, async () => {
  const f = await fixture({ transcript: [{ id: "invalid-time", speaker: "doctor", text: "Đoạn thoại thiếu thời gian.", start_ts: null, end_ts: null, created_at: "2026-10-29T10:00:00Z" }] });
  try {
    await joinCall(f.page);
    const panel = f.page.getByRole("region", { name: "Transcript cuộc gọi", exact: true });
    await panel.getByRole("button", { name: "Ghi chép cuộc gọi (1)", exact: true }).click();
    await panel.getByText("Đoạn thoại thiếu thời gian.", { exact: true }).waitFor();
    assert.equal(await panel.getByText("--:--", { exact: true }).count(), 1);
    assert.equal(await panel.locator("time").count(), 0);
    assert.doesNotMatch(await panel.innerText(), /Invalid Date|17:00:00/);
  } finally { await f.browser.close(); }
});

test("transcript xem lại và thao tác sao chép dùng cùng ngày/giờ với cuộc gọi", { timeout: 60_000 }, async () => {
  const appointment = { id: appointmentId, patient_id: "patient-test", doctor_id: "doctor-test", patient_name: "Bệnh nhân kiểm thử", doctor_name: "Bác sĩ kiểm thử", status: "completed", scheduled_at: "2026-10-29T16:30:00Z", duration_minutes: 30 };
  const f = await fixture({ transcript, appointments: [appointment], timezoneId: "Asia/Tokyo" });
  try {
    const { page } = f;
    await page.addInitScript(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async text => { window.__transcriptCopy = text; } } }); });
    await page.goto(`${baseUrl}/appointments?tab=completed`);
    await page.getByRole("button", { name: "Transcript", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Transcript cuộc hẹn", exact: true });
    await drawer.locator("time").first().waitFor();
    assert.deepEqual(await drawer.locator("time").allTextContents(), ["23:59:59", "00:00:01"]);
    await drawer.getByText("Ngày 29/10/2026 · giờ Việt Nam", { exact: true }).waitFor();
    await drawer.getByText("Ngày 30/10/2026 · giờ Việt Nam", { exact: true }).waitFor();
    await drawer.getByRole("button", { name: "Sao chép toàn bộ", exact: true }).click();
    await page.waitForFunction(() => typeof window.__transcriptCopy === "string");
    const copied = await page.evaluate(() => window.__transcriptCopy);
    assert.ok(copied.includes("[29/10/2026 23:59:59] Bác sĩ: Nội dung giả lập trước nửa đêm."));
    assert.ok(copied.includes("[30/10/2026 00:00:01] Bệnh nhân: Nội dung giả lập sau nửa đêm."));
    for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await mkdir(output, { recursive: true });
      await drawer.screenshot({ path: resolve(output, `transcript-history-${width}.png`) });
    }
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
