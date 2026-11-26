// hooks/useNotifications.ts (giống hệt ở cả 2 app)
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createNotificationApi, useAuthStore } from "@app/api-client";

const notificationApi = createNotificationApi(api);

export function useNotifications() {
  const user = useAuthStore(state => state.user);
  return useQuery({
    queryKey: ["notifications", user?.id, user?.role],
    queryFn: () => notificationApi.inbox(),
    enabled: !!user,
    refetchInterval: 30_000,
    refetchOnWindowFocus: "always",
  });
}

export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (notificationId: string) => notificationApi.markRead(notificationId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useMarkAllRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => notificationApi.markAllRead(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });
}
