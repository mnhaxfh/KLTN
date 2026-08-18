// packages/api-client/src/adminApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type DoctorAdminOut = components["schemas"]["DoctorAdminOut"]; // cần backend đã áp dụng fix mục 8.2

export function createAdminApi(api: AxiosInstance) {
  return {
    listDoctors: (approvalStatus?: string) =>
      api
        .get<DoctorAdminOut[]>("/admin/doctors", { params: approvalStatus ? { approval_status: approvalStatus } : {} })
        .then((r) => r.data),

    approveDoctor: (doctorId: string) =>
      api.put<DoctorAdminOut>(`/admin/doctors/${doctorId}/approve`).then((r) => r.data),
  };
}