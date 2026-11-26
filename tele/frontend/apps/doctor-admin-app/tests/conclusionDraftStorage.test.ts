import assert from "node:assert/strict";
import test from "node:test";
import { CONCLUSION_DRAFT_TTL, clearUserConclusionDrafts, conclusionDraftKey, expireConclusionDrafts, readConclusionDraft, removeConclusionDraft, writeConclusionDraft } from "../src/lib/conclusionDraftStorage.ts";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
    clear: () => values.clear(),
  };
}

const now = Date.UTC(2026, 9, 27, 8);

test("drafts are isolated by user and appointment and contain only text and timestamp", () => {
  const storage = memoryStorage();
  const key = conclusionDraftKey("doctor", "visit");
  assert.equal(key, "doctor:visit");
  writeConclusionDraft(storage, key, "  Kết luận tự gõ 🦷\n", now);
  assert.deepEqual(JSON.parse(storage.getItem(key)!), { text: "  Kết luận tự gõ 🦷\n", timestamp: now });
  assert.equal(readConclusionDraft(storage, conclusionDraftKey("other", "visit"), now), null);
  assert.equal(readConclusionDraft(storage, conclusionDraftKey("doctor", "other"), now), null);
  assert.deepEqual(readConclusionDraft(storage, key, now), { text: "  Kết luận tự gõ 🦷\n", timestamp: now });
});

test("a draft expires at 24 hours and is removed on read", () => {
  const storage = memoryStorage();
  writeConclusionDraft(storage, "doctor:visit", "Nháp", now);
  assert.ok(readConclusionDraft(storage, "doctor:visit", now + CONCLUSION_DRAFT_TTL - 1));
  assert.equal(readConclusionDraft(storage, "doctor:visit", now + CONCLUSION_DRAFT_TTL), null);
  assert.equal(storage.getItem("doctor:visit"), null);
});

test("malformed, empty and future-dated drafts cannot be restored", () => {
  const storage = memoryStorage();
  for (const raw of ["broken", "null", JSON.stringify({ text: " ", timestamp: now }), JSON.stringify({ text: "Nháp", timestamp: now + 1 }), JSON.stringify({ text: "Nháp", timestamp: now, patient: "must not persist" })]) {
    storage.setItem("doctor:visit", raw);
    assert.equal(readConclusionDraft(storage, "doctor:visit", now), null);
    assert.equal(storage.getItem("doctor:visit"), null);
  }
});

test("discard/successful save removes only that appointment's draft", () => {
  const storage = memoryStorage();
  writeConclusionDraft(storage, "doctor:visit", "Nháp", now);
  writeConclusionDraft(storage, "doctor:other", "Nháp khác", now);
  assert.equal(removeConclusionDraft(storage, "doctor:visit"), true);
  assert.equal(readConclusionDraft(storage, "doctor:visit", now), null);
  assert.ok(readConclusionDraft(storage, "doctor:other", now));
});

test("logout clears every draft for the departing user without clearing auth or other users", () => {
  const storage = memoryStorage();
  for (const key of ["doctor:visit", "doctor:other", "other:visit"]) writeConclusionDraft(storage, key, "Nháp", now);
  storage.setItem("access_token", "fixture");
  storage.setItem("user", "fixture");
  clearUserConclusionDrafts(storage, "doctor");
  assert.equal(storage.getItem("doctor:visit"), null);
  assert.equal(storage.getItem("doctor:other"), null);
  assert.ok(storage.getItem("other:visit"));
  assert.equal(storage.getItem("access_token"), "fixture");
  assert.equal(storage.getItem("user"), "fixture");
});

test("background expiry removes stale drafts while preserving active drafts and unrelated storage", () => {
  const storage = memoryStorage();
  writeConclusionDraft(storage, "doctor:old", "Nháp cũ", now - CONCLUSION_DRAFT_TTL);
  writeConclusionDraft(storage, "other:recent", "Nháp mới", now);
  storage.setItem("settings:theme", JSON.stringify({ dark: false }));
  expireConclusionDrafts(storage, now);
  assert.equal(storage.getItem("doctor:old"), null);
  assert.ok(storage.getItem("other:recent"));
  assert.equal(storage.getItem("settings:theme"), JSON.stringify({ dark: false }));
});

test("clearing the editor removes the draft instead of persisting empty medical data", () => {
  const storage = memoryStorage();
  writeConclusionDraft(storage, "doctor:visit", "Nháp", now);
  assert.equal(writeConclusionDraft(storage, "doctor:visit", " \n", now), true);
  assert.equal(storage.getItem("doctor:visit"), null);
});

test("an intentionally cleared draft remembers earlier autofill and expires on the same schedule", () => {
  const storage = memoryStorage();
  assert.equal(writeConclusionDraft(storage, "doctor:visit", "", now, { keepCleared: true, autoFilled: true }), true);
  assert.deepEqual(readConclusionDraft(storage, "doctor:visit", now), { text: "", timestamp: now, cleared: true, autoFilled: true });
  assert.equal(readConclusionDraft(storage, "doctor:visit", now + CONCLUSION_DRAFT_TTL), null);
});

test("storage rejection is reported without breaking the editor", () => {
  const storage = memoryStorage();
  storage.setItem = () => { throw new Error("Quota exceeded"); };
  storage.getItem = () => { throw new Error("Storage disabled"); };
  storage.removeItem = () => { throw new Error("Storage disabled"); };
  assert.equal(writeConclusionDraft(storage, "doctor:visit", "Nháp", now), false);
  assert.equal(readConclusionDraft(storage, "doctor:visit", now), null);
  assert.equal(removeConclusionDraft(storage, "doctor:visit"), false);
  assert.doesNotThrow(() => clearUserConclusionDrafts(storage, "doctor"));
  assert.doesNotThrow(() => expireConclusionDrafts(storage, now));
  assert.equal(writeConclusionDraft(undefined, "doctor:visit", "Nháp", now), false);
});
