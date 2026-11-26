import { useQuery } from "@tanstack/react-query";
import { useUI } from "@app/ui";
import { api } from "../api";
import type { ClinicalContextResponse } from "../lib/clinicalContext";

/** Extracted without changing the endpoint, key, enabled option or isFetching semantics. */
export function useClinicalContext(appointmentId: string | undefined) {
  const { identity } = useUI();
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["clinicalContext", appointmentId, identity],
    queryFn: async () => {
      const res = await api.get<ClinicalContextResponse>(`/appointments/${appointmentId}/clinical-context`);
      return res.data;
    },
    enabled: Boolean(appointmentId),
  });
  return { data, isLoading: isFetching, isError, refetch };
}
