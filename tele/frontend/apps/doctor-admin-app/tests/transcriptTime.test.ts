import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { buildTranscriptCopyText, formatTranscriptTime, UNKNOWN_TRANSCRIPT_TIME, transcriptGapText } from "../src/lib/transcriptTime.ts";

const start = Date.parse("2026-10-29T05:43:35.987Z") / 1000;

test('cảnh báo còn sau phục hồi và theo bản sao chép, không biến thành lời thoại', () => {
  const gap = { event_id: 'gap-a', speaker: 'patient' as const, start_ts: start, end_ts: start + 1,
    gap_count: 2, dropped_frames: 100, dropped_duration_ms: 2000, recovered: true };
  assert.match(transcriptGapText(gap), /có thể thiếu.*2 đợt quá tải/);
  assert.match(transcriptGapText(gap), /Đã tiếp tục nhận âm thanh/);
  assert.match(buildTranscriptCopyText([], 'Kiểm thử', 'Giờ khám', [gap]), /có thể thiếu/);
  assert.doesNotMatch(buildTranscriptCopyText([], 'Kiểm thử', 'Giờ khám'), /có thể thiếu/);
  assert.match(transcriptGapText({ ...gap, recovered: false }), /Chưa xác nhận/);
});

test("timestamp agent dạng Unix giây hiển thị đúng thời điểm tại Việt Nam", () => {
  assert.deepEqual(formatTranscriptTime(start), {
    iso: "2026-10-29T05:43:35.987Z", dayKey: "2026-10-29", date: "29/10/2026",
    time: "12:43:35", full: "29/10/2026 12:43:35",
  });
});

test("phần giây thập phân không đẩy đoạn thoại sang phút kế tiếp", () => {
  const time = formatTranscriptTime(Date.parse("2026-10-29T16:59:59.999Z") / 1000);
  assert.equal(time?.time, "23:59:59");
  assert.equal(time?.date, "29/10/2026");
});

test("qua nửa đêm Việt Nam phân biệt được ngày và giờ", () => {
  const before = formatTranscriptTime(Date.parse("2026-10-29T16:59:59Z") / 1000)!;
  const after = formatTranscriptTime(Date.parse("2026-10-29T17:00:00Z") / 1000)!;
  assert.equal(before.full, "29/10/2026 23:59:59");
  assert.equal(after.full, "30/10/2026 00:00:00");
  assert.notEqual(before.dayKey, after.dayKey);
});

test("thiếu, sai kiểu, vô hạn và timestamp sai đơn vị không tạo giờ giả", () => {
  for (const value of [undefined, null, "1793252615", "", {}, 0, -1, NaN, Infinity, -Infinity, Number.MAX_VALUE, start * 1000]) {
    assert.equal(formatTranscriptTime(value), null, String(value));
  }
});

test("múi giờ máy không làm đổi thời gian transcript", () => {
  const module = new URL("../src/lib/transcriptTime.ts", import.meta.url).href;
  const script = `const { formatTranscriptTime } = await import(${JSON.stringify(module)}); process.stdout.write(JSON.stringify(formatTranscriptTime(${start})));`;
  for (const zone of ["UTC", "America/Los_Angeles", "Asia/Tokyo"]) {
    const out = execFileSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], {
      env: { ...process.env, TZ: zone }, encoding: "utf8",
    });
    assert.equal(JSON.parse(out).full, "29/10/2026 12:43:35", zone);
  }
});

test("clipboard có đủ ngày/giờ từng đoạn, đúng speaker và nguyên văn nội dung", () => {
  const segments = [
    { start_ts: Date.parse("2026-10-29T16:59:59Z") / 1000, speaker: "doctor" as const, text: "Câu hỏi\nDòng tiếp theo." },
    { start_ts: Date.parse("2026-10-29T17:00:00Z") / 1000, speaker: "patient" as const, text: "Trả lời kiểm thử." },
  ];
  const before = structuredClone(segments);
  const text = buildTranscriptCopyText(segments, "Bệnh nhân giả lập", "29/10/2026 23:30");
  assert.ok(text.includes("giờ Việt Nam (UTC+7)"));
  assert.ok(text.includes("[29/10/2026 23:59:59] Bác sĩ: Câu hỏi\nDòng tiếp theo."));
  assert.ok(text.includes("[30/10/2026 00:00:00] Bệnh nhân: Trả lời kiểm thử."));
  assert.deepEqual(segments, before);
});

test("clipboard thiếu timestamp vẫn giữ nguyên lời thoại và báo chưa có thời gian", () => {
  const text = buildTranscriptCopyText([{ start_ts: NaN, speaker: "patient", text: "Lời thoại vẫn còn." }], "Demo", "29/10/2026");
  assert.ok(text.includes(`[${UNKNOWN_TRANSCRIPT_TIME}] Bệnh nhân: Lời thoại vẫn còn.`));
  assert.doesNotMatch(text, /Invalid Date|NaN|Infinity/);
});
