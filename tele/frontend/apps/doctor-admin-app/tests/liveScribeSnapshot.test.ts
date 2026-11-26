import assert from "node:assert/strict";
import test from "node:test";
import type { LiveScribeSnapshot } from "@app/api-client";
import { mergeScribeSnapshot, highlightedScribeFields, scribeEditorText, scribeEditVersion, type ScribeScope } from "../src/lib/liveScribeSnapshot.ts";

const scope: ScribeScope = { identity: "fake-doctor", appointmentId: "fake-appointment", roomName: "fake-room" };
function snapshot(version = 1): LiveScribeSnapshot {
  return {
    appointment_id: scope.appointmentId, room_name: scope.roomName, version,
    draft: { trieu_chung: [], tien_su: [], kham_lam_sang: [], chan_doan_so_bo: [], huong_dieu_tri: [], ket_luan: [] },
    locked_fields: [], field_revisions: {}, suggested_questions: [], changed_fields: [],
    status: "listening", error_code: null, retry_after_sec: null, final: false, finalize_requested: false,
    processed_count: 0, pending_count: 0, consecutive_deferrals: 0, deferral_started_at: null, deferral_elapsed_sec: 0,
    deferral_limit_reached: false, deferral_limit_reason: null, can_resume: false, storage_error: null,
    session_started_at: "2026-10-23T00:00:00Z", model: "fake", prompt_version: "fake",
    processed_cursor: { count: 0, last_segment_id: null },
  };
}
const item = (text: string) => ({ text, origin: "ai" as const, source_segment_ids: ["fake-source"] });

test("initial empty snapshot has no highlights", () => {
  const view = mergeScribeSnapshot(undefined, snapshot(), scope, scope, 1000)!;
  assert.deepEqual(highlightedScribeFields(view, 1000), []);
});
test("missed versions highlight all changed items, ignoring server changed_fields", () => {
  const first = mergeScribeSnapshot(undefined, snapshot(), scope, scope, 0)!;
  const next = snapshot(8);
  next.draft.trieu_chung = [item("Đau giả lập")];
  next.draft.huong_dieu_tri = [item("Hướng dẫn giả lập")];
  next.changed_fields = ["ket_luan"];
  const view = mergeScribeSnapshot(first, next, scope, scope, 1000)!;
  assert.deepEqual(highlightedScribeFields(view, 2999), ["trieu_chung", "huong_dieu_tri"]);
  assert.deepEqual(highlightedScribeFields(view, 3000), []);
});
test("unchanged envelope keeps the entire snapshot and never restarts highlights/countdown", () => {
  const state = snapshot(); state.draft.ket_luan = [item("Giả lập")]; state.retry_after_sec = 10;
  const first = mergeScribeSnapshot(undefined, state, scope, scope, 0)!;
  const same = mergeScribeSnapshot(first, { version: 1, unchanged: true }, scope, scope, 1700)!;
  assert.equal(same, first);
  assert.equal(same.retryAt, 10000);
  assert.deepEqual(highlightedScribeFields(same, 2000), []);
});
test("status-only versions preserve prior highlight deadlines", () => {
  const state = snapshot(); state.draft.ket_luan = [item("Giả lập")];
  const first = mergeScribeSnapshot(undefined, state, scope, scope, 100)!;
  const next = { ...state, version: 2, status: "thinking" as const, changed_fields: ["ket_luan" as const] };
  const view = mergeScribeSnapshot(first, next, scope, scope, 1800)!;
  assert.equal(view.highlights.ket_luan, 2100);
});
test("new pending/lock versions do not restart the backend's stored wait delay", () => {
  const state = snapshot(); state.status = "waiting_provider"; state.retry_after_sec = 10;
  state.consecutive_deferrals = 1; state.deferral_started_at = "2026-10-23T00:00:00Z";
  const first = mergeScribeSnapshot(undefined, state, scope, scope, 0)!;
  const pending = mergeScribeSnapshot(first, { ...state, version: 2, pending_count: 5 }, scope, scope, 8000)!;
  assert.equal(pending.retryAt, 10000);
  const newWait = mergeScribeSnapshot(pending, { ...state, version: 3, consecutive_deferrals: 2 }, scope, scope, 10000)!;
  assert.equal(newWait.retryAt, 20000);
});
test("an older GET cannot roll back a PATCH result or revive a cleared locked field", () => {
  const edit = snapshot(5); edit.locked_fields = ["ket_luan"];
  const view = mergeScribeSnapshot(undefined, edit, scope, scope, 0)!;
  const stale = snapshot(4); stale.draft.ket_luan = [item("Cũ")];
  assert.equal(mergeScribeSnapshot(view, stale, scope, scope, 1), view);
  assert.deepEqual(view.snapshot.draft.ket_luan, []);
  assert.deepEqual(view.snapshot.locked_fields, ["ket_luan"]);
});
for (const key of ["identity", "appointmentId", "roomName"] as const) {
  test(`late response for another ${key} is ignored`, () => {
    const view = mergeScribeSnapshot(undefined, snapshot(), scope, scope, 0)!;
    assert.equal(mergeScribeSnapshot(view, snapshot(2), { ...scope, [key]: "old" }, scope, 1), view);
  });
}
test("mismatched room/appointment in a full payload is ignored", () => {
  for (const key of ["room_name", "appointment_id"] as const) {
    assert.equal(mergeScribeSnapshot(undefined, { ...snapshot(), [key]: "wrong" }, scope, scope, 0), undefined);
  }
});
test("a new room does not inherit old snapshot, locks or highlights", () => {
  const old = snapshot(); old.draft.ket_luan = [item("Cũ")]; old.locked_fields = ["ket_luan"];
  const view = mergeScribeSnapshot(undefined, old, scope, scope, 0)!;
  const target = { ...scope, roomName: "new" };
  const next = { ...snapshot(), room_name: target.roomName };
  const merged = mergeScribeSnapshot(view, next, target, target, 100)!;
  assert.equal(merged.snapshot, next);
  assert.deepEqual(merged.highlights, {});
});
test("local dirty and intentionally empty edits survive every incoming snapshot", () => {
  const state = snapshot(); state.draft.ket_luan = [item("AI mới")];
  assert.equal(scribeEditorText(state, "ket_luan", "Bác sĩ đang gõ"), "Bác sĩ đang gõ");
  assert.equal(scribeEditorText(state, "ket_luan", ""), "");
  assert.equal(scribeEditorText(state, "ket_luan"), "AI mới");
});
test("editing uses the latest version for AI/status updates but conflicts on another manual revision", () => {
  const current = snapshot(8);
  const base = { version: 3, revision: 0 };
  assert.equal(scribeEditVersion(current, "ket_luan", base), 8);
  current.field_revisions.ket_luan = 1;
  assert.equal(scribeEditVersion(current, "ket_luan", base), 3);
  assert.equal(scribeEditVersion(current, "ket_luan"), 8);
});
test("same-version storage warning/recovery is visible without restarting highlights", () => {
  const state = snapshot(); state.draft.ket_luan = [item("Giả lập")];
  const view = mergeScribeSnapshot(undefined, state, scope, scope, 100)!;
  const failed = mergeScribeSnapshot(view, { ...state, storage_error: "persistence_unavailable" }, scope, scope, 1000)!;
  assert.equal(failed.snapshot.storage_error, "persistence_unavailable");
  assert.equal(failed.highlights.ket_luan, 2100);
  assert.equal(mergeScribeSnapshot(failed, state, scope, scope, 1500)!.snapshot.storage_error, null);
});
test("item removals, including clearing a field, highlight for two seconds", () => {
  const state = snapshot(); state.draft.ket_luan = [item("Giả lập")];
  const view = mergeScribeSnapshot(undefined, state, scope, scope, 0)!;
  const next = mergeScribeSnapshot(view, snapshot(2), scope, scope, 3000)!;
  assert.deepEqual(highlightedScribeFields(next, 4999), ["ket_luan"]);
  assert.deepEqual(highlightedScribeFields(next, 5000), []);
});
