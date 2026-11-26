import { useAuthStore, configureAuthStoreBootstrap } from './authStore';
import type { UserOut } from './authApi';
import { mergeDisplayProfile, profileText, profileVersion } from './displayProfile';
import { DisplayProfileCache, PROFILE_SIGNAL, type DisplayProfile } from './sessionCache';

export interface TeleSessionOptions { enabled: boolean; audience: 'patient' | 'staff' }
export type TeleSessionOutcome = 'restored' | 'superseded' | 'temporarily-unavailable' | 'reauth-required' | 'ended';

interface SessionMetadata {
  session_id: string;
  user_id: number;
  role: string;
  csrf_token: string;
  expires_at: string;
  server_time: string;
}

interface VerifiedSession {
  token: string;
  sid: string;
  user: UserOut;
  exp: number;
}

interface SessionSnapshot {
  generation: number;
  installed: VerifiedSession | null;
  cachedToken: string | null;
  pendingLogout: string | null;
  endedSession: string | null;
}

interface ReconcileOperation {
  force: boolean;
  generation: number;
  installed: VerifiedSession | null;
  promise: Promise<TeleSessionOutcome>;
}

const keys = { token: 'access_token', user: 'user', pending: 'tele_logout_pending', ended: 'tele_session_ended' };
const checkInterval = 30_000;
const renewAhead = 5 * 60_000;
let config: (TeleSessionOptions & { root: string; api: string; login: string }) | null = null;
let verified: VerifiedSession | null = null;
let generation = 0;
let observedToken: string | null = null;
let localLogoutSid: string | null = null;
let displacedUserId: string | undefined;
let expectedRoot: Pick<SessionMetadata, 'session_id' | 'role'> | null = null;
let metadata: SessionMetadata | null = null;
let observedAt = 0;
let lastTouch = -Infinity;
let activityVersion = 0;
let touchedActivity = 0;
let flight: ReconcileOperation | null = null;
let displayedProfileVersion: string | undefined;
const profileCache = new DisplayProfileCache();

function cached(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function persist(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch { return false; /* The verified in-memory session works without storage. */ }
}

export function teleTokenClaims(token = cached(keys.token)) {
  try {
    const parts = token?.split('.');
    if (parts?.length !== 3) return null;
    const value = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    const { sid, sub, role, exp } = value ?? {};
    return typeof sid === 'string' && sid && typeof sub === 'string' && sub
      && typeof role === 'string' && role && typeof exp === 'number' && Number.isFinite(exp)
      ? { sid, sub, role, exp } : null;
  } catch { return null; }
}

function belongsTo(token: string | null, session: VerifiedSession) {
  const claims = teleTokenClaims(token);
  return claims?.sid === session.sid && claims.sub === session.user.id && claims.role === session.user.role;
}

export class TeleSessionError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly sessionId?: string;

  constructor(status: number, code?: string, sessionId?: string) {
    super(status === 403 ? 'Ứng dụng này không phù hợp với vai trò tài khoản.'
      : 'Chưa khôi phục được phiên đăng nhập. Vui lòng mở lại từ dentAI hoặc thử lại.');
    this.status = status;
    this.code = code;
    this.sessionId = sessionId;
  }
}

export function configureTeleSession(options: TeleSessionOptions | undefined, api: string, login: string) {
  configureAuthStoreBootstrap(Boolean(options?.enabled));
  if (!options?.enabled) { config = null; return; }
  config = { ...options, api: api.replace(/\/+$/, ''), root: new URL(login).origin, login };
  useAuthStore.setState({ hydrated: false, user: null, isAuthenticated: false });
}

export function teleSessionsEnabled() { return Boolean(config?.enabled); }
export function getTeleSessionGeneration() { return generation; }
export function getTeleSessionMetadata() { return metadata; }

function hasLogout(sid: string) {
  return localLogoutSid === sid || cached(keys.pending) === sid || cached(keys.ended) === sid;
}

function currentServerTime() {
  return metadata ? Date.parse(metadata.server_time) + performance.now() - observedAt : Date.now();
}

export function getTeleRequestContext(): { token: string; generation: number } | null {
  if (!verified || hasLogout(verified.sid) || verified.exp * 1000 <= currentServerTime()) return null;
  const token = cached(keys.token);
  // Cross-tab writes can precede their storage event. The cache never supplies
  // the credential. A changed, suspect cache requires reconciliation first.
  if (token !== observedToken && !belongsTo(token, verified)) return null;
  return { token: verified.token, generation };
}

export function isTeleRequestCurrent(expected: number) {
  return getTeleRequestContext()?.generation === expected;
}

export function captureTeleSsoAttempt(): SessionSnapshot {
  return {
    generation, installed: verified, cachedToken: cached(keys.token),
    pendingLogout: localLogoutSid ?? cached(keys.pending), endedSession: cached(keys.ended),
  };
}

function isCurrent(snapshot: SessionSnapshot, candidate?: VerifiedSession, now = captureTeleSsoAttempt()) {
  if (snapshot.generation !== now.generation) return false;
  if (snapshot.installed && !sameSession(now.installed, snapshot.installed)) return false;
  // Two cold SSO responses for one owner may arrive together. A response for a
  // different owner cannot replace the first install even when storage is denied.
  if (!snapshot.installed && now.installed && (!candidate || !sameSession(now.installed, candidate))) return false;
  if (snapshot.pendingLogout !== now.pendingLogout || snapshot.endedSession !== now.endedSession) return false;
  return snapshot.cachedToken === now.cachedToken || Boolean(candidate && belongsTo(now.cachedToken, candidate));
}

async function request<T>(url: string, body?: unknown, csrf?: string, token?: string): Promise<T> {
  const response = await fetch(url, { credentials: 'include', cache: 'no-store', redirect: 'error',
    method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRFToken': csrf } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = typeof data?.detail === 'object' ? data.detail : data;
    throw new TeleSessionError(response.status,
      typeof error?.code === 'string' ? error.code : undefined,
      typeof error?.session_id === 'string' ? error.session_id : undefined);
  }
  if (!data || typeof data !== 'object') throw new TeleSessionError(503);
  return data;
}

function checkAudience(role: string, audience: TeleSessionOptions['audience']) {
  const allowed = audience === 'patient' ? ['patient'] : ['doctor', 'receptionist', 'admin'];
  if (!allowed.includes(role)) throw new TeleSessionError(403, 'session_audience_mismatch');
}

function checkRoot(root: SessionMetadata, options: NonNullable<typeof config>) {
  if (typeof root.session_id !== 'string' || !root.session_id || typeof root.csrf_token !== 'string'
    || !root.csrf_token || !Number.isFinite(Date.parse(root.server_time))
    || !Number.isFinite(Date.parse(root.expires_at))) throw new TeleSessionError(503);
  checkAudience(root.role, options.audience);
  return root;
}

function remember(root: SessionMetadata) {
  metadata = root;
  observedAt = performance.now();
}

function verifiedSession(user: UserOut, token: string, sid?: string | null): VerifiedSession {
  const claims = teleTokenClaims(token);
  if (!sid || !claims || claims.sid !== sid || claims.sub !== user?.id || claims.role !== user?.role)
    throw new TeleSessionError(503, 'session_response_invalid');
  return { user, token, sid, exp: claims.exp };
}

function sameSession(a: VerifiedSession | null, b: VerifiedSession) {
  return a?.sid === b.sid && a.user.id === b.user.id && a.user.role === b.user.role;
}

function emit(name: string, userId?: string) {
  window.dispatchEvent(userId ? new CustomEvent(name, { detail: { userId } }) : new Event(name));
}

function profileIdentity(session: VerifiedSession) {
  return JSON.stringify([session.sid, session.user.id, session.user.role]);
}

function applySharedProfile(session: VerifiedSession, profile: DisplayProfile | null) {
  const user = useAuthStore.getState().user;
  if (!profile || !user || user.id !== session.user.id || user.role !== session.user.role
    || (displayedProfileVersion && displayedProfileVersion >= profile.version)) return;
  displayedProfileVersion = profile.version;
  const full_name = profile.name ?? user.full_name;
  const display_email = profile.email ?? user.display_email;
  if (full_name !== user.full_name || display_email !== user.display_email) {
    useAuthStore.setState({ user: { ...user, full_name, display_email } });
  }
}

function syncDisplayProfile(session: VerifiedSession, profile?: DisplayProfile) {
  const snapshot = captureTeleSsoAttempt();
  const owns = () => sameSession(verified, session) && isCurrent(snapshot, session) && !hasLogout(session.sid);
  const operation = profile
    ? profileCache.publish(profile, owns)
    : profileCache.read(profileIdentity(session)).then(profile => ({ profile, changed: false }));
  void operation.then(result => {
    if (!owns()) return;
    applySharedProfile(session, result.profile);
    if (result.changed && result.profile) persist(PROFILE_SIGNAL, result.profile.version);
  }).catch(() => { /* Verified in-memory data remains usable without IndexedDB. */ });
}

function prepareDisplayProfile(next: VerifiedSession, previous: UserOut | null, authoritative: boolean) {
  if (!authoritative) return { user: previous ?? next.user };
  const version = profileVersion(next.user.profile_observed_at);
  const currentOrNewer = !displayedProfileVersion || Boolean(version && version >= displayedProfileVersion);
  const merged = mergeDisplayProfile(next.user, previous);
  const full_name = currentOrNewer ? merged.full_name : previous?.full_name;
  const display_email = currentOrNewer ? merged.display_email : previous?.display_email;
  const approval_status = 'approval_status' in next.user ? next.user.approval_status : previous?.approval_status;
  const unchanged = previous && previous.full_name === full_name && previous.display_email === display_email
    && previous.approval_status === approval_status && previous.email === next.user.email;
  return {
    user: unchanged ? previous : { ...merged, full_name, display_email, approval_status },
    // Publish only fields from this response, without promoting old fallback data.
    profile: version && currentOrNewer ? {
      identity: profileIdentity(next), version, name: profileText(next.user.full_name),
      email: profileText(next.user.display_email),
    } : undefined,
  };
}

function clearVerified(reason: 'ended' | 'reauth-required', redirecting = false, removeCache = true) {
  const old = verified;
  generation++;
  verified = null;
  displayedProfileVersion = undefined;
  metadata = null;
  expectedRoot = null;
  displacedUserId = undefined;
  touchedActivity = activityVersion;
  const previousToken = cached(keys.token);
  if (removeCache && old && (previousToken === old.token || belongsTo(previousToken, old))) {
    persist(keys.token, null);
    persist(keys.user, null);
  }
  useAuthStore.setState({ user: null, isAuthenticated: false, hydrated: false,
    isRedirecting: redirecting, revision: generation });
  if (old && reason === 'ended') void profileCache.forget(profileIdentity(old)).catch(() => {});
  if (old) emit(reason === 'ended' ? 'tele-session-revoked' : 'tele-session-access-lost', old.user.id);
}

function applySession(next: VerifiedSession, snapshot: SessionSnapshot, root?: SessionMetadata, authoritativeProfile = true) {
  const beforeWrite = captureTeleSsoAttempt();
  if (!isCurrent(snapshot, next, beforeWrite) || hasLogout(next.sid)) return false;
  const previous = beforeWrite.installed;
  const same = sameSession(previous, next);
  const displaced = displacedUserId;
  const cacheBaseline = persist(keys.token, next.token) ? next.token : beforeWrite.cachedToken;
  const cacheMatches = () => {
    const actual = cached(keys.token);
    return actual === cacheBaseline || belongsTo(actual, next);
  };
  if (!cacheMatches() || hasLogout(next.sid)) return false;
  if (previous && !same) {
    clearVerified(previous.user.id === next.user.id ? 'reauth-required' : 'ended', false, false);
  }
  if (!cacheMatches() || hasLogout(next.sid)) return false;
  const display = prepareDisplayProfile(next, same ? useAuthStore.getState().user : null, authoritativeProfile);
  if (!same && belongsTo(cached(keys.token), next)) persist(keys.user, JSON.stringify(display.user));
  if (!cacheMatches() || hasLogout(next.sid)) return false;
  // Applying a server-verified session and publishing its credential happen
  // together. Subscribers see the new credential only after ownership is set.
  verified = next;
  if (display.profile) displayedProfileVersion = display.profile.version;
  displacedUserId = undefined;
  expectedRoot = null;
  observedToken = cacheBaseline;
  if (root) remember(root);
  if (displaced && displaced !== next.user.id) emit('tele-session-revoked', displaced);
  useAuthStore.setState({ user: display.user, isAuthenticated: true, hydrated: true,
    isRedirecting: false, revision: generation });
  syncDisplayProfile(next, display.profile);
  if (!same || previous?.token !== next.token) emit('tele-token-renewed');
  emit('tele-session-available');
  return true;
}

/** Only call with the result of the backend's one-time SSO exchange. */
export function acceptTeleSsoSession(user: UserOut, token: string, sid?: string | null, snapshot?: SessionSnapshot) {
  if (!config?.enabled) { useAuthStore.getState().setAuth(user, token); return true; }
  const next = verifiedSession(user, token, sid);
  checkAudience(user.role, config.audience);
  if (!snapshot || hasLogout(next.sid) || !isCurrent(snapshot, next)) throw new TeleSessionError(409, 'session_changed');
  if (verified && !sameSession(verified, next) && snapshot.cachedToken !== verified.token)
    throw new TeleSessionError(409, 'session_changed');
  const pending = localLogoutSid ?? cached(keys.pending);
  if (!applySession(next, snapshot)) throw new TeleSessionError(409, 'session_changed');
  if (pending && pending !== next.sid) finishTeleLogout(pending);
  return true;
}

function terminal(error: TeleSessionError, sid: string | undefined) {
  return Boolean(sid && error.sessionId === sid && ['session_revoked', 'session_expired'].includes(error.code ?? ''));
}

function confirmedEnd(error: TeleSessionError): 'ended' | 'reauth-required' {
  return error.code === 'session_revoked' ? 'ended' : 'reauth-required';
}

async function withoutRoot(error: TeleSessionError, options: NonNullable<typeof config>, snapshot: SessionSnapshot): Promise<TeleSessionOutcome> {
  const old = verified;
  const saved = cached(keys.token);
  const savedClaims = teleTokenClaims(saved);
  if (terminal(error, old?.sid ?? savedClaims?.sid)) return confirmedEnd(error);
  // A sibling tab might already have renewed a token while our root cookie
  // is unavailable. Check it with the backend before accepting it.
  const tokens = old && saved !== old.token && belongsTo(saved, old)
    ? [saved, old.token] : [old?.token ?? saved];
  let unavailable = false;
  for (const token of tokens) {
    const claims = teleTokenClaims(token);
    if (!claims || !token || hasLogout(claims.sid)) continue;
    if (expectedRoot && (claims.sid !== expectedRoot.session_id || claims.role !== expectedRoot.role)) continue;
    try {
      const user = await request<UserOut>(`${options.api}/auth/me`, undefined, undefined, token);
      const candidate = verifiedSession(user, token, claims.sid);
      if (!isCurrent(snapshot, candidate) || old !== verified) return 'superseded';
      checkAudience(candidate.user.role, options.audience);
      if (old && token !== old.token) {
        return applySession(candidate, snapshot) ? 'restored' : 'superseded';
      }
      // A valid JWT still works, but it cannot mint a new one without the cookie.
      if (!old && !applySession(candidate, snapshot)) return 'superseded';
      if (old) observedToken = !savedClaims || belongsTo(saved, old) ? saved : old.token;
      return 'temporarily-unavailable';
    } catch (failure) {
      if (!isCurrent(snapshot, old ?? undefined) || old !== verified) return 'superseded';
      if (failure instanceof TeleSessionError) {
        if (terminal(failure, claims.sid)) return confirmedEnd(failure);
        if (failure.status === 401 || failure.status === 403) continue;
      }
      unavailable = true;
    }
  }
  return unavailable ? 'temporarily-unavailable' : 'reauth-required';
}

async function reconcile(options: NonNullable<typeof config>, operation: ReconcileOperation): Promise<TeleSessionOutcome> {
  let snapshot = captureTeleSsoAttempt();
  let old = verified;
  operation.generation = snapshot.generation;
  operation.installed = old;
  try {
    const ownerSid = old?.sid ?? expectedRoot?.session_id;
    if (snapshot.pendingLogout && (!ownerSid || ownerSid === snapshot.pendingLogout)) {
      const result = await endTeleRootSession(snapshot.pendingLogout);
      if (!isCurrent(snapshot)) return 'superseded';
      if (result === 'first-party') {
        if (old && old.sid === snapshot.pendingLogout) clearVerified('ended', true);
        window.location.replace(firstPartyLogoutUrl(options.login, snapshot.pendingLogout));
        return 'ended';
      }
      finishTeleLogout(snapshot.pendingLogout);
      if (result !== 'different-session') {
        if (old?.sid === snapshot.pendingLogout) clearVerified('ended', true);
        window.location.replace(options.login);
        return 'ended';
      }
      return 'superseded'; // Re-read the new cookie with a new snapshot.
    }

    if (old && hasLogout(old.sid)) {
      return 'ended';
    }

    let root = checkRoot(await request<SessionMetadata>(`${options.root}/api/auth/session/`), options);
    if (!isCurrent(snapshot, old ?? undefined)) return 'superseded';
    if (hasLogout(root.session_id)) return !old || old.sid === root.session_id ? 'ended' : 'reauth-required';
    if (old && (root.session_id !== old.sid || root.role !== old.user.role)) {
      const oldUserId = old.user.id;
      // Root has already switched, so a failure minting B's token cannot leave
      // A's protected routes or media visible. Decide draft cleanup after B is verified.
      clearVerified('reauth-required', false, false);
      displacedUserId = oldUserId;
      expectedRoot = root;
      snapshot = captureTeleSsoAttempt();
      old = verified;
      operation.generation = snapshot.generation;
      operation.installed = old;
    } else if (expectedRoot) {
      expectedRoot = root;
    }

    // Idle activity belongs to the verified root session, independently of JWT
    // renewal. The cookie can still authenticate it when the Tele JWT expires.
    if (old && activityVersion !== touchedActivity && performance.now() - lastTouch >= checkInterval) {
      const activity = activityVersion;
      try {
        const result = checkRoot({ ...root, ...await request<Partial<SessionMetadata>>(
          `${options.root}/api/auth/session/activity/`, { session_id: root.session_id, activity: true }, root.csrf_token),
        }, options);
        if (!isCurrent(snapshot, old)) return 'superseded';
        if (result.session_id !== root.session_id || result.role !== root.role) throw new TeleSessionError(409);
        root = result;
        lastTouch = performance.now();
        touchedActivity = activity;
      } catch (error) {
        if (!isCurrent(snapshot, old)) return 'superseded';
        // Preserve pending activity on transient failure without preventing JWT
        // renewal. Authentication/conflict responses still follow reconciliation.
        if (error instanceof TeleSessionError && error.status < 500) throw error;
      }
    }

    const needsToken = operation.force || !old || !getTeleRequestContext()
      || old.exp * 1000 - Date.parse(root.server_time) <= renewAhead;
    if (!needsToken && old) {
      remember(root);
      if (operation.force) return 'superseded';
      emit('tele-session-available');
      return 'restored';
    }

    const grant = await request<{ grant: string; session_id: string }>(`${options.root}/api/auth/session/grant/`,
      { session_id: root.session_id, audience: options.audience }, root.csrf_token);
    if (!isCurrent(snapshot, old ?? undefined)) return 'superseded';
    if (grant.session_id !== root.session_id || typeof grant.grant !== 'string' || !grant.grant)
      throw new TeleSessionError(409);
    const result = await request<{ access_token: string; session_id: string; user_id: string; role: string; user?: UserOut | null }>(
      `${options.api}/auth/session/renew`, { grant: grant.grant, session_id: root.session_id, audience: options.audience });
    if (!isCurrent(snapshot, old ?? undefined)) return 'superseded';
    if (result.session_id !== root.session_id || result.role !== root.role) throw new TeleSessionError(409);
    const existingUser = old?.sid === root.session_id && old.user.id === result.user_id && old.user.role === result.role
      ? old.user : null;
    const user = result.user ?? existingUser ?? await request<UserOut>(`${options.api}/auth/me`, undefined, undefined, result.access_token);
    if (user.id !== result.user_id || user.role !== result.role) throw new TeleSessionError(409);
    const next = verifiedSession(user, result.access_token, result.session_id);
    if (!isCurrent(snapshot, next) || hasLogout(next.sid)) return 'superseded';
    return applySession(next, snapshot, root, Boolean(result.user || !existingUser)) ? 'restored' : 'superseded';
  } catch (error) {
    if (!isCurrent(snapshot, old ?? undefined)) return 'superseded';
    if (!(error instanceof TeleSessionError)) return 'temporarily-unavailable';
    if (error.status === 409 || error.code === 'session_grant_invalid') return 'superseded';
    if (error.code === 'session_audience_mismatch') return 'reauth-required';
    if (error.status !== 401) return 'temporarily-unavailable';
    if (terminal(error, old?.sid)) return confirmedEnd(error);
    return withoutRoot(error, options, snapshot);
  }
}

function reconcileSession(force: boolean): Promise<TeleSessionOutcome> {
  if (!config?.enabled) return Promise.resolve('superseded');
  if (flight) {
    flight.force ||= force;
    return flight.promise;
  }
  const options = config;
  const operation: ReconcileOperation = { force, generation, installed: verified, promise: Promise.resolve('superseded') };
  const ownsAttempt = () => operation.generation === generation && (operation.installed
    ? sameSession(verified, operation.installed) : verified === null);
  operation.promise = (async () => {
    let outcome = await reconcile(options, operation);
    if (outcome === 'superseded' && ownsAttempt()) outcome = await reconcile(options, operation);
    if (operation.generation !== generation && outcome !== 'restored') return 'superseded';
    if ((outcome === 'ended' || outcome === 'reauth-required') && verified !== operation.installed) return 'superseded';
    if (outcome === 'ended') {
      if (verified) {
        persist(keys.ended, verified.sid);
        clearVerified('ended');
      }
    } else if (outcome === 'reauth-required' && verified) {
      clearVerified('reauth-required');
    } else if (outcome === 'temporarily-unavailable' || (outcome === 'superseded' && ownsAttempt())) {
      emit('tele-session-unavailable');
    }
    return outcome;
  })().finally(() => { if (flight === operation) flight = null; });
  flight = operation;
  return operation.promise;
}

export function bootstrapTeleSession() { return reconcileSession(true); }
export function renewTeleSession() { return reconcileSession(true); }

window.addEventListener('storage', (event: StorageEvent) => {
  if (config?.enabled && event.key === PROFILE_SIGNAL) {
    if (verified && getTeleRequestContext()) syncDisplayProfile(verified);
    return;
  }
  if (!config?.enabled || (event.key !== null && ![keys.token, keys.pending, keys.ended].includes(event.key))) return;
  if (verified && hasLogout(verified.sid)) {
    clearVerified('ended');
  } else if (verified && cached(keys.token) !== observedToken && belongsTo(cached(keys.token), verified)) {
    // Same-owner token rotation in another tab is a hint. Use our own JWT.
    return;
  }
  if (!useAuthStore.getState().isRedirecting) void reconcileSession(false);
});

export function startTeleSessionSync() {
  if (!config?.enabled) return () => {};
  let stopped = false;
  const activity = (event: Event) => {
    if (event.isTrusted && document.visibilityState === 'visible') activityVersion++;
  };
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
  const tick = () => stopped || useAuthStore.getState().isRedirecting ? undefined : reconcileSession(false);
  const wake = () => { if (document.visibilityState === 'visible') void tick(); };
  events.forEach(name => window.addEventListener(name, activity, { passive: true }));
  const interval = window.setInterval(tick, checkInterval);
  window.addEventListener('online', wake);
  document.addEventListener('visibilitychange', wake);
  void tick();
  return () => {
    stopped = true;
    window.clearInterval(interval);
    events.forEach(name => window.removeEventListener(name, activity));
    window.removeEventListener('online', wake);
    document.removeEventListener('visibilitychange', wake);
  };
}

export function teleSessionRemaining() {
  return metadata ? Math.max(0, Date.parse(metadata.expires_at) - currentServerTime()) : Infinity;
}

export function beginTeleLogout() {
  const sid = verified?.sid ?? localLogoutSid ?? cached(keys.pending) ?? undefined;
  if (sid) {
    localLogoutSid = sid;
    persist(keys.pending, sid);
    persist(keys.ended, sid);
  }
  clearVerified('ended', true);
  return sid;
}

export function finishTeleLogout(sid: string | undefined) {
  if (sid && localLogoutSid === sid) localLogoutSid = null;
  if (sid && cached(keys.pending) === sid) persist(keys.pending, null);
}

function firstPartyLogoutUrl(login: string, sid: string) {
  const url = new URL(login);
  url.searchParams.set('logout', 'tele');
  url.searchParams.set('logout_session', sid);
  return url.toString();
}

export async function endTeleRootSession(expectedId: string | undefined) {
  if (!config?.enabled || !expectedId) return 'ended';
  let root: SessionMetadata;
  try {
    root = await request<SessionMetadata>(`${config.root}/api/auth/session/`);
  } catch (error) {
    if (error instanceof TeleSessionError && error.status === 401) {
      return terminal(error, expectedId) ? 'ended' : 'first-party';
    }
    throw error;
  }
  if (root.session_id !== expectedId) return 'different-session';
  await request(`${config.root}/api/auth/session/logout/`, { session_id: root.session_id }, root.csrf_token);
  return 'ended';
}
