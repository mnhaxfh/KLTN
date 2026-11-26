// apps/doctor-admin-app/src/hooks/useDoctor.ts
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { createDoctorApi, useAuthStore } from "@app/api-client";

const doctorApi = createDoctorApi(api);

export function useDoctorDashboard() {
  const userId = useAuthStore(state => state.user?.id);
  return useQuery({
    queryKey: ["doctor", "dashboard", userId],
    enabled: Boolean(userId),
    queryFn: doctorApi.getDashboard,
  });
}

export function usePatientDetail(patientId: string) {
  const userId = useAuthStore((state) => state.user?.id);
  const revision = useAuthStore((state) => state.revision);
  return useQuery({
    queryKey: ["doctor", "patient", patientId, userId, revision],
    queryFn: ({ signal }) => doctorApi.getPatientDetail(patientId, signal),
    enabled: Boolean(patientId && userId),
  });
}
