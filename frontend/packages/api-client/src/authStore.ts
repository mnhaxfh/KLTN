// packages/api-client/src/authStore.ts
import { create } from "zustand";
import type { UserOut } from "./authApi";

interface AuthState {
  user: UserOut | null;
  isAuthenticated: boolean;
  setAuth: (user: UserOut, token: string) => void;
  logout: () => void;
  hydrate: () => void; // đọc lại từ localStorage lúc reload trang
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,

  setAuth: (user, token) => {
    localStorage.setItem("access_token", token);
    localStorage.setItem("user", JSON.stringify(user));
    set({ user, isAuthenticated: true });
  },

  logout: () => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("user");
    set({ user: null, isAuthenticated: false });
  },

  hydrate: () => {
    const token = localStorage.getItem("access_token");
    const userStr = localStorage.getItem("user");
    if (token && userStr) {
      try {
        set({ user: JSON.parse(userStr) as UserOut, isAuthenticated: true });
      } catch {
        // localStorage bị corrupt — clear luôn
        localStorage.removeItem("access_token");
        localStorage.removeItem("user");
      }
    }
  },
}));
