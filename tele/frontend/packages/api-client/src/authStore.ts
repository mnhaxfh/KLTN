// packages/api-client/src/authStore.ts
import { create } from "zustand";
import type { UserOut } from "./authApi";

let requiresBootstrap = false;
export function configureAuthStoreBootstrap(required: boolean) { requiresBootstrap = required; }

interface AuthState {
  user: UserOut | null;
  isAuthenticated: boolean;
  isRedirecting: boolean;
  hydrated: boolean;
  revision: number;
  setAuth: (user: UserOut, token: string) => void;
  renewAuth: (token: string) => void;
  logout: (options?: { redirecting?: boolean }) => void;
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
    // Unified sessions verify and replace a damaged cache through the coordinator.
  }
  return { user: null, isAuthenticated: false };
}

export const useAuthStore = create<AuthState>((set) => ({
  // Khởi tạo từ localStorage ngay lập tức — không cần chờ useEffect
  ...readFromStorage(),
  isRedirecting: false,
  hydrated: true,
  revision: 0,

  setAuth: (user, token) => {
    localStorage.setItem("access_token", token);
    localStorage.setItem("user", JSON.stringify(user));
    set(state => ({ user, isAuthenticated: true, isRedirecting: false, hydrated: true, revision: state.revision + 1 }));
  },

  renewAuth: token => {
    localStorage.setItem('access_token', token);
    // Không thay user/role hoặc phát sự kiện thu hồi khi chỉ đổi JWT.
    window.dispatchEvent(new Event('tele-token-renewed'));
  },

  logout: (options) => {
    window.dispatchEvent(new Event('tele-session-revoked'));
    localStorage.removeItem("access_token");
    localStorage.removeItem("user");
    set(state => ({ user: null, isAuthenticated: false,
      revision: state.revision + 1,
      isRedirecting: state.isRedirecting || Boolean(options?.redirecting) }));
  },

  // Giữ lại để không break caller cũ gọi hydrate() trong useEffect
  hydrate: () => {
    set({ ...readFromStorage(), hydrated: true });
  },
}));

// Logout in one tab also releases the session/media in other tabs on this origin.
window.addEventListener('storage', (event: StorageEvent) => {
  if (requiresBootstrap) return; // The unified coordinator owns all transitions.
  if ((event.key === 'access_token' || event.key === null) && !localStorage.getItem('access_token')) {
    useAuthStore.getState().logout();
  } else if (event.key === 'access_token' && event.newValue) {
    const claims = (token: string | null) => {
      try { const value = JSON.parse(atob(token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return `${value.sid}:${value.sub}`; }
      catch { return ''; }
    };
    if (claims(event.oldValue) && claims(event.oldValue) === claims(event.newValue)) {
      window.dispatchEvent(new Event('tele-token-renewed'));
    } else {
      window.dispatchEvent(new Event('tele-session-revoked'));
      useAuthStore.setState(state => ({ ...readFromStorage(), revision: state.revision + 1,
        ...(requiresBootstrap ? { hydrated: false } : {}) }));
      // Token của danh tính khác không được dùng cùng cache/form cũ. Trường hợp
      // chưa có token (hai tab SSO đầu tiên) chờ backend xác minh vé đang đổi.
      if (requiresBootstrap && event.oldValue) window.location.replace('/');
    }
  } else if (event.key === 'user' && event.newValue) {
    useAuthStore.setState({ ...readFromStorage() });
  }
});
