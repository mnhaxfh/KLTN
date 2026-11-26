// apps/patient-app/src/hooks/usePatient.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createPatientApi, useAuthStore } from "@app/api-client";
import type { PatientProfileUpdate } from "@app/api-client";

const patientApi = createPatientApi(api);

export function usePatientProfile() {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery({
    queryKey: ["patient", "profile", userId],
    queryFn: patientApi.getProfile,
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: PatientProfileUpdate) => patientApi.updateProfile(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patient", "profile"] });
    },
  });
}

export function usePatientDashboard() {
  const userId = useAuthStore(state => state.user?.id);
  return useQuery({
    queryKey: ["patient", "dashboard", userId],
    enabled: Boolean(userId),
    queryFn: patientApi.getDashboard,
  });
}
