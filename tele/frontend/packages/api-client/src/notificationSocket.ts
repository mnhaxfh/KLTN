import { revokeSession } from './sessionRevocation';
import { createNotificationConnection } from './notificationConnection';
import type { NotificationEvent, NotificationRenewalResult } from './notificationConnection';
import { teleSessionsEnabled, getTeleRequestContext, getTeleSessionGeneration, renewTeleSession } from './browserSession';
import { useAuthStore } from './authStore';
export function connectNotificationSocket(
  wsBaseUrl: string | undefined,
  onEvent: (data: NotificationEvent) => void,
  onConnected?: () => void,
) {
  if (!teleSessionsEnabled()) {
    const { revision, user } = useAuthStore.getState();
    const isCurrent = () => {
      const current = useAuthStore.getState();
      return !current.isRedirecting && current.revision === revision
        && current.user?.id === user?.id && current.user?.role === user?.role;
    };
    return createNotificationConnection(wsBaseUrl, onEvent, onConnected, () => {
      revokeSession();
      return 'terminal';
    }, isCurrent);
  }

  const generation = getTeleSessionGeneration();
  const isCurrent = () => getTeleSessionGeneration() === generation;
  return createNotificationConnection(wsBaseUrl, onEvent, onConnected, async (): Promise<NotificationRenewalResult> => {
    if (!isCurrent()) return 'terminal';
    const result = await renewTeleSession();
    if (!isCurrent() || result === 'ended' || result === 'reauth-required') return 'terminal';
    return result === 'restored' ? 'renewed' : 'transient';
  }, isCurrent, () => getTeleRequestContext()?.token ?? null);
}
