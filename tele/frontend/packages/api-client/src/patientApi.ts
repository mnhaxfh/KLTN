// packages/api-client/src/patientApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

export type PatientProfileOut = components["schemas"]["PatientProfileOut"];
export type PatientProfileUpdate = components["schemas"]["PatientProfileUpdate"];
export type PatientDashboardOut = components["schemas"]["PatientDashboardOut"];
export type UpcomingAppointmentOut = components["schemas"]["UpcomingAppointmentOut"];
export type LatestAiResultOut = components["schemas"]["LatestAiResultOut"];
export type LatestPrescriptionOut = components["schemas"]["LatestPrescriptionOut"];

export function createPatientApi(api: AxiosInstance) {
  return {
    getProfile: (): Promise<PatientProfileOut> =>
      api.get<PatientProfileOut>("/patients/me").then((r) => r.data),

    updateProfile: (data: PatientProfileUpdate): Promise<PatientProfileOut> =>
      api.put<PatientProfileOut>("/patients/me", data).then((r) => r.data),

    getDashboard: (): Promise<PatientDashboardOut> =>
      api.get<PatientDashboardOut>("/patients/dashboard").then((r) => r.data),
  };
}
