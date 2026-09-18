// packages/api-client/src/authStore.ts
import { create } from "zustand";
import type { UserOut } from "./authApi";

interface AuthState {
  user: UserOut | null;
  isAuthenticated: boolean;
  hydrated: boolean;
  setAuth: (user: UserOut, token: string) => void;
  logout: () => void;
  hydrate: () => void;
}

// Chạy đồng bộ ngay khi module load — TRƯỚC lần render đầu tiên của React.
// Nhờ vậy RequireAuth và RoleRedirect đọc được đúng trạng thái ngay từ render đầu,
// không bị redirect về /login rồi loop.
function readFromStorage(): { user: UserOut | null; isAuthenticated: boolean } {
  try {
    const token = localStorage.getItem("access_token");
    const userStr = localStorage.getItem("user");
    if (token && userStr) {
      return { user: JSON.parse(userStr) as UserOut, isAuthenticated: true };
    }
  } catch {
    localStorage.removeItem("access_token");
    localStorage.removeItem("user");
  }
  return { user: null, isAuthenticated: false };
}

export const useAuthStore = create<AuthState>((set) => ({
  // Khởi tạo từ localStorage ngay lập tức — không cần chờ useEffect
  ...readFromStorage(),
  hydrated: true,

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

  // Giữ lại để không break caller cũ gọi hydrate() trong useEffect
  hydrate: () => {
    set({ ...readFromStorage(), hydrated: true });
  },
}));
