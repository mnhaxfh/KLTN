import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixture } from "./fixtures/callScreenFixture.mjs";

const output = resolve(process.env.CALL_SCREEN_OUTPUT || "test-results/consultation-report-a4");

async function openReport(page) {
  await page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Phiếu tư vấn A4", exact: true });
  await dialog.getByRole("heading", { name: "PHIẾU KẾT QUẢ TƯ VẤN TRỰC TUYẾN", exact: true }).waitFor();
  await page.waitForFunction(() => {
    const button = document.querySelector('button[aria-label="In tờ A4"]');
    return button && !button.disabled;
  });
  await page.evaluate(() => document.fonts.ready);
  return dialog;
}

async function holdFonts(page) {
  await page.evaluate(() => {
    const ready = new Promise(resolve => { window.__releaseReportFonts = resolve; });
    window.__reportFontWaits = 0;
    Object.defineProperty(document.fonts, "ready", {
      configurable: true,
      get() { window.__reportFontWaits++; return ready; },
    });
  });
}

test("Phiếu A4 dùng font đóng gói cho cả chữ có dấu trên màn hình và bản in", { timeout: 90_000 }, async () => {
  const { browser, page, errors } = await fixture();
  try {
    const dialog = await openReport(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    for (const [width, height] of [[375, 812], [768, 1024], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      for (const media of ["screen", "print"]) {
        await page.emulateMedia({ media });
        await page.evaluate(async () => {
          document.querySelector("[data-consultation-report]").getBoundingClientRect();
          await document.fonts.ready;
          await new Promise(requestAnimationFrame);
        });
        const document = await cdp.send("DOM.getDocument");
        for (const selector of [".a4-sheet-dialog h1", "[data-consultation-report] h2"]) {
          const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: document.root.nodeId, selector });
          const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
          assert.ok(fonts.length > 0, `Có glyph tại ${width}px/${media}`);
          assert.ok(fonts.every(font => font.isCustomFont && /Inter/.test(font.familyName)), JSON.stringify({ width, media, fonts }));
        }
      }
    }
    await page.emulateMedia({ media: "screen" });
    await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
    await page.getByRole("button", { name: "Lưu phiếu tư vấn", exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("In A4 chờ font tải xong trước khi mở hộp thoại in", { timeout: 60_000 }, async () => {
  const { browser, page, errors } = await fixture();
  try {
    const dialog = await openReport(page);
    await holdFonts(page);
    await page.evaluate(() => { window.__reportPrints = 0; window.print = () => { window.__reportPrints++; }; });
    await dialog.getByRole("button", { name: "In tờ A4", exact: true }).click();
    await page.waitForFunction(() => window.__reportFontWaits > 0);
    await dialog.getByRole("button", { name: "In tờ A4", exact: true }).click();
    assert.equal(await page.evaluate(() => window.__reportPrints), 0);
    await page.evaluate(() => window.__releaseReportFonts());
    await page.waitForFunction(() => window.__reportPrints === 1);
    await holdFonts(page);
    await dialog.getByRole("button", { name: "In tờ A4", exact: true }).click();
    await page.waitForFunction(() => window.__reportFontWaits > 0);
    await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
    await page.evaluate(async () => {
      window.__releaseReportFonts();
      await new Promise(requestAnimationFrame);
    });
    assert.equal(await page.evaluate(() => window.__reportPrints), 1, "Đóng phiếu đang chờ font không in trang nền");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("Xuất PDF thật chờ font trước khi chụp và gửi file vào đúng hồ sơ", { timeout: 90_000 }, async () => {
  const f = await fixture();
  const { browser, page, errors } = f;
  try {
    const uploads = [];
    await page.route("**/medical-records/current-record/upload-pdf", async route => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const body = route.request().postDataBuffer();
      assert.ok(body);
      const start = body.indexOf("%PDF-");
      const end = body.indexOf("%%EOF", start);
      assert.ok(start >= 0 && end > start, "Gửi PDF thật trong multipart");
      uploads.push(body.subarray(start, end + 5));
      const version = body.toString().match(/name="source_version"\r\n\r\n([^\r]+)/)?.[1];
      assert.ok(version, "PDF carries its captured source version");
      f.setRecord({ pdf_url: "/stored/report.pdf", pdf_status: "ready", pdf_source_version: version });
      return route.fulfill({ headers, json: f.getRecord() });
    });
    const dialog = await openReport(page);
    await holdFonts(page);
    await dialog.getByRole("button", { name: "Tạo và lưu PDF", exact: true }).click();
    await page.waitForFunction(() => window.__reportFontWaits > 0);
    assert.equal(uploads.length, 0);
    await page.evaluate(() => window.__releaseReportFonts());
    await dialog.locator("iframe").waitFor();
    assert.equal(uploads.length, 1);
    assert.ok(uploads[0].length > 10_000 && uploads[0].length < 10 * 1024 * 1024);
    await mkdir(output, { recursive: true });
    await writeFile(resolve(output, "phieu-a4-xuat-tu-trinh-duyet.pdf"), uploads[0]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
