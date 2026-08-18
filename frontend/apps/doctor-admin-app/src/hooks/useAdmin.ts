// apps/doctor-admin-app/src/hooks/useAdmin.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createAdminApi } from "@app/api-client";

const adminApi = createAdminApi(api);

export function usePendingDoctors() {
  return useQuery({
    queryKey: ["admin", "doctors", "pending"],
    queryFn: () => adminApi.listDoctors("pending"),
  });
}

export function useApproveDoctor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminApi.approveDoctor,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "doctors"] }),
  });
}