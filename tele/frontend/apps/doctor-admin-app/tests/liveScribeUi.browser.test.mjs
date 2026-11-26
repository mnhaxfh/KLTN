import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { appointmentId, draftKey, fixture, fixtureItem, joinCall, serverConclusion } from "./fixtures/callScreenFixture.mjs";

const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/call-screen");
const report = {};
async function evidence(key, value) {
  report[key] = value;
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, "phase2-evidence.json"), JSON.stringify(report, null, 2));
}
const card = page => page.locator("[data-ai-insight-card]");
const insertAll = region => region.getByRole("button", { name: "Dùng toàn bộ gợi ý", exact: true });
const conclusion = page => page.locator(".conclusion-panel");
async function waitGroups(page, count) {
  await page.waitForFunction(expected => {
    const groups = [...document.querySelectorAll("[data-ai-group]")];
    return groups.length === 6 && groups.filter(group => group.querySelector("[data-insight-line-key]")).length === expected;
  }, count);
}
async function menu(page, label, action) {
  const button = card(page).getByRole("button", { name: "Thao tác " + label, exact: true });
  await button.click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

test("four AI states at 375/768/1280, multiple items, line highlights and transcript above the AI summary", { timeout: 120_000 }, async () => {
  const f = await fixture({ scribeMode: "empty", emptyTranscript: true, reducedMotion: "reduce" });
  const { page, editor } = f;
  try {
    await joinCall(page);
    await card(page).getByText("AI đang lắng nghe…", { exact: true }).waitFor();
    assert.equal(await card(page).getByText("Đang lắng nghe", { exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Ghi chép cuộc gọi (0)", exact: true }).getAttribute("aria-expanded"), "false");
    const videos = await page.locator("video").elementHandles();
    await page.evaluate(() => { window.__phase2Streams = [...document.querySelectorAll("video")].map(video => video.srcObject); });
    const snapshots = [];
    for (const [mode, count] of [["empty", 0], ["partial", 2], ["full", 6], ["locked", 6]]) {
      if (mode !== "empty") f.setScribe(mode);
      await waitGroups(page, count);
      if (mode === "empty") {
        await card(page).getByRole("heading", { name: "AI tóm tắt", exact: true }).waitFor();
        await card(page).getByText("AI đang lắng nghe…", { exact: true }).waitFor();
        assert.equal(await insertAll(conclusion(page)).isDisabled(), true);
        assert.equal(await insertAll(card(page)).count(), 0);
      }
      if (mode === "full") {
        f.setTranscript(1);
        const notes = page.getByRole("button", { name: "Ghi chép cuộc gọi (1)", exact: true });
        await notes.waitFor();
        assert.equal(await notes.getAttribute("aria-expanded"), "false");
      }
      if (mode === "partial") {
        const symptoms = card(page).getByRole("region", { name: "Triệu chứng", exact: true });
        await page.waitForFunction(() => document.querySelector('[data-ai-insight-card] [aria-live="polite"]')?.textContent === "AI thêm 3 dòng: Triệu chứng, Chẩn đoán sơ bộ");
        assert.equal(await symptoms.locator("li.bg-primary-soft").count(), 2);
        assert.equal(await symptoms.locator("[data-insight-line-key]").count(), 2);
        const animation = await card(page).locator('[aria-label="Trạng thái trợ lý AI"] > :first-child').evaluate(element => getComputedStyle(element).animationName);
        assert.equal(animation, "none");
      }
      if (mode === "locked") {
        await card(page).getByText("Bác sĩ sửa", { exact: true }).waitFor();
        assert.equal(await card(page).getByLabel("Đã khóa", { exact: true }).count(), 1);
        const group = card(page).getByRole("region", { name: "Triệu chứng", exact: true });
        assert.equal(await group.evaluate(element => getComputedStyle(element).backgroundColor), "rgba(0, 0, 0, 0)");
      }
      if (count) await card(page).getByRole("heading", { name: "AI tóm tắt " + (count + 1) + " dòng", exact: true }).waitFor();
      assert.equal(await editor.inputValue(), serverConclusion);
      assert.equal(await card(page).evaluate(element => element.previousElementSibling?.getAttribute("aria-label")), "Transcript cuộc gọi");
      assert.equal(await card(page).getByText("Câu hỏi gợi ý", { exact: true }).count(), 0);
      for (const question of f.getScribe().suggested_questions) {
        assert.equal(await card(page).getByText(question, { exact: true }).count(), 0);
      }
      assert.equal(await card(page).getByText("Chưa có ghi chép.", { exact: true }).count(), 0);
      assert.equal(await card(page).getByText(/Độ tin cậy|confidence|%/i).count(), 0);
      for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => { document.querySelectorAll(".doctor-call-tab-scroll,.doctor-call-media").forEach(element => { element.scrollTop = 0; }); });
        await editor.blur();
        const groups = await card(page).locator("[data-ai-group]").evaluateAll(elements => elements.map(element => {
          const bounds = element.getBoundingClientRect();
          return { key: element.dataset.aiGroup, x: bounds.x, y: bounds.y };
        }));
        assert.deepEqual(groups.map(group => group.key), ["chan_doan_so_bo", "huong_dieu_tri", "trieu_chung", "tien_su", "kham_lam_sang", "ket_luan"]);
        assert.equal(new Set(groups.map(group => group.x)).size, 2);
        assert.equal(new Set(groups.map(group => group.y)).size, 3);
        assert.equal(await card(page).getByRole("button", { name: "Quay lại", exact: true }).count(), 0);
        assert.equal(await card(page).getByRole("button", { name: /^Chèn / }).count(), 0);
        if (count) {
          const rows = card(page).locator('[data-ai-group="trieu_chung"] [data-insight-line-key]');
          assert.ok(await rows.evaluateAll(([first, second]) =>
            second.getBoundingClientRect().top - first.getBoundingClientRect().bottom <= 4));
        }
        const smallButtons = await card(page).getByRole("button").evaluateAll(elements => elements.map(element => {
          const bounds = element.getBoundingClientRect();
          return { label: element.getAttribute("aria-label") || element.textContent, width: bounds.width, height: bounds.height };
        }));
        assert.ok(smallButtons.every(button => button.width >= 44 && button.height >= 44), JSON.stringify(smallButtons));
        const summary = page.getByRole("button", { name: "Tóm tắt từ transcript", exact: true });
        if (width < 768) await page.getByRole("button", { name: "Mở kết luận", exact: true }).click();
        assert.equal(await summary.getAttribute("title"), "Tóm tắt từ transcript");
        assert.equal(await summary.locator("span.sr-only").evaluate(element => getComputedStyle(element).position), width >= 1280 ? "static" : "absolute");
        const bulk = insertAll(conclusion(page));
        const bounds = await bulk.boundingBox();
        assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44);
        assert.equal(await bulk.isEnabled(), count > 0);
        if (width < 768) {
          await page.getByRole("button", { name: "Đóng kết luận", exact: true }).click();
          assert.equal(await bulk.isVisible(), false);
        }
        await page.screenshot({ path: resolve(output, "ai-" + mode + "-" + width + ".png") });
        const frame = await page.evaluate(([remote, local]) => {
          const elements = [...document.querySelectorAll("video")];
          const save = document.querySelector('button[aria-label="Hoàn tất ca"]').getBoundingClientRect();
          return { noHorizontalScroll: document.documentElement.scrollWidth <= innerWidth, noPageScroll: document.documentElement.scrollHeight <= innerHeight,
            saveVisible: save.top >= 0 && save.bottom <= innerHeight,
            sameVideosAndStreams: elements[0] === remote && elements[1] === local && elements.every((video, index) => video.srcObject === window.__phase2Streams[index] && video.srcObject.getVideoTracks().every(track => track.readyState === "live")) };
        }, videos);
        assert.deepEqual(frame, { noHorizontalScroll: true, noPageScroll: true, saveVisible: true, sameVideosAndStreams: true });
        snapshots.push({ mode, width, groups: count, ...frame });
      }
      if (mode === "partial") {
        await page.waitForFunction(() => ![...document.querySelectorAll("li[data-insight-line-key]")].some(element => element.classList.contains("bg-primary-soft")));
      }
    }
    assert.equal(f.writes.filter(write => write.path.includes("live-scribe")).length, 0);
    assert.deepEqual(f.errors, []);
    await evidence("screenshotsAndFrames", snapshots);
    await evidence("lineHighlightAndAccessibility", { batchedAnnouncement: "AI thêm 3 dòng: Triệu chứng, Chẩn đoán sơ bộ", highlightExpires: true, reducedMotion: true, noConfidence: true, hidesSuggestedQuestions: true, transcriptFirst: true });
  } finally { await f.browser.close(); }
});

test("AI autofill replaces its own text, pauses for A4 and saves the reviewed text during a newer update", { timeout: 120_000 }, async () => {
  const f = await fixture({ withoutSavedConclusion: true, scribeMode: "empty" });
  const { page, editor } = f;
  try {
    await joinCall(page);
    await waitGroups(page, 0);
    const empty = f.getScribe().draft;
    const update = text => f.changeScribe({ draft: { ...empty, chan_doan_so_bo: [fixtureItem(text)] } });
    const expectText = text => page.waitForFunction(value => document.querySelector("textarea")?.value === value, text);
    update("Bản AI đầu tiên.");
    await expectText("Chẩn đoán: Bản AI đầu tiên.");
    assert.equal(await insertAll(page).count(), 0);
    f.setScribe("full");
    await page.waitForFunction(() => document.querySelector("textarea")?.value.includes("Kết luận: Cần đối chiếu"));
    await page.setViewportSize({ width: 768, height: 1024 });
    assert.ok(await editor.evaluate(node => node.scrollHeight > node.clientHeight && getComputedStyle(node).overflowY === "auto"));
    await page.setViewportSize({ width: 1280, height: 900 });
    update("Bản AI tiếp theo.");
    await expectText("Chẩn đoán: Bản AI tiếp theo.");
    assert.equal(f.writes.filter(write => write.path === "/doctor/diagnose").length, 0);

    await page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
    await preview.waitFor();
    update("Bản AI lúc xem A4.");
    await card(page).getByText("Bản AI lúc xem A4.", { exact: true }).waitFor();
    assert.equal(await editor.inputValue(), "Chẩn đoán: Bản AI tiếp theo.");
    await page.keyboard.press("Escape");
    await preview.waitFor({ state: "hidden" });
    await expectText("Chẩn đoán: Bản AI lúc xem A4.");

    await page.getByRole("button", { name: "Hoàn tất ca", exact: true }).click();
    const confirm = page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true });
    await confirm.waitFor();
    update("Bản AI lúc xác nhận lưu.");
    await card(page).getByText("Bản AI lúc xác nhận lưu.", { exact: true }).waitFor();
    assert.equal(await editor.inputValue(), "Chẩn đoán: Bản AI lúc xem A4.");
    await confirm.click();
    await page.waitForURL("**/appointments?tab=completed&page=1");
    assert.deepEqual(f.writes.filter(write => write.path === "/doctor/diagnose").map(write => write.body.diagnosis),
      ["Chẩn đoán: Bản AI lúc xem A4."]);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("manual text beats a late AI response and an intentionally cleared draft survives reload", { timeout: 90_000 }, async () => {
  const f = await fixture({ withoutSavedConclusion: true, scribeMode: "partial" });
  const { page, editor } = f;
  try {
    await joinCall(page);
    await page.waitForFunction(() => document.querySelector("textarea")?.value.includes("Chảy máu lợi khi chải răng."));
    f.setScribe("full");
    await editor.fill("Nội dung bác sĩ đang sửa.");
    await waitGroups(page, 6);
    assert.equal(await editor.inputValue(), "Nội dung bác sĩ đang sửa.");
    await editor.fill("");
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) || "null")?.cleared === true, draftKey);
    f.setScribe("partial");
    await waitGroups(page, 2);
    assert.equal(await editor.inputValue(), "");
    await page.reload();
    await joinCall(page);
    await waitGroups(page, 2);
    const restore = page.getByRole("button", { name: /^Khôi phục bản nháp lúc/ });
    await restore.waitFor();
    assert.equal(await editor.inputValue(), "");
    await restore.click();
    f.setScribe("full");
    await waitGroups(page, 6);
    assert.equal(await editor.inputValue(), "");
    assert.equal(await insertAll(page).count(), 0);
    assert.equal(f.writes.filter(write => write.path === "/doctor/diagnose").length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("an over-limit AI draft stays readable without replacing a manually edited conclusion", { timeout: 90_000 }, async () => {
  const f = await fixture({ withoutSavedConclusion: true, scribeMode: "empty" });
  const { page, editor } = f;
  try {
    await joinCall(page);
    const long = "Dòng đầu.\nDòng tiếp theo. " + "a".repeat(10_001);
    f.changeScribe({ draft: { ...f.getScribe().draft, trieu_chung: [fixtureItem(long)], tien_su: [fixtureItem("Đã từng điều trị nha chu.")] } });
    await waitGroups(page, 2);
    assert.equal(await editor.inputValue(), "");
    const symptoms = card(page).getByRole("region", { name: "Triệu chứng", exact: true });
    const text = symptoms.getByText(long, { exact: true });
    await text.waitFor();
    for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      assert.deepEqual(await text.evaluate(node => {
        const style = getComputedStyle(node);
        const range = document.createRange();
        range.selectNodeContents(node);
        const panel = node.closest(".doctor-call-tab-scroll");
        return { intact: node.textContent.includes("\n"), wrapped: range.getClientRects().length > 2,
          font: style.fontSize, whiteSpace: style.whiteSpace, overflow: panel.scrollWidth > panel.clientWidth };
      }), { intact: true, wrapped: true, font: "14px", whiteSpace: "pre-wrap", overflow: false });
      const lastGroup = card(page).getByRole("region", { name: "Kết luận (gợi ý)", exact: true });
      await lastGroup.scrollIntoViewIfNeeded();
      assert.ok(await lastGroup.evaluate(node => {
        const panel = node.closest(".doctor-call-tab-scroll");
        return panel.scrollTop > 0 && node.getBoundingClientRect().top < panel.getBoundingClientRect().bottom;
      }));
    }
    await editor.fill("Tiền sử: Đã từng điều trị nha chu.");
    f.setScribe("partial");
    await card(page).getByRole("region", { name: "Tiền sử", exact: true }).getByText("Chưa có gợi ý", { exact: true }).waitFor();
    assert.equal(await editor.inputValue(), "Tiền sử: Đã từng điều trị nha chu.");
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("editing the conclusion while transcript summarization is pending preserves the newer text", { timeout: 90_000 }, async () => {
  const f = await fixture({ holdSummary: true });
  const { page, editor } = f;
  try {
    await joinCall(page);
    await editor.fill("Kết luận trước khi yêu cầu tóm tắt.");
    await page.getByRole("button", { name: "Tóm tắt từ transcript", exact: true }).click();
    await page.getByRole("button", { name: "Thay thế", exact: true }).click();
    await editor.fill("Kết luận mới do bác sĩ sửa.");
    f.releaseSummary();
    await page.getByText("Đã giữ nội dung bác sĩ vừa sửa", { exact: true }).waitFor();
    assert.equal(await editor.inputValue(), "Kết luận mới do bác sĩ sửa.");
    assert.equal(f.writes.filter(write => write.path === "/doctor/diagnose").length, 0);
  } finally { f.releaseSummary(); await f.browser.close(); }
});

test("identical six-group insertion from both bulk buttons and edit/lock actions", { timeout: 120_000 }, async () => {
  const f = await fixture({ scribeMode: "full" });
  const { page, editor } = f;
  try {
    await joinCall(page);
    await waitGroups(page, 6);
    const existing = "Kết luận tự gõ.";
    const expected = [
      existing,
      "Triệu chứng: Chảy máu lợi khi chải răng.\nTriệu chứng xuất hiện trong vài ngày.",
      "Tiền sử: Đã từng điều trị nha chu.",
      "Khám lâm sàng: Ghi nhận biểu hiện qua trao đổi video.",
      "Chẩn đoán: Cần đánh giá thêm tình trạng lợi.",
      "Hướng điều trị: Bác sĩ sẽ kiểm tra và thống nhất kế hoạch.",
      "Kết luận: Cần đối chiếu triệu chứng và thăm khám trực tiếp.",
    ].join("\n\n");
    await editor.fill(existing);
    await insertAll(card(page)).click();
    assert.equal(await editor.inputValue(), expected);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "Mở kết luận", exact: true }).click();
    await editor.fill(existing);
    const sheet = page.getByRole("dialog", { name: "Kết luận của bác sĩ", exact: true });
    await insertAll(sheet).click();
    assert.equal(await editor.inputValue(), expected);
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: resolve(output, "conclusion-inserted-375.png"), animations: "disabled" });
    await sheet.getByRole("button", { name: "Đóng kết luận", exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 900 });
    await menu(page, "Tiền sử", "Sửa");
    const dialog = page.getByRole("dialog");
    const field = dialog.getByRole("textbox", { name: "Sửa Tiền sử", exact: true });
    await field.fill("Tiền sử do bác sĩ nhập.");
    f.conflictNextEdit();
    await dialog.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await dialog.getByRole("alert").filter({ hasText: "CHƯA được lưu" }).waitFor();
    await card(page).getByText("Nội dung cập nhật từ phiên khác.", { exact: true }).waitFor();
    assert.equal(await field.inputValue(), "Tiền sử do bác sĩ nhập.");
    await dialog.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await card(page).getByText("Tiền sử do bác sĩ nhập.", { exact: true }).waitFor();
    assert.ok(f.getScribe().locked_fields.includes("tien_su"));
    await editor.fill(existing);
    await insertAll(conclusion(page)).click();
    assert.equal(await editor.inputValue(), expected.replace("Đã từng điều trị nha chu.", "Tiền sử do bác sĩ nhập."));
    await menu(page, "Tiền sử", "Mở khóa");
    await page.waitForFunction(() => !document.querySelector('[data-ai-insight-card] section[aria-label="Tiền sử"] [aria-label="Đã khóa"]'));
    assert.equal(f.getScribe().locked_fields.includes("tien_su"), false);
    await menu(page, "Tiền sử", "Sửa");
    await dialog.getByRole("textbox", { name: "Sửa Tiền sử", exact: true }).fill("");
    await dialog.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await card(page).getByRole("region", { name: "Tiền sử", exact: true }).getByText("Chưa có gợi ý", { exact: true }).waitFor();
    await menu(page, "Tiền sử", "Mở khóa");
    await card(page).getByRole("region", { name: "Tiền sử", exact: true }).getByLabel("Đã khóa", { exact: true }).waitFor({ state: "hidden" });
    const editsBeforeLock = f.writes.filter(write => write.body.operation === "edit").length;
    await menu(page, "Triệu chứng", "Khóa");
    await dialog.getByRole("textbox", { name: "Sửa Triệu chứng", exact: true }).waitFor();
    assert.equal(f.writes.filter(write => write.body.operation === "edit").length, editsBeforeLock);
    await dialog.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await card(page).getByRole("region", { name: "Triệu chứng", exact: true }).getByLabel("Đã khóa", { exact: true }).waitFor();
    assert.equal(f.writes.filter(write => write.path === "/doctor/diagnose").length, 0);
    assert.deepEqual(f.errors, []);
    await evidence("insertionAndEditing", { allSections: ["trieu_chung", "tien_su", "kham_lam_sang", "chan_doan_so_bo", "huong_dieu_tri", "ket_luan"], sameTextFromBothButtons: true, conflictPreservesLocalText: true, editLocks: true, unlockWorks: true, emptyLockedGroupCanBeUnlocked: true, clinicalSaveRequests: 0 });
  } finally { await f.browser.close(); }
});

test("both buttons insert a draft containing only symptoms or only history", { timeout: 45_000 }, async () => {
  const f = await fixture({ scribeMode: "empty" });
  const { page, editor } = f;
  try {
    await joinCall(page);
    const writesAfterJoin = [...f.writes];
    const empty = f.getScribe().draft;
    for (const [field, label] of [["trieu_chung", "Triệu chứng"], ["tien_su", "Tiền sử"]]) {
      f.changeScribe({ draft: { ...empty, [field]: [fixtureItem("Nội dung kiểm thử.")] } });
      await card(page).locator(`[data-ai-group="${field}"]`).getByText("Nội dung kiểm thử.", { exact: true }).waitFor();
      for (const region of [card(page), conclusion(page)]) {
        await editor.fill("");
        await insertAll(region).click();
        assert.equal(await editor.inputValue(), label + ": Nội dung kiểm thử.");
      }
    }
    assert.deepEqual(f.writes, writesAfterJoin);
  } finally { await f.browser.close(); }
});

test("both bulk buttons accept 10000 code points and reject overflow without changing the draft", { timeout: 90_000 }, async () => {
  const f = await fixture({ scribeMode: "empty" });
  const { page, editor } = f;
  const sections = [
    ["trieu_chung", "Triệu chứng", "a".repeat(42)],
    ["tien_su", "Tiền sử", "b".repeat(43)],
    ["kham_lam_sang", "Khám lâm sàng", "c".repeat(43)],
    ["chan_doan_so_bo", "Chẩn đoán", "d".repeat(41)],
    ["huong_dieu_tri", "Hướng điều trị", "e".repeat(41)],
    ["ket_luan", "Kết luận", "f".repeat(42)],
  ];
  const formatted = sections.map(([, label, value]) => "\n\n" + label + ": " + value);
  const suffix = formatted.join("");
  const exactDraft = "\u{1F9B7}" + "x".repeat(9_999 - suffix.length);
  const reviewedDraft = "\u{1F9B7}" + "x".repeat(9_832);
  assert.equal([...(reviewedDraft + formatted.slice(3).join(""))].length, 10_000);
  assert.equal([...(reviewedDraft + suffix)].length, 10_171);
  try {
    await joinCall(page);
    f.changeScribe({ draft: Object.fromEntries(sections.map(([field, , value]) => [field, [fixtureItem(value)]])) });
    await waitGroups(page, 6);
    const save = page.getByRole("button", { name: "Hoàn tất ca", exact: true });
    for (const region of [card(page), conclusion(page)]) {
      await editor.fill(exactDraft);
      await insertAll(region).click();
      assert.equal(await editor.inputValue(), exactDraft + suffix);
      assert.equal([...(await editor.inputValue())].length, 10_000);
      assert.equal(await save.isEnabled(), true);

      for (const rejected of [exactDraft + "x", reviewedDraft]) {
        await editor.fill(rejected);
        await insertAll(region).click();
        await page.getByText("Kết luận tối đa 10.000 ký tự. Hãy rút gọn nội dung trước khi chèn.", { exact: true }).last().waitFor();
        assert.equal(await editor.inputValue(), rejected);
      }
    }
    assert.equal(f.writes.filter(write => write.path === "/doctor/diagnose").length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("over-limit typing, paste, restored draft and transcript summary block save until shortened", { timeout: 90_000 }, async () => {
  const atLimit = "\u{1F9B7}" + "x".repeat(9_999);
  const tooLong = atLimit + "x";
  const f = await fixture({ pendingDraft: tooLong });
  const { page, editor, writes } = f;
  try {
    await joinCall(page);
    const save = page.getByRole("button", { name: "Hoàn tất ca", exact: true });
    const invalid = conclusion(page).getByRole("alert").filter({ hasText: "Kết luận tối đa 10.000 ký tự." });
    async function assertBlocked(expected) {
      await invalid.waitFor();
      assert.equal(await editor.inputValue(), expected);
      assert.equal(await editor.getAttribute("aria-invalid"), "true");
      assert.equal(await save.isDisabled(), true);
      assert.equal(writes.filter(write => ["/doctor/diagnose", "/video/end"].includes(write.path)).length, 0);
    }

    await page.getByRole("button", { name: /^Khôi phục bản nháp lúc/ }).click();
    await assertBlocked(tooLong);

    await editor.fill(atLimit);
    assert.equal(await save.isEnabled(), true);
    await editor.evaluate(element => element.setSelectionRange(element.value.length, element.value.length));
    await editor.press("x");
    await assertBlocked(tooLong);

    await editor.fill("");
    await editor.evaluate((element, text) => {
      element.focus();
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      const paste = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
      // Synthetic paste has no browser default action. Use Chromium's native edit path.
      if (element.dispatchEvent(paste)) document.execCommand("insertText", false, text);
    }, tooLong);
    await assertBlocked(tooLong);

    await editor.fill(atLimit);
    await page.getByRole("button", { name: "Tóm tắt từ transcript", exact: true }).click();
    await page.getByRole("button", { name: "Chèn vào cuối", exact: true }).click();
    await assertBlocked(atLimit + "\n\nKết luận từ tóm tắt kiểm thử.");

    await editor.fill("  " + atLimit + "  ");
    await invalid.waitFor({ state: "hidden" });
    assert.equal(await save.isEnabled(), true);
    await save.click();
    await page.getByRole("button", { name: "Lưu & hoàn tất ca", exact: true }).click();
    await page.waitForURL("**/appointments?tab=completed&page=1");
    assert.deepEqual(writes.filter(write => write.path === "/doctor/diagnose").map(write => write.body),
      [{ appointment_id: appointmentId, diagnosis: atLimit }]);
    assert.equal(writes.filter(write => write.path === "/video/end").length, 1);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("first-fetch skeleton, error/retry, deferred resume and final state retain the existing controller", { timeout: 90_000 }, async () => {
  const f = await fixture({ scribeMode: "empty", emptyTranscript: true, holdScribe: true, scribeError: true });
  const { page } = f;
  try {
    await joinCall(page);
    await card(page).getByRole("status", { name: "Đang tải bản nháp AI", exact: true }).waitFor();
    f.releaseScribe();
    await card(page).getByRole("alert").filter({ hasText: "Không tải được bản nháp" }).waitFor();
    f.setScribeError(false);
    await card(page).getByRole("button", { name: "Tải lại bản nháp", exact: true }).click();
    await card(page).getByText("AI đang lắng nghe…", { exact: true }).waitFor();
    f.changeScribe({ status: "waiting_quota", retry_after_sec: 3, consecutive_deferrals: 1, deferral_limit_reached: true, can_resume: true });
    await card(page).getByRole("button", { name: "Thử lại", exact: true }).click();
    await card(page).getByText("AI đang lắng nghe…", { exact: true }).waitFor();
    assert.ok(f.writes.some(write => write.body.operation === "resume"));
    f.changeScribe({ final: true });
    await card(page).getByText("Đã chốt bản nháp", { exact: true }).waitFor();
    const reads = f.scribeReads.length;
    await page.waitForTimeout(2100); // More than one existing 1750ms polling interval.
    assert.equal(f.scribeReads.length, reads);
    await evidence("loadingAndRetry", { firstFetchSkeleton: true, errorRetry: true, resumeOperation: true, finalStopsPolling: true });
  } finally { f.releaseScribe(); await f.browser.close(); }
});

test("transcript starts collapsed empty, follows only at bottom and offers Xuống cuối when scrolled up", { timeout: 90_000 }, async () => {
  const f = await fixture({ scribeMode: "partial", emptyTranscript: true, reducedMotion: "reduce" });
  const { page } = f;
  try {
    await joinCall(page);
    await page.getByRole("button", { name: "Ghi chép cuộc gọi (0)", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Ghi chép cuộc gọi (0)", exact: true }).getAttribute("aria-expanded"), "false");
    f.setTranscript(35);
    const notes = page.getByRole("button", { name: "Ghi chép cuộc gọi (35)", exact: true });
    await notes.waitFor();
    assert.equal(await notes.getAttribute("aria-expanded"), "false");
    await notes.click();
    const transcript = page.getByRole("region", { name: "Nội dung transcript", exact: true });
    await page.waitForFunction(() => { const element = document.querySelector('[aria-label="Nội dung transcript"]'); return element?.scrollTop > 0 && element.scrollHeight - element.clientHeight - element.scrollTop <= 32; });
    await transcript.evaluate(element => { element.scrollTop = 0; element.dispatchEvent(new Event("scroll", { bubbles: true })); });
    f.setTranscript(36);
    await page.getByRole("button", { name: "Xuống cuối (1)", exact: true }).waitFor();
    assert.equal(await transcript.evaluate(element => element.scrollTop), 0);
    await page.getByRole("button", { name: "Xuống cuối (1)", exact: true }).click();
    await page.waitForFunction(() => { const element = document.querySelector('[aria-label="Nội dung transcript"]'); return element && element.scrollHeight - element.clientHeight - element.scrollTop <= 32; });
    f.setTranscript(37);
    await page.getByRole("button", { name: "Ghi chép cuộc gọi (37)", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: /^Xuống cuối/ }).count(), 0);
    assert.ok(await transcript.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop <= 32));
    assert.deepEqual(f.errors, []);
    await evidence("transcript", { initiallyCollapsedWhenEmpty: true, scrolledUpPositionPreserved: true, newLineButton: true, resumesFollowAtBottom: true });
  } finally { await f.browser.close(); }
});
