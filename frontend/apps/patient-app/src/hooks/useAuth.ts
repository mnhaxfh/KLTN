import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { createAuthApi, useAuthStore } from "@app/api-client";

const authApi = createAuthApi(api);

export function useLogin() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);

  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      authApi.login(email, password),
    onSuccess: async (token) => {
      localStorage.setItem("access_token", token.access_token); // để authApi.me() gọi được ngay
      const user = await authApi.me();
      setAuth(user, token.access_token);
      navigate(user.role === "patient" ? "/dashboard" : "/pending-approval");
    },
  });
}

export function useRegisterPatient() {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (data: { email: string; password: string; full_name: string }) =>
      authApi.register({ ...data, role: "patient" }),
    onSuccess: () => navigate("/login"),
  });
}

export function useMe(enabled: boolean) {
  return useQuery({ queryKey: ["me"], queryFn: authApi.me, enabled });
}