import { profileText, profileVersion } from './displayProfile';

// This database holds display data only. The session coordinator owns JWTs and logout.
export const PROFILE_DB = 'tele-display-profile-v1';
export const PROFILE_STORE = 'profile';
export const PROFILE_SIGNAL = 'tele-display-profile-changed';
const KEY = 'active';

export interface DisplayProfile {
  identity: string;
  version: string;
  name?: string;
  email?: string;
}

export interface ProfileDriver {
  transact<T>(change: (record: unknown, write: (next: DisplayProfile | null) => void) => T): Promise<T>;
}

export class CacheUnavailable extends Error {}
export class CacheTransactionError extends Error {}

/** The callback is synchronous. Success is reported only after the write commits. */
export class IndexedDbProfileDriver implements ProfileDriver {
  private readonly factory: IDBFactory | undefined;
  private readonly timeout: number;
  constructor(factory?: IDBFactory, timeout = 4000) {
    this.factory = factory;
    this.timeout = timeout;
  }
  async transact<T>(change: (record: unknown, write: (next: DisplayProfile | null) => void) => T): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      let finished = false;
      const timer = setTimeout(() => { finished = true; reject(new CacheUnavailable('indexeddb_timeout')); }, this.timeout);
      let open: IDBOpenDBRequest;
      try {
        const factory = this.factory ?? globalThis.indexedDB;
        if (!factory) {
          clearTimeout(timer);
          reject(new CacheUnavailable('indexeddb_unavailable'));
          return;
        }
        open = factory.open(PROFILE_DB, 1);
      }
      catch { clearTimeout(timer); reject(new CacheUnavailable('indexeddb_denied')); return; }
      const fail = () => { finished = true; clearTimeout(timer); reject(new CacheUnavailable('indexeddb_blocked')); };
      open.onblocked = fail;
      open.onerror = fail;
      open.onupgradeneeded = () => { open.result.createObjectStore(PROFILE_STORE); };
      open.onsuccess = () => { clearTimeout(timer); if (finished) open.result.close(); else resolve(open.result); };
    });
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      let result: T;
      let failure: unknown;
      const timer = setTimeout(() => { failure = new CacheTransactionError('transaction_timeout');
        try { tx?.abort(); } catch { /* The transaction already finished. */ } }, this.timeout);
      try {
        tx = db.transaction(PROFILE_STORE, 'readwrite');
        const store = tx.objectStore(PROFILE_STORE);
        const request = store.get(KEY);
        request.onsuccess = () => {
          try { result = change(request.result, next => { if (next) store.put(next, KEY); else store.delete(KEY); }); }
          catch (error) { failure = error; tx.abort(); }
        };
        tx.oncomplete = () => { clearTimeout(timer); db.close(); resolve(result); };
        tx.onabort = () => { clearTimeout(timer); db.close(); reject(failure ?? new CacheTransactionError('transaction_aborted')); };
        tx.onerror = () => { /* onabort owns the finite failure result. */ };
      } catch { clearTimeout(timer); db.close(); reject(new CacheTransactionError('transaction_failed')); }
    });
  }
}

function readProfile(value: unknown): DisplayProfile | null {
  if (!value || typeof value !== 'object') return null;
  const { identity, version, name, email } = value as DisplayProfile;
  if (typeof identity !== 'string' || !profileVersion(version)) return null;
  return { identity, version, name: profileText(name), email: profileText(email) };
}

export class DisplayProfileCache {
  private readonly driver: ProfileDriver;

  constructor(driver: ProfileDriver = new IndexedDbProfileDriver()) {
    this.driver = driver;
  }

  read(identity: string) {
    return this.driver.transact(value => {
      const stored = readProfile(value);
      return stored?.identity === identity ? stored : null;
    });
  }

  publish(profile: DisplayProfile, ownsSession: () => boolean) {
    return this.driver.transact((value, write) => {
      if (!ownsSession()) return { profile: null, changed: false };
      const stored = readProfile(value);
      if (stored && stored.version >= profile.version) {
        return { profile: stored.identity === profile.identity ? stored : null, changed: false };
      }
      const same = stored?.identity === profile.identity;
      const next = same ? { ...profile, name: profile.name ?? stored.name, email: profile.email ?? stored.email } : profile;
      write(next);
      return { profile: next, changed: !same || stored.name !== next.name || stored.email !== next.email };
    });
  }

  forget(identity: string) {
    return this.driver.transact((value, write) => {
      if (readProfile(value)?.identity === identity) write(null);
    });
  }
}
