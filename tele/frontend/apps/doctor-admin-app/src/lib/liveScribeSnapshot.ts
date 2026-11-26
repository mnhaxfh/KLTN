import type { LiveScribeField, LiveScribeResponse, LiveScribeSnapshot } from "@app/api-client";

export interface ScribeScope { identity: string; appointmentId: string; roomName: string }
export interface ScribeView {
  scope: ScribeScope;
  snapshot: LiveScribeSnapshot;
  highlights: Partial<Record<LiveScribeField, number>>;
  retryAt: number;
}
export function sameScribeScope(a: ScribeScope, b: ScribeScope): boolean {
  return a.identity === b.identity && a.appointmentId === b.appointmentId && a.roomName === b.roomName;
}

/** Compare full accepted snapshots, including versions skipped between polls. */
export function mergeScribeSnapshot(
  previous: ScribeView | undefined, response: LiveScribeResponse,
  requestScope: ScribeScope, activeScope: ScribeScope, now: number,
): ScribeView | undefined {
  if (!sameScribeScope(requestScope, activeScope)) return previous;
  const current = previous && sameScribeScope(previous.scope, activeScope) ? previous : undefined;
  if ("unchanged" in response) return current;
  if (response.room_name !== activeScope.roomName || response.appointment_id !== activeScope.appointmentId) return current;
  if (current && response.version < current.snapshot.version) return current;
  // Storage warnings may change at the same version. Do not restart highlights/countdowns.
  if (current && response.version === current.snapshot.version) {
    return { ...current, snapshot: { ...current.snapshot, storage_error: response.storage_error } };
  }
  const highlights = { ...current?.highlights };
  for (const field of Object.keys(response.draft) as LiveScribeField[]) {
    if (JSON.stringify(current?.snapshot.draft[field] ?? []) !== JSON.stringify(response.draft[field])) {
      highlights[field] = now + 2000;
    }
  }
  // The backend stores the published delay, not a continuously decreasing TTL.
  // Pending-input/lock versions in the same wait must not restart the countdown.
  const sameWait = current && response.status === current.snapshot.status
    && response.retry_after_sec === current.snapshot.retry_after_sec
    && response.consecutive_deferrals === current.snapshot.consecutive_deferrals
    && response.deferral_started_at === current.snapshot.deferral_started_at;
  return {
    scope: activeScope, snapshot: response, highlights,
    retryAt: response.retry_after_sec == null ? 0 : sameWait ? current.retryAt : now + response.retry_after_sec * 1000,
  };
}

export function highlightedScribeFields(view: ScribeView | undefined, now: number): LiveScribeField[] {
  return (Object.keys(view?.highlights ?? {}) as LiveScribeField[]).filter(field => view!.highlights[field]! > now);
}

/** An empty local edit is intentional too; polls must never overwrite it. */
export function scribeEditorText(snapshot: LiveScribeSnapshot, field: LiveScribeField, local?: string): string {
  return local ?? snapshot.draft[field].map(item => item.text).join("\n");
}

/** Do not silently overwrite a manual edit/unlock observed from another tab. */
export function scribeEditVersion(snapshot: LiveScribeSnapshot, field: LiveScribeField, base?: { version: number; revision: number }): number {
  return base && base.revision !== (snapshot.field_revisions[field] ?? 0) ? base.version : snapshot.version;
}
