import type { QueryClient } from "@tanstack/react-query";

export function callMedicalRecordsKey(patientId: string | undefined, userId: string | undefined,
  appointmentId: string | undefined, callId: string | null) {
  return ["medical-records", "call", patientId, userId, appointmentId, callId] as const;
}

export function clearCallHistory(client: QueryClient, queryKey: ReturnType<typeof callMedicalRecordsKey>) {
  if (!queryKey[5]) return;
  void client.cancelQueries({ queryKey, exact: true });
  client.removeQueries({ queryKey, exact: true });
}
