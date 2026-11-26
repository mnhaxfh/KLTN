import assert from "node:assert/strict";
import test from "node:test";
import { resolveCallClinicalView } from "../src/lib/callClinicalView.ts";

const context = { ai_result: {
  case_id: 42, analyzed_at: "2026-10-08T07:00:00Z", summary: "AI for current visit",
  assets: [{download_url: "/media/appointments/current/assets/image-current"}],
} };
const historical = {
  id: "old-record", appointment_id: "old", doctor_id: "doctor",
  ai_diagnosis_text: "Old AI", doctor_diagnosis: "Old conclusion",
  ai_result_metadata: {source: "dentai", dental_case_id: 12, images: [{annotated_url: "/media/old"}]},
};

test("a repeat visit shows its attached AI before a new consultation record exists", () => {
  const view = resolveCallClinicalView([historical], "current", "doctor", null, context);
  assert.equal(view.currentRecord, undefined);
  assert.equal(view.selectedRecord, undefined);
  assert.equal(view.isCurrentRecord, true);
  assert.equal(view.meta?.images[0].annotated_url, context.ai_result.assets[0].download_url);
  assert.equal(view.aiSummary, context.ai_result.summary);
});

test("a first visit can show AI with no medical records", () => {
  const view = resolveCallClinicalView([], "current", "doctor", null, context);
  assert.equal(view.meta?.dental_case_id, 42);
  assert.equal(view.aiSummary, "AI for current visit");
});

test("AI arrives independently of the medical record request", () => {
  const view = resolveCallClinicalView(undefined, "current", "doctor", null, context);
  assert.equal(view.meta?.dental_case_id, 42);
});

test("opaque protected case references still display AI without inventing case number zero", () => {
  const protectedContext = {ai_result: {...context.ai_result, case_id: "case-opaque-reference"}};
  const view = resolveCallClinicalView([], "current", "doctor", null, protectedContext);
  assert.equal(view.meta?.dental_case_id, undefined);
  assert.equal(view.meta?.images[0].annotated_url, context.ai_result.assets[0].download_url);
  assert.equal(view.aiSummary, context.ai_result.summary);
});

test("historical tabs retain only their own AI and summary", () => {
  const view = resolveCallClinicalView([historical], "current", "doctor", historical.id, context);
  assert.equal(view.isCurrentRecord, false);
  assert.equal(view.selectedRecord, historical);
  assert.equal(view.meta, historical.ai_result_metadata);
  assert.equal(view.aiSummary, historical.ai_diagnosis_text);
  // A4 still belongs to the current appointment even while browsing history.
  assert.equal(view.currentMeta?.dental_case_id, 42);
  assert.equal(view.currentAiSummary, context.ai_result.summary);
});

test("a historical record without AI must not borrow the current visit's AI", () => {
  const old = {...historical, ai_result_metadata: null, ai_diagnosis_text: null};
  const view = resolveCallClinicalView([old], "current", "doctor", old.id, context);
  assert.equal(view.meta, undefined);
  assert.equal(view.aiSummary, undefined);
});

test("an AI-only record attached to this appointment is current before a doctor result exists", () => {
  const ai = {...historical, id: "attached-ai", appointment_id: "current", doctor_id: null, doctor_diagnosis: null};
  const view = resolveCallClinicalView([ai], "current", "doctor", ai.id, context);
  assert.equal(view.currentRecord, ai);
  assert.equal(view.isCurrentRecord, true);
});

test("the doctor's own result takes priority over an unassigned AI record", () => {
  const ai = {...historical, id: "attached-ai", appointment_id: "current", doctor_id: null};
  const result = {...historical, id: "own-result", appointment_id: "current"};
  const view = resolveCallClinicalView([ai, result], "current", "doctor", null, context);
  assert.equal(view.currentRecord, result);
});

test("an empty saved diagnosis falls back to the attached AI for this appointment", () => {
  const result = {...historical, id: "own-result", appointment_id: "current", ai_diagnosis_text: "  "};
  const attached = {...historical, id: "attached", appointment_id: "current", doctor_id: null, ai_diagnosis_text: "  AI gắn lịch hiện tại.  "};
  assert.equal(resolveCallClinicalView([historical, result, attached], "current", "doctor", null, context).currentAiSummary,
    "AI gắn lịch hiện tại.");
  assert.equal(resolveCallClinicalView([historical, result], "current", "doctor", null, context).currentAiSummary,
    context.ai_result.summary);
});

test("a context response with a different appointment ID is ignored", () => {
  const view = resolveCallClinicalView([historical], "current", "doctor", null, {...context, appointment_id: "old"});
  assert.equal(view.currentContext, undefined);
  assert.equal(view.currentAiSummary, undefined);
  assert.equal(view.currentMeta, undefined);
});

test("another appointment or another doctor's result is never selected as current", () => {
  const other = {...historical, id: "other-doctor", appointment_id: "current", doctor_id: "other"};
  const view = resolveCallClinicalView([historical, other], "current", "doctor", null, null);
  assert.equal(view.currentRecord, undefined);
  assert.equal(view.meta, undefined);
  assert.equal(view.aiSummary, undefined);
});
