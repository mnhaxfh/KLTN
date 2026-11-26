// packages/api-client/src/doctorApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";
import type { AppointmentOut, CompletedAppointmentHistoryOut } from "./appointmentApi";

type DoctorDashboardOut = components["schemas"]["DoctorDashboardOut"];
type PatientDetailOut = components["schemas"]["PatientDetailOut"];
export type DoctorPatientAppointment = Pick<AppointmentOut, "id" | "patient_id" | "doctor_id" | "scheduled_at" | "status" | "reason">;
export type DoctorPatientRecord = PatientDetailOut["medical_records"][number] & {
  patient_id: string;
  appointment_id: string | null;
  doctor_id: string | null;
  prescription?: string | null;
  pdf_url?: string | null;
};

type DoctorPatientDetail = Omit<PatientDetailOut, "patient" | "medical_records" | "appointment_history"> & {
  patient: PatientDetailOut["patient"] & {
    phone_number?: string | null;
    address?: string | null;
  };
  medical_records: DoctorPatientRecord[];
  appointment_history: DoctorPatientAppointment[];
  completed_appointments: CompletedAppointmentHistoryOut[];
};
type DiagnoseRequest = components["schemas"]["DiagnoseRequest"];
type MedicalRecordOut = components["schemas"]["MedicalRecordOut"];

export function createDoctorApi(api: AxiosInstance) {
  return {
    getDashboard: () => api.get<DoctorDashboardOut>("/doctor/dashboard").then((r) => r.data),

    getPatientDetail: (patientId: string, signal?: AbortSignal) =>
      api.get<DoctorPatientDetail>(`/doctor/patient/${patientId}`, { signal }).then((r) => r.data),

    diagnose: (payload: DiagnoseRequest) =>
      api.post<MedicalRecordOut>("/doctor/diagnose", payload).then((r) => r.data),
  };
}
