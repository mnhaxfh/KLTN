// packages/api-client/src/medicalApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

export type MedicalRecordOut = components["schemas"]["MedicalRecordOut"];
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

export function createMedicalApi(api: AxiosInstance) {
  return {
    uploadImage: async (file: File, twinId: string, chatSessionId?: string): Promise<MedicalRecordOut> => {
      const form = new FormData();
      form.append("file", file);
      form.append("twin_id", twinId);
      if (chatSessionId) form.append("chat_session_id", chatSessionId);

      const response = await api.post<MedicalRecordOut>("/ai/upload-image", form, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 60_000, // Llama Vision phân tích chậm hơn 1 request thường (10-15s+)
      });
      return response.data;
    },
  };
}