import type { LiveScribeClinicalDraft, LiveScribeField, LiveScribeItem } from "@app/api-client";
import { SCRIBE_LABELS } from "./liveScribeInsertion.ts";

const FIELD_ORDER: readonly LiveScribeField[] = ["trieu_chung", "tien_su", "kham_lam_sang", "chan_doan_so_bo", "huong_dieu_tri", "ket_luan"];
export interface ScribePresentedLine { key: string; text: string; origin: LiveScribeItem["origin"]; item: LiveScribeItem }
export interface ScribePresentedGroup { key: LiveScribeField; label: string; lines: ScribePresentedLine[] }

export function normalizeScribeLine(text: string): string {
  return text.normalize("NFC").trim().replace(/\s+/gu, " ");
}

/** Content + occurrence keys are view identities, never invented server item IDs. */
export function presentScribeGroups(draft: LiveScribeClinicalDraft): ScribePresentedGroup[] {
  return FIELD_ORDER.flatMap(field => {
    const occurrences = new Map<string, number>();
    const lines = draft[field].flatMap(item => {
      const normalized = normalizeScribeLine(item.text);
      if (!normalized) return [];
      const occurrence = occurrences.get(normalized) ?? 0;
      occurrences.set(normalized, occurrence + 1);
      return [{ key: JSON.stringify([field, normalized, occurrence]), text: item.text.trim(), origin: item.origin, item }];
    });
    return lines.length ? [{ key: field, label: field === "ket_luan" ? "Kết luận (gợi ý)" : SCRIBE_LABELS[field], lines }] : [];
  });
}

export interface ScribeLineDiff { newLineKeys: string[]; highlightedLineKeys: string[]; fallbackFields: LiveScribeField[]; announcement: string }

/** Highlight changed visible lines; removals retain a field marker without announcing an edit as a new fact. */
export function diffScribeLines(previous: LiveScribeClinicalDraft | undefined, current: LiveScribeClinicalDraft): ScribeLineDiff {
  const result: ScribeLineDiff = { newLineKeys: [], highlightedLineKeys: [], fallbackFields: [], announcement: "" };
  if (!previous) return result; // A first loaded snapshot may be an existing server draft.
  const before = new Map(presentScribeGroups(previous).map(group => [group.key, group]));
  const after = new Map(presentScribeGroups(current).map(group => [group.key, group]));
  const labels: string[] = [];
  for (const field of FIELD_ORDER) {
    const oldLines = before.get(field)?.lines ?? [];
    const newLines = after.get(field)?.lines ?? [];
    const oldByKey = new Map(oldLines.map(line => [line.key, line]));
    const newKeys = new Set(newLines.map(line => line.key));
    const removed = oldLines.some(line => !newKeys.has(line.key));
    const editedOrigin = newLines.some(line => oldByKey.has(line.key) && oldByKey.get(line.key)!.origin !== line.origin);
    result.highlightedLineKeys.push(...newLines.filter(line => !oldByKey.has(line.key) || oldByKey.get(line.key)!.origin !== line.origin).map(line => line.key));
    if (removed || editedOrigin) {
      // Mixed replacement/addition is ambiguous too: avoid announcing an edit as a new fact.
      result.fallbackFields.push(field);
      continue;
    }
    const added = newLines.filter(line => !oldByKey.has(line.key));
    if (added.length) {
      result.newLineKeys.push(...added.map(line => line.key));
      labels.push(SCRIBE_LABELS[field]);
    }
  }
  if (result.newLineKeys.length) result.announcement = `AI thêm ${result.newLineKeys.length} dòng: ${labels.join(", ")}`;
  return result;
}
