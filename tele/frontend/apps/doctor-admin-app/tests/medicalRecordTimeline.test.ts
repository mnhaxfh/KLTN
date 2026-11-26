import assert from "node:assert/strict";
import test from "node:test";
import { previousMedicalRecords } from "../src/lib/medicalRecordTimeline.ts";

const record = (values = {}) => ({ id: "prior", appointment_id: "previous", created_at: "2026-09-20T08:05:00Z", doctor_diagnosis: null, prescription: null, ai_diagnosis_text: null, ai_result_metadata: null, source: null, pdf_url: null, ...values });

test("all prior records remain in query order for image comparison", () => {
  const records = [
    record({ id: "current-doctor", appointment_id: "now", doctor_diagnosis: "Kết luận ca hiện tại" }),
    record({ id: "current-ai", appointment_id: "now", source: "dentai" }),
    record({ id: "prior-doctor", source: "dentai", doctor_diagnosis: "Kết luận đã lưu", ai_diagnosis_text: "Kết quả AI" }),
    record({ id: "pending", doctor_id: "another-doctor" }),
    record({ id: "blank", doctor_diagnosis: " \n\t " }),
    record({ id: "ai-only", appointment_id: null, source: "dentai", ai_diagnosis_text: "Kết quả AI", ai_result_metadata: { images: [{ annotated_url: "/media/ai-only" }] } }),
    record({ id: "prescription-only", prescription: "Đơn thuốc kiểm thử" }),
    record({ id: "prior-legacy", appointment_id: null, doctor_diagnosis: "Kết luận hồ sơ cũ" }),
  ];
  const before = structuredClone(records);
  assert.deepEqual(previousMedicalRecords(records, "now").map(item => item.id), ["prior-doctor", "pending", "blank", "ai-only", "prescription-only", "prior-legacy"]);
  assert.deepEqual(records, before);
  assert.deepEqual(previousMedicalRecords(undefined, "now"), []);
});
