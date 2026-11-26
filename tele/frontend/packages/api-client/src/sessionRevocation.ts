import { useAuthStore } from './authStore';
import { beginTeleLogout, endTeleRootSession, finishTeleLogout, getTeleSessionGeneration, teleSessionsEnabled } from './browserSession';

let loginUrl: string | undefined;
let revoking = false;

export function configureSessionLogin(url: string) { loginUrl = url; }

/** End Tele locally, then let dentAI revoke its refresh token on its own origin. */
export async function logoutToDentAI(baseUrl = "http://localhost:3001") {
  if (revoking) return;
  revoking = true;
  if (teleSessionsEnabled()) {
    const sid = beginTeleLogout();
    const generation = getTeleSessionGeneration();
    const stillLeaving = () => generation === getTeleSessionGeneration() && useAuthStore.getState().isRedirecting;
    try {
      const outcome = await endTeleRootSession(sid);
      if (!stillLeaving()) { revoking = false; return; }
      if (outcome === 'first-party' && sid) {
        window.location.replace(`${baseUrl.replace(/\/+$/, "")}/?login=1&logout=tele&logout_session=${encodeURIComponent(sid)}`);
        return;
      }
      finishTeleLogout(sid);
      window.location.replace(`${baseUrl.replace(/\/+$/, "")}/?login=1`);
    } catch {
      revoking = false;
      if (stillLeaving()) window.dispatchEvent(new Event('tele-logout-failed'));
    }
    return;
  }
  useAuthStore.getState().logout({ redirecting: true });
  // Mở ngay giao diện đăng nhập; dentAI thu hồi phiên trên origin của mình.
  window.location.replace(`${baseUrl.replace(/\/+$/, "")}/?login=1&logout=tele`);
}

export function revokeSession() {
  if (revoking) return;
  revoking = true;
  // logout() releases camera/microphone before navigation.
  useAuthStore.getState().logout({ redirecting: Boolean(loginUrl) });
  if (loginUrl) window.location.replace(loginUrl);
}
