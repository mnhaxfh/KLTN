export interface ConclusionDraft { text: string; timestamp: number; cleared?: true; autoFilled?: true }
export const CONCLUSION_DRAFT_TTL = 24 * 60 * 60 * 1000;

export function conclusionDraftKey(userId: string, appointmentId: string) {
  return `${userId}:${appointmentId}`;
}

export function getConclusionDraftStorage(): Storage | undefined {
  try { return window.localStorage; } catch { return undefined; }
}

function parseDraft(raw: string | null): ConclusionDraft | null {
  try {
    const data: unknown = JSON.parse(raw ?? "null");
    if (!data || typeof data !== "object") return null;
    const draft = data as ConclusionDraft;
    if (typeof draft.text !== "string" || !Number.isFinite(draft.timestamp) || draft.timestamp <= 0) return null;
    if (Object.keys(data).some(key => !["text", "timestamp", "cleared", "autoFilled"].includes(key))) return null;
    if ("autoFilled" in draft && draft.autoFilled !== true) return null;
    return (draft.text.trim() ? !("cleared" in draft) : draft.cleared === true) ? draft : null;
  } catch { return null; }
}

export function removeConclusionDraft(storage: Storage | undefined, key: string): boolean {
  try { if (!storage) return false; storage.removeItem(key); return true; } catch { return false; }
}

export function readConclusionDraft(storage: Storage | undefined, key: string, now = Date.now()): ConclusionDraft | null {
  try {
    const draft = parseDraft(storage?.getItem(key) ?? null);
    if (!draft || now - draft.timestamp >= CONCLUSION_DRAFT_TTL || draft.timestamp > now) {
      removeConclusionDraft(storage, key);
      return null;
    }
    return draft;
  } catch { return null; }
}

export function writeConclusionDraft(storage: Storage | undefined, key: string, text: string, now = Date.now(),
  { keepCleared = false, autoFilled = false }: { keepCleared?: boolean; autoFilled?: boolean } = {}): boolean {
  const cleared = !text.trim();
  if (cleared && !keepCleared) return removeConclusionDraft(storage, key);
  try {
    if (!storage) return false;
    const draft: ConclusionDraft = cleared ? { text, timestamp: now, cleared: true } : { text, timestamp: now };
    if (autoFilled) draft.autoFilled = true;
    storage.setItem(key, JSON.stringify(draft));
    return true;
  } catch { return false; }
}

/** Remove the current doctor's drafts without touching other local data. */
export function clearUserConclusionDrafts(storage: Storage | undefined, userId: string | undefined) {
  if (!storage || !userId) return;
  try {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) if (key?.startsWith(`${userId}:`) && /^[^:]+:[^:]+$/.test(key)) removeConclusionDraft(storage, key);
  } catch { /* Storage can be unavailable on a shared/private device. */ }
}

export function expireConclusionDrafts(storage: Storage | undefined, now = Date.now()) {
  if (!storage) return;
  try {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
      if (!key || !/^[^:]+:[^:]+$/.test(key)) continue;
      const draft = parseDraft(storage.getItem(key));
      if (draft && (now - draft.timestamp >= CONCLUSION_DRAFT_TTL || draft.timestamp > now)) removeConclusionDraft(storage, key);
    }
  } catch { /* Expiry is checked again on every read. */ }
}
