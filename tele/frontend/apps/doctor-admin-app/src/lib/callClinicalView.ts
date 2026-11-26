import type { ClinicalContextResponse } from "./clinicalContext.ts";

type CallRecord = {
  id: string;
  appointment_id?: string | null;
  doctor_id?: string | null;
  ai_result_metadata?: Record<string, any> | null;
  ai_diagnosis_text?: string | null;
};

/** Appointment context belongs to the current visit, never to historical tabs. */
export function resolveCallClinicalView<T extends CallRecord>(
  records: T[] | undefined,
  appointmentId: string | undefined,
  doctorId: string | undefined,
  selectedRecordId: string | null,
  context: ClinicalContextResponse | null | undefined,
) {
  // An AI record may be attached before the doctor creates a consultation result.
  const attachedAiRecord = appointmentId && doctorId
    ? records?.find(r => r.appointment_id === appointmentId && r.doctor_id == null
      && Boolean(r.ai_result_metadata || r.ai_diagnosis_text))
    : undefined;
  const currentRecord = appointmentId && doctorId
    ? records?.find(r => r.appointment_id === appointmentId && r.doctor_id === doctorId) ?? attachedAiRecord
    : undefined;
  const isCurrentRecord = selectedRecordId === null || selectedRecordId === currentRecord?.id;
  const selectedRecord = isCurrentRecord ? currentRecord : records?.find(r => r.id === selectedRecordId);
  const currentContext = context?.appointment_id && context.appointment_id !== appointmentId ? undefined : context;
  const ai = currentContext?.ai_result;
  const numericCaseId = Number(ai?.case_id);
  const contextMeta = ai ? {
    source: "dentai",
    // Protected context uses opaque references; do not turn them into a fake "Ca #0".
    dental_case_id: Number.isSafeInteger(numericCaseId) && numericCaseId > 0 ? numericCaseId : undefined,
    pushed_at: ai.analyzed_at,
    images: (ai.assets || []).map((asset, index) => ({
      image_index: index,
      status: "done",
      annotated_url: asset.download_url || null,
      caption: ai.summary,
      detections: [],
    })),
  } : undefined;
  const currentMeta = currentRecord?.ai_result_metadata || contextMeta;
  const currentAiSummary = currentRecord?.ai_diagnosis_text?.trim()
    || attachedAiRecord?.ai_diagnosis_text?.trim() || ai?.summary?.trim() || undefined;
  return {
    currentRecord, selectedRecord, isCurrentRecord, currentContext, currentMeta, currentAiSummary,
    meta: isCurrentRecord ? currentMeta : selectedRecord?.ai_result_metadata || undefined,
    aiSummary: isCurrentRecord ? currentAiSummary : selectedRecord?.ai_diagnosis_text || undefined,
  };
}
