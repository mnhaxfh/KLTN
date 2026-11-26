// apps/doctor-admin-app/src/hooks/useMedicalRecords.ts
import { useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createMedicalRecordApi, useAuthStore } from "@app/api-client";
import { callMedicalRecordsKey, clearCallHistory } from "../lib/callHistoryCache";

const medicalRecordApi = createMedicalRecordApi(api);

export function useMedicalRecordsByPatient(patientId: string | undefined) {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery({
    queryKey: ["medical-records", "patient", patientId, userId],
    queryFn: () => medicalRecordApi.listByPatient(patientId!),
    enabled: !!patientId,
  });
}

/** Cache đọc mở rộng chỉ thuộc cuộc gọi; không trộn vào danh sách bệnh án thông thường. */
export function useCallMedicalRecords(patientId: string | undefined, appointmentId: string | undefined, callId: string | null) {
  const userId = useAuthStore(state => state.user?.id);
  const client = useQueryClient();
  const queryKey = callMedicalRecordsKey(patientId, userId, appointmentId, callId);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => medicalRecordApi.listByPatient(patientId!, callId ? appointmentId : undefined, signal),
    enabled: Boolean(patientId && appointmentId),
    gcTime: 0,
    staleTime: 0,
    refetchInterval: callId ? 30000 : false,
  });
  useEffect(() => {
    if (!callId) return;
    const scopedKey = callMedicalRecordsKey(patientId, userId, appointmentId, callId);
    return () => clearCallHistory(client, scopedKey);
  }, [client, patientId, userId, appointmentId, callId]);
  return { ...query, data: query.data?.filter(record => record.access_scope !== "call_history" || record.access_call_id === callId) };
}

export function useMedicalRecords() {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery({
    queryKey: ["medical-records", "list", userId],
    queryFn: () => medicalRecordApi.list(),
  });
}

export function useMedicalRecordDetail(id: string, enabled = true) {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery({
    queryKey: ["medical-records", id, userId],
    queryFn: () => medicalRecordApi.getById(id),
    enabled: !!id && enabled,
  });
}

export function useUpdateMedicalRecord(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      doctor_diagnosis?: string;
      prescription?: string;
    }) => medicalRecordApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["medical-records", id] });
      queryClient.invalidateQueries({ queryKey: ["medical-records"] });
      queryClient.invalidateQueries({ queryKey: ["medical-record-by-appointment"] });
    },
  });
}

export function useUploadMedicalRecordPdf(recordId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ pdfBlob, sourceVersion }: { pdfBlob: Blob; sourceVersion: string }) =>
      medicalRecordApi.uploadPdf(recordId, pdfBlob, sourceVersion),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["medical-records", recordId],
      });
      queryClient.invalidateQueries({ queryKey: ["medical-records"] });
      queryClient.invalidateQueries({ queryKey: ["medical-record-by-appointment"] });
    },
  });
}
