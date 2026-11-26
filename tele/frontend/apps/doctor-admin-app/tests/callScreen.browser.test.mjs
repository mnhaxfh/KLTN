import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { baseUrl, appointmentId, draftKey, serverConclusion, fixture, joinCall } from "./fixtures/callScreenFixture.mjs";

// Start Vite, then run with node --test. Uses an existing Playwright installation.
const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/call-screen");
const evidence = { media: "Mocked LiveKit transport with browser MediaStreams" };
async function recordEvidence(name, data) {
  evidence[name] = data;
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, "phase1-1-evidence.json"), JSON.stringify(evidence, null, 2));
}
async function checkFrame(page) {
  const layout = await page.evaluate(() => {
    const save = document.querySelector('button[aria-label="Hoàn tất ca"]');
    const bounds = save.getBoundingClientRect();
    const panel = document.querySelector(".conclusion-panel").getBoundingClientRect();
    const video = document.querySelector("video").getBoundingClientRect();
    const call = document.querySelector(".call-stage-consultation").getBoundingClientRect();
    return { horizontal: document.documentElement.scrollWidth > innerWidth, vertical: document.documentElement.scrollHeight > innerHeight,
      bottom: bounds.bottom, top: bounds.top, height: innerHeight, ancestorScroll: !!save.closest(".doctor-call-tab-scroll"),
      videos: document.querySelectorAll("video").length, conclusionHeight: panel.height,
      videoWidthRatio: video.width / call.width, videoAspectRatio: video.width / video.height };
  });
  assert.equal(layout.horizontal, false, JSON.stringify(layout));
  assert.equal(layout.vertical, false, JSON.stringify(layout));
  assert.ok(layout.top >= 0 && layout.bottom <= layout.height, JSON.stringify(layout));
  assert.equal(layout.ancestorScroll, false);
  assert.equal(layout.videos, 2);
  return layout;
}

test("cảnh báo theo sự hiện diện của bệnh nhân khi rời phòng và khi bác sĩ kết nối lại", { timeout: 90_000 }, async () => {
  const { browser, page } = await fixture();
  try {
    await joinCall(page);
    const notice = page.getByText("Người kia đã rời cuộc gọi.", { exact: true });
    await page.evaluate(() => {
      const room = window.__fixtureRoom;
      room.remoteParticipants.set("agent:transcript", { identity: "agent:transcript" });
      room.handlers.get("joined")?.();
      room.remoteParticipants.delete("agent:transcript");
      room.handlers.get("left")?.();
    });
    assert.equal(await notice.count(), 0);

    await page.evaluate(() => {
      const room = window.__fixtureRoom;
      room.remoteParticipants.delete("patient:fixture");
      room.handlers.get("left")?.();
    });
    await notice.waitFor();
    await page.evaluate(() => window.__fixtureRoom.handlers.get("reconnecting")?.());
    await notice.waitFor({ state: "hidden" });
    await page.evaluate(() => window.__fixtureRoom.handlers.get("reconnected")?.());
    await notice.waitFor();

    await page.evaluate(() => {
      const room = window.__fixtureRoom;
      room.handlers.get("reconnecting")?.();
      room.remoteParticipants.set("patient:fixture", { identity: "patient:fixture", trackPublications: new Map() });
      room.handlers.get("reconnected")?.();
    });
    await page.getByRole("button", { name: "Tắt Mic", exact: true }).waitFor({ state: "visible" });
    assert.equal(await page.getByRole("button", { name: "Tắt Mic", exact: true }).isEnabled(), true);
    await notice.waitFor({ state: "hidden" });
    await page.evaluate(() => {
      const room = window.__fixtureRoom;
      room.remoteParticipants.delete("patient:fixture");
      room.handlers.get("left")?.();
    });
    await notice.waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event("tele-session-revoked")));
    await page.getByText("Tài khoản bị khóa hoặc phiên đăng nhập đã bị thu hồi.", { exact: true }).waitFor();
    await notice.waitFor({ state: "hidden" });
  } finally {
    await browser.close();
  }
});

test("connected screen keeps video nodes/streams across tabs and resizing; save stays visible", { timeout: 120_000 }, async () => {
  const { browser, page, editor, writes, errors } = await fixture();
  try {
    await page.waitForFunction(text => document.querySelector("textarea")?.value === text, serverConclusion);
    await joinCall(page);
    const videoNodes = await page.locator("video").elementHandles();
    await page.evaluate(() => { window.__initialStreams = [...document.querySelectorAll("video")].map(video => video.srcObject); window.__initialTracks = window.__initialStreams.map(stream => stream.getTracks()); });
    const currentTab = page.getByRole("tab", { name: "Hồ sơ tư vấn online", exact: true });
    await currentTab.click();
    const current = page.getByRole("region", { name: "Hồ sơ tư vấn online", exact: true });
    const patient = current.locator("[data-patient-card]");
    const patientToggle = patient.getByRole("button", { name: "Bệnh nhân kiểm thử", exact: true });
    await patientToggle.waitFor();
    assert.equal(await patientToggle.getAttribute("aria-expanded"), "false");
    const patientDetails = ["Nữ", "1998-05-12", "Địa chỉ kiểm thử", "0900000000", "Tiền sử điều trị nha chu. Ghi chú đầy đủ dành cho kiểm thử."];
    for (const value of patientDetails) assert.equal(await patient.getByText(value, { exact: true }).isVisible(), false);
    const summary = current.getByRole("region", { name: "Tóm tắt lịch khám", exact: true });
    for (const value of ["27/10/2026", "BS. Kiểm thử", "15:00 – 15:30 (GMT+7)", "Tái khám tình trạng răng miệng"]) {
      await summary.getByText(value, { exact: true }).waitFor();
    }
    await patientToggle.press("Enter");
    assert.equal(await patientToggle.getAttribute("aria-expanded"), "true");
    for (const value of patientDetails) assert.equal(await patient.getByText(value, { exact: true }).isVisible(), true);
    assert.equal(await patient.getByText(/^\d+ tuổi$/).isVisible(), true);
    assert.equal(await patient.getByRole("button", { name: "Có ghi chú tiền sử", exact: true }).count(), 0);
    await patientToggle.press("Space");
    assert.equal(await patientToggle.getAttribute("aria-expanded"), "false");
    await current.getByRole("region", { name: "Chẩn đoán AI", exact: true })
      .getByText("Nhận định AI của ca hiện tại.", { exact: true }).waitFor();
    await page.getByRole("tab", { name: "AI hỗ trợ tư vấn online", exact: true }).click();
    await page.locator("[data-ai-insight-card]").getByText("Gợi ý chẩn đoán kiểm thử", { exact: true }).waitFor();
    assert.equal(await page.locator("[data-ai-insight-card]").getByRole("button", { name: /^Chèn / }).count(), 0);
    await page.getByRole("button", { name: "Tóm tắt từ transcript", exact: true }).click();
    await page.getByRole("button", { name: "Chèn vào cuối", exact: true }).click();
    await page.getByText("Bản nháp do AI gợi ý — bác sĩ kiểm tra lại", { exact: true }).waitFor();
    const conclusion = page.locator(".conclusion-panel");
    for (const label of ["Chẩn đoán", "Hướng điều trị", "Dặn dò"]) {
      assert.equal(await conclusion.getByRole("button", { name: label, exact: true }).count(), 0);
    }
    const beforeInsert = await editor.inputValue();
    await conclusion.getByRole("button", { name: "Dùng toàn bộ gợi ý", exact: true }).click();
    assert.equal(await editor.inputValue(), beforeInsert + "\n\nChẩn đoán: Gợi ý chẩn đoán kiểm thử");
    assert.equal(await page.getByText("Bản nháp do AI gợi ý — bác sĩ kiểm tra lại", { exact: true }).count(), 0);
    await editor.fill("Chẩn đoán: Nội dung kiểm thử.\nDặn dò: Nội dung kiểm thử.");
    await page.getByText(/Đã lưu nháp/).waitFor();
    assert.equal(writes.filter(write => write.path === "/doctor/diagnose").length, 0);
    await page.getByRole("tab", { name: /^Hồ sơ cũ(?: \(\d+\))?$/, exact: true }).click();
    await page.locator('[data-history-appointment-id="previous-visit"]').waitFor();
    assert.equal(await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).isEnabled(), true);
    assert.equal(await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).isEnabled(), true);
    await page.getByRole("tab", { name: "AI hỗ trợ tư vấn online", exact: true }).click();
    const aiRegion = page.getByRole("region", { name: "AI hỗ trợ tư vấn online", exact: true });
    const scrollPosition = await aiRegion.evaluate(element => { element.scrollTop = 140; return element.scrollTop; });
    await page.getByRole("tab", { name: /^Hồ sơ cũ(?: \(\d+\))?$/, exact: true }).click();
    await page.getByRole("tab", { name: "AI hỗ trợ tư vấn online", exact: true }).click();
    assert.equal(await aiRegion.evaluate(element => element.scrollTop), scrollPosition);
    await mkdir(output, { recursive: true });
    const layouts = [];
    const tabNames = ["AI hỗ trợ tư vấn online", "Hồ sơ tư vấn online", "Hồ sơ cũ (1)"];
    for (const [width, height] of [[320, 740], [375, 812], [768, 1024], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      assert.deepEqual(await page.getByRole("tab").allTextContents(), tabNames);
      for (const name of tabNames) {
        await page.getByRole("tab", { name, exact: true }).click();
        await checkFrame(page);
      }
      const continuity = await page.evaluate(([remote, local]) => {
        const videos = [...document.querySelectorAll("video")];
        return videos[0] === remote && videos[1] === local && videos.every((video, index) => video.srcObject === window.__initialStreams[index] && video.srcObject.getTracks().length === window.__initialTracks[index].length && video.srcObject.getTracks().every((track, trackIndex) => track === window.__initialTracks[index][trackIndex] && track.readyState === "live"));
      }, videoNodes);
      assert.equal(continuity, true, `video continuity at ${width}`);
      const layout = await checkFrame(page);
      const primary = page.getByRole("button", { name: "Hoàn tất ca", exact: true });
      const visibleLabel = await primary.innerText();
      assert.match(visibleLabel, /Hoàn tất ca/);
      const headingFont = await page.getByRole("heading", { name: "Kết luận của bác sĩ", exact: true }).evaluate(element => getComputedStyle(element).fontFamily);
      assert.match(headingFont, /Inter/);
      assert.doesNotMatch(headingFont, /Serif|Georgia/);
      assert.ok(layout.conclusionHeight <= 220, `short conclusion panel at ${width}: ${layout.conclusionHeight}px`);
      assert.ok(layout.videoWidthRatio >= 0.98, `video uses left card width at ${width}: ${layout.videoWidthRatio}`);
      assert.ok(Math.abs(layout.videoAspectRatio - 16 / 9) < 0.01);
      const tabsFit = await page.getByRole("tab").evaluateAll(tabs => tabs.length === 3 && tabs.every(tab => {
        const bounds = tab.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth && bounds.width >= 44 && bounds.height >= 44;
      }));
      assert.equal(tabsFit, true, `tab targets at ${width}px`);
      assert.equal(await page.locator(".doctor-call-media [data-patient-card]").count(), 0);
      await currentTab.click();
      assert.equal(await patientToggle.getAttribute("aria-expanded"), "false");
      const reason = summary.getByText("Tái khám tình trạng răng miệng", { exact: true });
      assert.equal(await reason.isVisible(), true);
      assert.equal(await reason.evaluate(element => getComputedStyle(element).textOverflow), "clip");
      assert.equal(await current.locator("[data-tooth-images-panel]").evaluate(element =>
        element.previousElementSibling?.getAttribute("aria-label") === "Tóm tắt lịch khám"
        && element.previousElementSibling?.previousElementSibling?.hasAttribute("data-patient-card")
        && element.nextElementSibling?.getAttribute("aria-label") === "Chẩn đoán AI"), true);
      assert.equal(await current.getByRole("button", { name: "Mở ảnh răng 1", exact: true }).isVisible(), true);
      await checkFrame(page);
      await page.getByRole("tab", { name: "AI hỗ trợ tư vấn online", exact: true }).click();
      const streams = await page.locator("video").evaluateAll(elements => elements.map(video => ({ streamId: video.srcObject.id, trackIds: video.srcObject.getVideoTracks().map(track => track.id), live: video.srcObject.getVideoTracks().every(track => track.readyState === "live") })));
      layouts.push({ width, ...layout, sameVideoElementsAndStreams: continuity, streams });
      await page.evaluate(() => { document.querySelectorAll('.doctor-call-tab-scroll').forEach(element => { element.scrollTop = 0; }); });
      await page.waitForTimeout(250); // Let the existing PrimeReact tab indicator settle before capture.
      await editor.blur();
      await page.screenshot({ path: resolve(output, `doctor-call-${width}.png`) });
    }
    await page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).click();
    await page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true }).waitFor();
    assert.equal(writes.filter(write => write.path === "/doctor/diagnose" || write.path.endsWith("/upload-pdf")).length, 0);
    await page.keyboard.press("Escape");
    const saveButton = page.getByRole("button", { name: "Hoàn tất ca", exact: true });
    await saveButton.click();
    const diagnosis = (await editor.inputValue()).trim();
    await page.getByText("Lưu kết luận và hoàn tất ca khám?", { exact: true }).waitFor();
    assert.equal(writes.filter(write => write.path === "/doctor/diagnose").length, 0);
    await page.waitForTimeout(300); // Capture the existing confirmation after its entrance transition.
    await page.screenshot({ path: resolve(output, "confirm-before-save.png") });
    await page.getByRole("button", { name: "Kiểm tra lại", exact: true }).click();
    assert.equal(writes.filter(write => write.path === "/doctor/diagnose").length, 0);
    await saveButton.click();
    await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
    await page.waitForURL('**/appointments?tab=completed&page=1');
    const saves = writes.filter(write => write.path === "/doctor/diagnose");
    assert.equal(saves.length, 1);
    assert.deepEqual(saves[0].body, { appointment_id: appointmentId, diagnosis });
    assert.equal(await page.evaluate(key => localStorage.getItem(key), draftKey), null);
    assert.equal(writes.filter(write => write.path === "/video/end").length, 1);
    assert.deepEqual(errors, []);
    await writeFile(resolve(output, "viewport-checks.json"), JSON.stringify(layouts, null, 2));
    await recordEvidence("layoutAndVideo", layouts);
    await recordEvidence("completionConfirmation", { prompt: "Lưu kết luận và hoàn tất ca khám?", diagnoseBeforeConfirm: 0, diagnoseAfterCancel: 0, diagnoseAfterAccept: saves.length, videoEndRequests: writes.filter(write => write.path === "/video/end").length });
  } finally { await browser.close(); }
});

test("reload offers recovery without overwriting server text, discard works, logout clears drafts on another route", { timeout: 90_000 }, async () => {
  const { browser, context, page, editor, writes, errors } = await fixture({ pendingDraft: "Nháp cục bộ cần khôi phục." });
  try {
    await page.getByRole("button", { name: /Khôi phục bản nháp lúc/ }).waitFor();
    await page.waitForFunction(text => document.querySelector("textarea")?.value === text, serverConclusion);
    assert.equal(await editor.inputValue(), serverConclusion);
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: resolve(output, "draft-recovery-prompt.png") });
    await page.getByRole("button", { name: /Khôi phục bản nháp lúc/ }).click();
    assert.equal(await editor.inputValue(), "Nháp cục bộ cần khôi phục.");
    await page.getByText(/Đã lưu nháp/).waitFor();
    page.on("dialog", dialog => dialog.accept());
    await page.reload();
    await page.getByRole("button", { name: /Khôi phục bản nháp lúc/ }).waitFor();
    await page.waitForFunction(text => document.querySelector("textarea")?.value === text, serverConclusion);
    await page.getByRole("button", { name: "Bỏ bản nháp", exact: true }).click();
    assert.equal(await editor.inputValue(), serverConclusion);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), draftKey), null);
    await editor.fill("Nháp cần xóa khi đăng xuất.");
    await page.getByText(/Đã lưu nháp/).waitFor();
    await page.getByRole("button", { name: "Về lịch hẹn", exact: true }).click();
    await page.getByRole("button", { name: "Rời trang", exact: true }).click();
    await page.waitForURL("**/appointments");
    await page.route("**/*logout=tele", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Logout fixture</title>" }));
    await page.getByRole("button", { name: "Menu tài khoản", exact: true }).click();
    await page.getByRole("menuitem", { name: "Đăng xuất", exact: true }).click();
    await page.waitForURL(/logout=tele/);
    const origin = (await context.storageState()).origins.find(origin => origin.origin === new URL(baseUrl).origin);
    assert.equal(origin?.localStorage.some(item => item.name === draftKey) ?? false, false);
    assert.equal(writes.filter(write => write.path === "/doctor/diagnose").length, 0);
    assert.deepEqual(errors, []);
    await recordEvidence("draftRecovery", { prompt: "Khôi phục bản nháp lúc HH:mm", serverTextBeforeRestore: serverConclusion, textAfterExplicitRestore: "Nháp cục bộ cần khôi phục.", serverTextAfterReload: serverConclusion, discardedDraftRemoved: true, draftsClearedOnLogout: true, diagnoseRequests: 0 });
  } finally { await browser.close(); }
});

test("save failure retains the local draft and retry uses the same save handler", { timeout: 90_000 }, async () => {
  const { browser, page, editor, allowSave } = await fixture({ failSave: true, noHistory: true });
  try {
    await page.waitForFunction(text => document.querySelector("textarea")?.value === text, serverConclusion);
    await page.getByRole("tab", { name: "Hồ sơ tư vấn online", exact: true }).click();
    assert.equal(await page.getByRole("button", { name: "Có ghi chú tiền sử", exact: true }).count(), 0);
    await editor.fill("Nháp cần giữ khi máy chủ lỗi.");
    await page.getByText(/Đã lưu nháp/).waitFor();
    await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
    await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Chưa xác nhận được kết quả lưu' }).waitFor();
    assert.ok(await page.evaluate(key => localStorage.getItem(key), draftKey));
    assert.equal(await editor.inputValue(), "Nháp cần giữ khi máy chủ lỗi.");
    allowSave();
    await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
    await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
    await page.waitForURL('**/appointments?tab=completed&page=1');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), draftKey), null);
  } finally { await browser.close(); }
});

test("loading and empty records keep completion guarded; editor grows within 2 to 8 lines", { timeout: 90_000 }, async () => {
  const { browser, page, editor } = await fixture({ noRecords: true, recordDelay: 1500 });
  try {
    await page.getByRole("tab", { name: /^Hồ sơ cũ(?: \(\d+\))?$/, exact: true }).click();
    await page.getByText("Chưa có lịch khám cũ đã hoàn thành.", { exact: true }).waitFor();
    const save = page.getByRole("button", { name: "Hoàn tất ca", exact: true });
    assert.equal(await save.isDisabled(), true);
    await editor.fill("Kết luận kiểm thử");
    const shortHeight = await editor.evaluate(element => element.getBoundingClientRect().height);
    await editor.fill(Array.from({ length: 12 }, (_, index) => `Dòng ${index + 1}`).join("\n"));
    const dimensions = await editor.evaluate(element => {
      const style = getComputedStyle(element);
      return { height: element.getBoundingClientRect().height, max: parseFloat(style.lineHeight) * 8 + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth), scrollable: element.scrollHeight > element.clientHeight };
    });
    assert.ok(dimensions.height > shortHeight);
    assert.ok(dimensions.height <= dimensions.max);
    assert.ok(Math.abs(dimensions.height - dimensions.max) <= 1);
    assert.equal(dimensions.scrollable, true);
    await recordEvidence("textareaGrowth", { shortHeight, eightLineHeight: dimensions.height, eightLineLimit: dimensions.max, scrollsBeyondEightLines: dimensions.scrollable });
    await checkFrame(page);
    await editor.fill(" \n");
    assert.equal(await save.isDisabled(), true);
  } finally { await browser.close(); }
});

test("record errors offer retry and keep completion disabled until the existing query recovers", { timeout: 90_000 }, async () => {
  const { browser, page, editor, recoverRecords } = await fixture({ recordError: true });
  try {
    await page.getByRole("tab", { name: /^Hồ sơ cũ(?: \(\d+\))?$/, exact: true }).click();
    await page.getByRole("region", { name: "Hồ sơ cũ", exact: true }).getByText("Không tải được lịch khám cũ.", { exact: true }).waitFor();
    const save = page.getByRole("button", { name: "Hoàn tất ca", exact: true });
    assert.equal(await save.isDisabled(), true);
    assert.equal(await editor.isDisabled(), true);
    await joinCall(page);
    await page.getByRole("tab", { name: "AI hỗ trợ tư vấn online", exact: true }).click();
    const bulk = page.getByRole("button", { name: "Dùng toàn bộ gợi ý", exact: true });
    await bulk.nth(1).waitFor();
    assert.deepEqual(await bulk.evaluateAll(buttons => buttons.map(button => button.disabled)), [true, true]);
    await page.getByRole("tab", { name: /^Hồ sơ cũ(?: \(\d+\))?$/, exact: true }).click();
    const retryConclusion = page.getByRole("button", { name: "Thử lại kết luận", exact: true });
    await retryConclusion.waitFor();
    recoverRecords();
    await page.getByRole("button", { name: "Thử lại lịch khám cũ", exact: true }).click();
    await retryConclusion.click();
    await page.waitForFunction(text => document.querySelector("textarea")?.value === text, serverConclusion);
    await page.locator('[data-history-appointment-id="previous-visit"]').waitFor();
    assert.equal(await save.isEnabled(), true);
    await page.getByRole("tab", { name: "AI hỗ trợ tư vấn online", exact: true }).click();
    assert.deepEqual(await bulk.evaluateAll(buttons => buttons.map(button => button.disabled)), [false, false]);
  } finally { await browser.close(); }
});
