// packages/api-client/src/medicalRecordApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/medicalRecordReport";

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
  pdf_url?: string | null;
  pdf_source_version?: string | null;
  access_scope?: "standard" | "call_history";
  access_call_id?: string | null;
  doctor_name?: string | null;
};

export interface AiAssetPreview {
  asset_id: string;
  kind: string;
  download_url: string | null;
}

export interface AiPreviewResponse {
  record_id: string;
  dental_case_id: number | null;
  summary: string | null;
  confidence_percent: number | null;
  disclaimer: string | null;
  assets: AiAssetPreview[];
  metadata: Record<string, any> | null;
}

interface MedicalRecordUpdatePayload {
  doctor_diagnosis?: string;
  prescription?: string;
}

export function createMedicalRecordApi(api: AxiosInstance) {
  return {
    list: (params?: { from_date?: string; to_date?: string }) =>
      api.get<MedicalRecordSummaryOut[]>("/medical-records", { params }).then((r) => r.data),

    getById: (id: string, options?: { signal?: AbortSignal; timeout?: number; verifyPdf?: boolean }) =>
      api.get<MedicalRecordDetailOut>(`/medical-records/${id}`, {
        signal: options?.signal,
        timeout: options?.timeout,
        params: options?.verifyPdf ? { verify_pdf: true } : undefined,
      }).then((r) => r.data),

    listByPatient: (patientId: string, callAppointmentId?: string, signal?: AbortSignal) =>
      api.get<MedicalRecordDetailOut[]>(`/medical-records/by-patient/${patientId}`, {
        params: callAppointmentId ? { call_appointment_id: callAppointmentId } : undefined, signal,
      }).then((r) => r.data),

    update: (id: string, payload: MedicalRecordUpdatePayload) =>
      api.put<MedicalRecordDetailOut>(`/medical-records/${id}`, payload).then((r) => r.data),

    /** Lấy preview kết quả AI dentAI theo dental_case_id.
     *  Dùng trong trang đặt lịch khi bệnh nhân redirect từ dentAI. */
    getAiPreviewByDentalCase: (dentalCaseId: number | string) =>
      api
        .get<AiPreviewResponse>(`/medical-records/dental-case/${dentalCaseId}/ai-preview`)
        .then((r) => r.data),

    /** Upload PDF báo cáo tư vấn cho một medical record. */
    uploadPdf: (recordId: string, pdfBlob: Blob, sourceVersion: string, options?: { signal?: AbortSignal; timeout?: number }) => {
      const formData = new FormData();
      formData.append("file", pdfBlob, "consultation-report.pdf");
      formData.append("source_version", sourceVersion);
      // Không set Content-Type thủ công — Axios + browser tự thêm boundary đúng
      return api
        .post<MedicalRecordDetailOut>(
          `/medical-records/${recordId}/upload-pdf`,
          formData,
          options,
        )
        .then((r) => r.data);
    },

    /** Trả về URL serve PDF cho một medical record. */
    getPdfServeUrl: (apiBaseUrl: string, recordId: string, sourceVersion?: string | null) =>
      `${apiBaseUrl.replace(/\/$/, "")}/media/medical-records/${recordId}/pdf${sourceVersion ? `?source_version=${encodeURIComponent(sourceVersion)}` : ""}`,
  };
}
