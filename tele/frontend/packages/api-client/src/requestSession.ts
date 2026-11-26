import {
  getTeleRequestContext,
  getTeleSessionGeneration,
  isTeleRequestCurrent,
  renewTeleSession,
  teleSessionsEnabled,
} from './browserSession';

/** For forms and loaded assets, token renewal does not change ownership. */
export function captureTeleSessionOwner(): number | string | null {
  return teleSessionsEnabled() ? getTeleSessionGeneration() : localStorage.getItem('access_token');
}

export async function getOrRestoreTeleRequestContext(generation: number) {
  if (generation !== getTeleSessionGeneration()) return null;
  const context = getTeleRequestContext();
  if (context?.generation === generation) return context;
  if (await renewTeleSession() !== 'restored') return null;
  const restored = getTeleRequestContext();
  return restored?.generation === generation ? restored : null;
}

export async function fetchTeleAsset(
  url: string,
  owner: ReturnType<typeof captureTeleSessionOwner>,
  { readErrorCode, ...options }: { signal: AbortSignal; cache?: RequestCache; readErrorCode?: boolean },
): Promise<{ status: number; blob: Blob | null; errorCode?: string }> {
  const send = (token: string) => fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}` },
  });
  const stillOwnsRequest = () => typeof owner === 'number'
    ? isTeleRequestCurrent(owner)
    : captureTeleSessionOwner() === owner;

  const context = typeof owner === 'number' && await getOrRestoreTeleRequestContext(owner)
    ? getTeleRequestContext() : null;
  const token = typeof owner === 'string' ? owner : context?.token;
  options.signal.throwIfAborted();
  if (!token || !stillOwnsRequest()) return { status: 401, blob: null };

  let response = await send(token);
  if (response.status === 401 && typeof owner === 'number' && owner === getTeleSessionGeneration()) {
    const outcome = await renewTeleSession();
    const restored = outcome === 'restored' ? getTeleRequestContext() : null;
    options.signal.throwIfAborted();
    if (restored?.generation === owner) response = await send(restored.token);
  }
  const blob = response.ok ? await response.blob() : null;
  const detail = !response.ok && readErrorCode && response.headers.get('content-type')?.includes('application/json')
    ? (await response.json().catch(() => null))?.detail
    : undefined;
  options.signal.throwIfAborted();
  if (!stillOwnsRequest()) return { status: 401, blob: null };
  return typeof detail?.code === 'string'
    ? { status: response.status, blob, errorCode: detail.code }
    : { status: response.status, blob };
}
