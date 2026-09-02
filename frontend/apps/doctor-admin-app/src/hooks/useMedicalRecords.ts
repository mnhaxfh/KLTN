// apps/doctor-admin-app/src/hooks/useMedicalRecords.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createMedicalRecordApi } from "@app/api-client";

const medicalRecordApi = createMedicalRecordApi(api);

export function useMedicalRecordsByPatient(patientId: string | undefined) {
  return useQuery({
    queryKey: ["medical-records", "patient", patientId],
    queryFn: () => medicalRecordApi.listByPatient(patientId!),
    enabled: !!patientId,
  });
}

export function useMedicalRecords() {
  return useQuery({ queryKey: ["medical-records"], queryFn: () => medicalRecordApi.list() });
}

export function useMedicalRecordDetail(id: string) {
  return useQuery({
    queryKey: ["medical-records", id],
    queryFn: () => medicalRecordApi.getById(id),
    enabled: !!id,
  });
}

export function useUpdateMedicalRecord(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { doctor_diagnosis?: string; prescription?: string }) =>
      medicalRecordApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["medical-records", id] });
      queryClient.invalidateQueries({ queryKey: ["medical-records"] });
    },
  });
}