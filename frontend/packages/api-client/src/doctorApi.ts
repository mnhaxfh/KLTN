// packages/api-client/src/doctorApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type DoctorDashboardOut = components["schemas"]["DoctorDashboardOut"];
type PatientDetailOut = components["schemas"]["PatientDetailOut"];
type DiagnoseRequest = components["schemas"]["DiagnoseRequest"];
type MedicalRecordOut = components["schemas"]["MedicalRecordOut"];

export function createDoctorApi(api: AxiosInstance) {
  return {
    getDashboard: () => api.get<DoctorDashboardOut>("/doctor/dashboard").then((r) => r.data),

    getPatientDetail: (patientId: string) =>
      api.get<PatientDetailOut>(`/doctor/patient/${patientId}`).then((r) => r.data),

    diagnose: (payload: DiagnoseRequest) =>
      api.post<MedicalRecordOut>("/doctor/diagnose", payload).then((r) => r.data),
  };
}