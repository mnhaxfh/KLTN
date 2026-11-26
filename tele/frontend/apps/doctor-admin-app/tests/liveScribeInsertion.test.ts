import assert from "node:assert/strict";
import test from "node:test";
import type { LiveScribeClinicalDraft, LiveScribeField } from "@app/api-client";
import { appendLiveScribe, hasLiveScribeContent, liveScribeFieldText, SCRIBE_LABELS } from "../src/lib/liveScribeInsertion.ts";

function draft(): LiveScribeClinicalDraft {
  return Object.fromEntries(Object.keys(SCRIBE_LABELS).map(field => [field, [
    { text: `Nội dung ${field}`, origin: "ai", source_segment_ids: ["internal-source-never-display"] },
  ]])) as LiveScribeClinicalDraft;
}
test("insert-all appends every group in clinical order and retains item order", () => {
  const state = draft();
  state.trieu_chung.push({ text: " \n ", origin: "doctor_edit", source_segment_ids: [] });
  state.trieu_chung.push({ text: "Triệu chứng do bác sĩ sửa", origin: "doctor_edit", source_segment_ids: [] });
  assert.equal(appendLiveScribe("Bác sĩ đã nhập.", state), [
    "Bác sĩ đã nhập.",
    "Triệu chứng: Nội dung trieu_chung\nTriệu chứng do bác sĩ sửa",
    "Tiền sử: Nội dung tien_su",
    "Khám lâm sàng: Nội dung kham_lam_sang",
    "Chẩn đoán: Nội dung chan_doan_so_bo",
    "Hướng điều trị: Nội dung huong_dieu_tri",
    "Kết luận: Nội dung ket_luan",
  ].join("\n\n"));
});
for (const field of Object.keys(SCRIBE_LABELS) as LiveScribeField[]) {
  test(`individual insertion supports ${field} without other sections/evidence`, () => {
    const label = field === "chan_doan_so_bo" ? "Chẩn đoán" : SCRIBE_LABELS[field];
    assert.equal(appendLiveScribe("", draft(), field), `${label}: Nội dung ${field}`);
  });
}
test("existing whitespace and Unicode are preserved byte for byte", () => {
  for (const existing of ["  ", "\n\r\n", "  Kết luận tự gõ 🦷\r\n\n "]) {
    const result = appendLiveScribe(existing, { ...emptyDraft(), ket_luan: draft().ket_luan });
    assert.equal(result.slice(0, existing.length), existing);
    assert.equal(result.slice(existing.length), "\n\nKết luận: Nội dung ket_luan");
  }
});
function emptyDraft(): LiveScribeClinicalDraft {
  return { trieu_chung: [], tien_su: [], kham_lam_sang: [], chan_doan_so_bo: [], huong_dieu_tri: [], ket_luan: [] };
}

test("empty and cleared sections append nothing", () => {
  const state = emptyDraft();
  state.huong_dieu_tri = [{ text: " \n ", source_segment_ids: [], origin: "doctor_edit" }];
  assert.equal(hasLiveScribeContent(state), false);
  assert.equal(appendLiveScribe("Giữ nguyên\n", state), "Giữ nguyên\n");
  assert.equal(appendLiveScribe("", state, "ket_luan"), "");
});

test("symptoms or history alone are enough to insert all", () => {
  for (const field of ["trieu_chung", "tien_su"] as const) {
    const state = { ...emptyDraft(), [field]: draft()[field] };
    assert.equal(hasLiveScribeContent(state), true);
    assert.equal(appendLiveScribe("", state), `${SCRIBE_LABELS[field]}: Nội dung ${field}`);
  }
});
test("multiple items render text only with line breaks", () => {
  const state = draft();
  state.trieu_chung.push({ text: "Nội dung thứ hai", origin: "doctor_edit", source_segment_ids: [] });
  assert.equal(liveScribeFieldText(state, "trieu_chung"), "Nội dung trieu_chung\nNội dung thứ hai");
});
test("insertion does not mutate the snapshot", () => {
  const state = draft();
  const before = structuredClone(state);
  appendLiveScribe("", state);
  assert.deepEqual(state, before);
});
