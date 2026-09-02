// apps/patient-app/src/hooks/useMedicalRecords.ts
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { createMedicalRecordApi } from "@app/api-client";

const medicalRecordApi = createMedicalRecordApi(api);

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