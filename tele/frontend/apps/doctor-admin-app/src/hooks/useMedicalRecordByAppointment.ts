// apps/doctor-admin-app/src/hooks/useMedicalRecordByAppointment.ts
// Lấy MedicalRecordDetailOut cho một lịch hẹn đã hoàn thành.
//
// Strategy: MedicalRecordDetailOut có trường appointment_id nhưng API không có endpoint
// GET /medical-records?appointment_id=...  → list by patient rồi lọc client-side.
//
// Yêu cầu truyền cả appointmentId lẫn patientId (lấy từ AppointmentOut).
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { createMedicalRecordApi, useAuthStore } from "@app/api-client";

const medicalRecordApi = createMedicalRecordApi(api);

export function useMedicalRecordByAppointment(
  appointmentId: string | null,
  patientId: string | null,
  doctorId?: string
) {
  const userId = useAuthStore(state => state.user?.id);
  return useQuery({
    queryKey: ["medical-record-by-appointment", appointmentId, patientId, userId],
    queryFn: async () => {
      if (!appointmentId || !patientId) return null;
      const records = await medicalRecordApi.listByPatient(patientId);
      // Tìm record khớp appointment_id
      const match = records.find(
        (r) => r.appointment_id === appointmentId && (!doctorId || r.doctor_id === doctorId)
      );
      if (!match) return null;
      // Lấy chi tiết đầy đủ
      return medicalRecordApi.getById(match.id);
    },
    enabled: !!appointmentId && !!patientId && !!userId,
    staleTime: 60_000,
  });
}
