// packages/api-client/src/medicalRecordApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

export type MedicalRecordSummaryOut = components["schemas"]["MedicalRecordSummaryOut"] & {
  doctor_id?: string | null;
  source?: string | null;
  dental_case_id?: number | null;
  ai_result_metadata?: Record<string, any> | null;
};
export type MedicalRecordDetailOut = components["schemas"]["MedicalRecordDetailOut"] & {
  doctor_id?: string | null;
  source?: string | null;
  dental_case_id?: number | null;
  ai_result_metadata?: Record<string, any> | null;
};

interface MedicalRecordUpdatePayload {
  doctor_diagnosis?: string;
  prescription?: string;
}

export function createMedicalRecordApi(api: AxiosInstance) {
  return {
    list: (params?: { from_date?: string; to_date?: string }) =>
      api.get<MedicalRecordSummaryOut[]>("/medical-records", { params }).then((r) => r.data),

    getById: (id: string) =>
      api.get<MedicalRecordDetailOut>(`/medical-records/${id}`).then((r) => r.data),

    listByPatient: (patientId: string) =>
      api.get<MedicalRecordDetailOut[]>(`/medical-records/by-patient/${patientId}`).then((r) => r.data),

    update: (id: string, payload: MedicalRecordUpdatePayload) =>
      api.put<MedicalRecordDetailOut>(`/medical-records/${id}`, payload).then((r) => r.data),
  };
}