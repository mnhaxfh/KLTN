import assert from "node:assert/strict";
import test from "node:test";
import type { LiveScribeClinicalDraft, LiveScribeField } from "@app/api-client";
import { diffScribeLines, normalizeScribeLine, presentScribeGroups } from "../src/lib/liveScribeLineDiff.ts";

const fields: LiveScribeField[] = ["trieu_chung", "tien_su", "kham_lam_sang", "chan_doan_so_bo", "huong_dieu_tri", "ket_luan"];
function draft(values: Partial<Record<LiveScribeField, string[]>> = {}): LiveScribeClinicalDraft {
  return Object.fromEntries(fields.map(field => [field, (values[field] ?? []).map(text => ({ text, origin: "ai", source_segment_ids: ["evidence-not-for-display"] }))])) as LiveScribeClinicalDraft;
}

test("first loaded snapshot is a baseline, not a batch of new facts", () => {
  assert.deepEqual(diffScribeLines(undefined, draft({ trieu_chung: ["Nội dung đã có"] })), { newLineKeys: [], highlightedLineKeys: [], fallbackFields: [], announcement: "" });
});

test("empty fields and whitespace-only items create no presentation group", () => {
  assert.deepEqual(presentScribeGroups(draft({ trieu_chung: ["  ", "\n\t"] })), []);
});

test("all six groups keep clinical order and preserve every nonempty item and origin", () => {
  const source = draft(Object.fromEntries(fields.map(field => [field, ["Nội dung " + field, "Dòng thứ hai"]])));
  source.tien_su[1]!.origin = "doctor_edit";
  const before = structuredClone(source);
  const groups = presentScribeGroups(source);
  assert.deepEqual(groups.map(group => group.key), fields);
  assert.equal(groups[5]!.label, "Kết luận (gợi ý)");
  assert.equal(groups[1]!.lines.length, 2);
  assert.equal(groups[1]!.lines[1]!.origin, "doctor_edit");
  assert.equal(groups[1]!.lines[1]!.item, source.tien_su[1]);
  assert.deepEqual(source, before);
});

test("new lines highlight only additions and batch one announcement in field order", () => {
  const before = draft({ trieu_chung: ["Đã có"] });
  const after = draft({ trieu_chung: ["Đã có", "Mới"], chan_doan_so_bo: ["Gợi ý mới"] });
  const result = diffScribeLines(before, after);
  const groups = presentScribeGroups(after);
  assert.deepEqual(result.newLineKeys, [groups[0]!.lines[1]!.key, groups[1]!.lines[0]!.key]);
  assert.deepEqual(result.highlightedLineKeys, result.newLineKeys);
  assert.deepEqual(result.fallbackFields, []);
  assert.equal(result.announcement, "AI thêm 2 dòng: Triệu chứng, Chẩn đoán sơ bộ");
});

test("unchanged snapshots never restart a highlight or announcement", () => {
  const source = draft({ tien_su: ["Đã có"] });
  assert.deepEqual(diffScribeLines(source, structuredClone(source)), { newLineKeys: [], highlightedLineKeys: [], fallbackFields: [], announcement: "" });
});

test("edited content highlights only its changed line without announcing a new fact", () => {
  const after = draft({ trieu_chung: ["Đã sửa", "Giữ"] });
  const result = diffScribeLines(draft({ trieu_chung: ["Cũ", "Giữ"] }), after);
  assert.deepEqual(result, { newLineKeys: [], highlightedLineKeys: [presentScribeGroups(after)[0]!.lines[0]!.key], fallbackFields: ["trieu_chung"], announcement: "" });
});

test("removed lines use the field highlight, including removing the whole group", () => {
  const before = draft({ trieu_chung: ["Một", "Hai"], tien_su: ["Tiền sử"] });
  const after = draft({ trieu_chung: ["Một"] });
  assert.deepEqual(diffScribeLines(before, after), { newLineKeys: [], highlightedLineKeys: [], fallbackFields: ["trieu_chung", "tien_su"], announcement: "" });
  assert.deepEqual(presentScribeGroups(after).map(group => group.key), ["trieu_chung"]);
});

test("reordered lines preserve content keys and trigger no highlight", () => {
  const before = draft({ trieu_chung: ["Một", "Hai", "Ba"] });
  const after = draft({ trieu_chung: ["Ba", "Một", "Hai"] });
  assert.deepEqual(diffScribeLines(before, after), { newLineKeys: [], highlightedLineKeys: [], fallbackFields: [], announcement: "" });
  assert.deepEqual(presentScribeGroups(before)[0]!.lines.map(line => line.key).sort(), presentScribeGroups(after)[0]!.lines.map(line => line.key).sort());
});

test("duplicate text uses occurrence keys and counts only the extra occurrence", () => {
  const before = draft({ trieu_chung: ["Một", "Một"] });
  const after = draft({ trieu_chung: ["Một", "Một", "Một"] });
  assert.deepEqual(diffScribeLines(before, after).newLineKeys, [presentScribeGroups(after)[0]!.lines[2]!.key]);
});

test("normalization ignores surrounding/repeated whitespace and Unicode composition", () => {
  assert.equal(normalizeScribeLine("  Đau\n\t răng  "), "Đau răng");
  const before = draft({ trieu_chung: ["a\u0301  răng"] });
  const after = draft({ trieu_chung: ["  á\nrăng  "] });
  assert.deepEqual(diffScribeLines(before, after), { newLineKeys: [], highlightedLineKeys: [], fallbackFields: [], announcement: "" });
});

test("doctor-origin changes highlight only the changed line", () => {
  const before = draft({ ket_luan: ["Giữ nội dung", "Không đổi"] });
  const after = structuredClone(before);
  after.ket_luan[0]!.origin = "doctor_edit";
  assert.deepEqual(diffScribeLines(before, after), { newLineKeys: [], highlightedLineKeys: [presentScribeGroups(after)[0]!.lines[0]!.key], fallbackFields: ["ket_luan"], announcement: "" });
});

test("mixed edits and additions in one field conservatively use the group fallback", () => {
  const before = draft({ trieu_chung: ["Cũ"] });
  const after = draft({ trieu_chung: ["Đã sửa", "Thêm"], huong_dieu_tri: ["Kế hoạch mới"] });
  const result = diffScribeLines(before, after);
  assert.deepEqual(result.fallbackFields, ["trieu_chung"]);
  assert.equal(result.newLineKeys.length, 1);
  assert.equal(result.highlightedLineKeys.length, 3);
  assert.equal(result.announcement, "AI thêm 1 dòng: Hướng điều trị");
});
