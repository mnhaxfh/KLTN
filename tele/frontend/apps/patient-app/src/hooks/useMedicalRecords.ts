// apps/patient-app/src/hooks/useMedicalRecords.ts
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { createMedicalRecordApi, useAuthStore } from "@app/api-client";

const medicalRecordApi = createMedicalRecordApi(api);

export function useMedicalRecords() {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery({
    queryKey: ["medical-records", userId],
    queryFn: () => medicalRecordApi.list(),
  });
}

export function useMedicalRecordDetail(id: string) {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery({
    queryKey: ["medical-records", id, userId],
    queryFn: () => medicalRecordApi.getById(id),
    enabled: !!id,
  });
}

/**
 * Tìm bệnh án gắn với một lịch hẹn cụ thể.
 * Backend chưa có endpoint filter by appointment_id, nên fetch list rồi
 * filter client-side. Chỉ enabled khi có appointmentId.
 *
 * TODO: khi backend thêm GET /medical-records?appointment_id=xxx, thay bằng
 *       medicalRecordApi.list({ appointment_id: appointmentId })
 */
export function useMedicalRecordByAppointment(appointmentId: string | null, doctorId?: string | null) {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery({
    queryKey: ["medical-records", "by-appointment", appointmentId, userId],
    queryFn: async () => {
      const list = await medicalRecordApi.list();
      // MedicalRecordSummaryOut không có appointment_id — cần getById cho từng record.
      // Tuy nhiên để tránh N+1, dùng list và thử match qua appointment_id nếu có.
      // Nếu list summary không chứa appointment_id, fallback: lấy bản chi tiết record đầu tiên
      // rồi check. Trong thực tế list thường ít record (< 50).
      for (const summary of list) {
        const detail = await medicalRecordApi.getById(summary.id);
        if (detail.appointment_id === appointmentId && (!doctorId || detail.doctor_id === doctorId)) {
          return detail;
        }
      }
      return null;
    },
    enabled: !!appointmentId,
    staleTime: 5 * 60 * 1000, // 5 phút — kết quả khám ít thay đổi
  });
}
