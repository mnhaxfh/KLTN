import type { createMedicalRecordApi } from "@app/api-client";

// The list API's detail type includes pdf_url; the package's older barrel alias does not.
export type PatientMedicalRecord = Awaited<ReturnType<ReturnType<typeof createMedicalRecordApi>["listByPatient"]>>[number];
type HistoryRecord = Pick<PatientMedicalRecord, "appointment_id">;

/** The existing query already returns newest first. Exclude every record attached to the current visit. */
export function previousMedicalRecords<T extends HistoryRecord>(records: readonly T[] | undefined, appointmentId: string): T[] {
  return (records ?? []).filter(record => record.appointment_id !== appointmentId);
}
