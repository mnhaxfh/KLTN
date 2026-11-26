export interface NotificationEvent {
  event: string;
  id?: string;
  title?: string;
  content?: string;
  type?: string;
  data?: Record<string, unknown>;
}

export type NotificationRenewalResult = 'renewed' | 'transient' | 'terminal';

export function createNotificationConnection(
  wsBaseUrl: string | undefined,
  onEvent: (data: NotificationEvent) => void,
  onConnected?: () => void,
  onSessionExpired: () => void | boolean | NotificationRenewalResult | Promise<void | boolean | NotificationRenewalResult> = () => {},
  isSessionCurrent: () => boolean = () => true,
  verifiedToken?: () => string | null,
): { close: () => void } {
  const readToken = verifiedToken ?? (() => localStorage.getItem('access_token'));
  if (!verifiedToken && !readToken()) return { close: () => {} };

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsBase = (wsBaseUrl?.trim() || `${protocol}//${window.location.host}`).replace(/\/$/, '');
  let socket: WebSocket | undefined;
  let socketToken: string | null = null;
  let rejectedToken: string | null = null;
  let stopped = false;
  let recovering = false;
  let retryTimer: number | undefined;
  let attempts = 0;

  function clearRetry() {
    window.clearTimeout(retryTimer);
    retryTimer = undefined;
  }

  function close() {
    if (stopped) return;
    stopped = true;
    clearRetry();
    window.removeEventListener('tele-session-revoked', close);
    window.removeEventListener('online', reconnect);
    window.removeEventListener('tele-token-renewed', reconnect);
    window.removeEventListener('tele-session-available', reconnect);
    socket?.close();
  }

  function current() {
    if (stopped) return false;
    if (isSessionCurrent()) return true;
    close();
    return false;
  }

  function retry() {
    if (!current() || retryTimer !== undefined) return;
    retryTimer = window.setTimeout(reconnect, Math.min(1000 * 2 ** attempts++, 30000));
  }

  function recover() {
    if (recovering || !current()) return;
    recovering = true;
    let result: ReturnType<typeof onSessionExpired>;
    try {
      result = onSessionExpired();
    } catch {
      recovering = false;
      if (verifiedToken) retry();
      return;
    }
    void Promise.resolve(result).then(outcome => {
      recovering = false;
      if (!current()) return;
      if (outcome === 'terminal' || (!verifiedToken && outcome !== 'renewed' && outcome !== true && outcome !== 'transient')) {
        close();
        return;
      }
      const token = readToken();
      if (token && token !== rejectedToken) reconnect();
      else if (verifiedToken) retry();
    }, () => {
      recovering = false;
      if (verifiedToken) retry();
    });
  }

  function reconnect() {
    clearRetry();
    if (!current() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const token = readToken();
    if (!token || token === rejectedToken) {
      if (verifiedToken) recover();
      return;
    }
    if (socket && socket.readyState !== WebSocket.CLOSED) {
      if (token === socketToken) return;
      const previous = socket;
      socket = undefined;
      previous.close();
    }

    let connection: WebSocket;
    try {
      connection = new WebSocket(`${wsBase}/ws/notifications?token=${encodeURIComponent(token)}`);
    } catch { retry(); return; }
    socket = connection;
    socketToken = token;
    const acceptsMessage = () => socket === connection && current() && readToken() === token;
    connection.onopen = () => {
      if (!acceptsMessage()) return;
      attempts = 0;
      onConnected?.();
    };
    connection.onmessage = msg => {
      if (!acceptsMessage()) return;
      try {
        const data = JSON.parse(msg.data);
        if (data && typeof data.event === 'string') onEvent(data);
      } catch { /* Bỏ qua thông điệp không hợp lệ. */ }
    };
    connection.onclose = event => {
      if (socket !== connection || !current()) return;
      socket = undefined;
      if (!verifiedToken && readToken() !== token) { close(); return; }
      if (event.code === 4401) {
        rejectedToken = token;
        // A renewal may already have installed a replacement credential.
        const replacement = readToken();
        if (replacement && replacement !== token) reconnect();
        else recover();
      } else retry();
    };
  }

  window.addEventListener('tele-session-revoked', close);
  window.addEventListener('online', reconnect);
  window.addEventListener('tele-token-renewed', reconnect);
  window.addEventListener('tele-session-available', reconnect);
  reconnect();
  return { close };
}
