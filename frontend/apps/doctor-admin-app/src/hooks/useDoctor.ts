// apps/doctor-admin-app/src/hooks/useDoctor.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createDoctorApi } from "@app/api-client";

const doctorApi = createDoctorApi(api);

export function useDoctorDashboard() {
  return useQuery({ queryKey: ["doctor", "dashboard"], queryFn: doctorApi.getDashboard });
}

export function usePatientDetail(patientId: string) {
  return useQuery({
    queryKey: ["doctor", "patient", patientId],
    queryFn: () => doctorApi.getPatientDetail(patientId),
    enabled: !!patientId,
  });
}

export function useDiagnose() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: doctorApi.diagnose,
    onSuccess: () => {
      // Refetch cả hồ sơ bệnh nhân (medical_records mới) lẫn danh sách appointments (status vừa đổi completed)
      queryClient.invalidateQueries({ queryKey: ["doctor", "patient"] });
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
    },
  });
}