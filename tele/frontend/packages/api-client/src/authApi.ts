// packages/api-client/src/authApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

type UserRegister = components["schemas"]["UserRegister"];

// Extend UserOut với approval_status mới thêm vào backend
export type UserOut = components["schemas"]["UserOut"] & {
  approval_status?: string | null;
  display_email?: string | null;
  profile_observed_at?: string | null;
};

type Token = components["schemas"]["Token"];

export function createAuthApi(api: AxiosInstance) {
  return {
    register: (data: UserRegister) =>
      api.post<UserOut>("/auth/register", data).then((r) => r.data),

    login: (email: string, password: string) => {
      // Backend nhận application/x-www-form-urlencoded, field "username" (không phải "email")
      const form = new URLSearchParams();
      form.append("username", email);
      form.append("password", password);
      return api
        .post<Token>("/auth/login", form, {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        })
        .then((r) => r.data);
    },

    me: () => api.get<UserOut>("/auth/me").then((r) => r.data),
  };
}
