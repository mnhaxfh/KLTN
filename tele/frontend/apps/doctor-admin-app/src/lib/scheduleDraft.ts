import type {
  DoctorSummary,
  DaysByDoctor,
  CsvMatchedRow,
} from "./scheduleCsv.ts";
import { applyCsvToSchedule } from "./scheduleCsv.ts";

type Entry = { doctor: DoctorSummary; baseline: number[]; pending: number[] };
export type ScheduleDraft = {
  scope: string;
  entries: Record<string, Entry>;
  detached: Record<string, Entry>;
};
export type ScheduleSaveResult = {
  added: number[];
  removed: number[];
  failed: { day: number; reason: string }[];
};
type Action =
  | {
      type: "reconcile";
      scope: string;
      doctors: DoctorSummary[];
      loaded: DaysByDoctor;
    }
  | { type: "edit"; scope: string; id: string; day: number; assign: boolean }
  | {
      type: "saved";
      scope: string;
      results: { doctorId: string; result?: ScheduleSaveResult }[];
    }
  | {
      type: "csv";
      scope: string;
      matched: CsvMatchedRow[];
      mode: "merge" | "overwrite";
    }
  | { type: "discard"; scope: string; id: string };

const sorted = (days: number[]) => [...new Set(days)].sort((a, b) => a - b);
export const sameDays = (a: number[], b: number[]) =>
  sorted(a).join(",") === sorted(b).join(",");
export const emptyScheduleDraft = (scope: string): ScheduleDraft => ({
  scope,
  entries: {},
  detached: {},
});

export function scheduleDraftReducer(
  state: ScheduleDraft,
  action: Action,
): ScheduleDraft {
  if (action.type !== "reconcile" && action.scope !== state.scope) return state;
  let next: ScheduleDraft;
  if (action.type === "reconcile") {
    const current =
      action.scope === state.scope ? state : emptyScheduleDraft(action.scope);
    const ids = new Set(action.doctors.map((doctor) => doctor.doctor_id));
    const detached = { ...current.detached };
    for (const [id, entry] of Object.entries(current.entries)) {
      if (!ids.has(id) && !sameDays(entry.pending, entry.baseline))
        detached[id] = entry;
    }
    const entries: ScheduleDraft["entries"] = {};
    for (const doctor of action.doctors) {
      const id = doctor.doctor_id;
      const previous = current.entries[id];
      const remote = action.loaded[id];
      if (remote === undefined) {
        if (previous) entries[id] = { ...previous, doctor };
        continue;
      }
      // Giữ đúng các thao tác chưa lưu, đồng thời nhận ngày mới từ server.
      const added =
        previous?.pending.filter((day) => !previous.baseline.includes(day)) ??
        [];
      const removed =
        previous?.baseline.filter((day) => !previous.pending.includes(day)) ??
        [];
      entries[id] = {
        doctor,
        baseline: sorted(remote),
        pending: sorted([
          ...remote.filter((day) => !removed.includes(day)),
          ...added,
        ]),
      };
    }
    next = { scope: action.scope, entries, detached };
  } else if (action.type === "discard") {
    const detached = { ...state.detached };
    delete detached[action.id];
    next = { ...state, detached };
  } else {
    const entries = { ...state.entries };
    const detached = { ...state.detached };
    if (action.type === "edit") {
      const entry = entries[action.id];
      if (!entry) return state;
      entries[action.id] = {
        ...entry,
        pending: action.assign
          ? sorted([...entry.pending, action.day])
          : entry.pending.filter((day) => day !== action.day),
      };
    } else if (action.type === "saved") {
      for (const { doctorId, result } of action.results) {
        const entry = entries[doctorId] ?? detached[doctorId];
        if (!entry || !result) continue;
        const updated = {
          ...entry,
          baseline: sorted([
            ...entry.baseline.filter((day) => !result.removed.includes(day)),
            ...result.added,
          ]),
        };
        if (entries[doctorId]) entries[doctorId] = updated;
        else if (sameDays(updated.baseline, updated.pending))
          delete detached[doctorId];
        else detached[doctorId] = updated;
      }
    } else {
      const pending = Object.fromEntries(
        Object.entries(entries).map(([id, entry]) => [id, entry.pending]),
      );
      const applied = applyCsvToSchedule(
        pending,
        action.mode,
        action.matched.filter((row) => entries[row.doctorId]),
      );
      for (const [id, entry] of Object.entries(entries))
        entries[id] = { ...entry, pending: applied[id] };
    }
    next = { ...state, entries, detached };
  }
  return JSON.stringify(next) === JSON.stringify(state) ? state : next;
}

export function partitionScheduleCsv(
  matched: CsvMatchedRow[],
  eligible: DoctorSummary[],
  ready: Set<string>,
) {
  const ids = new Set(eligible.map((doctor) => doctor.doctor_id));
  return {
    matched: matched.filter(
      (row) => ids.has(row.doctorId) && ready.has(row.doctorId),
    ),
    blocked: matched.filter(
      (row) => !ids.has(row.doctorId) || !ready.has(row.doctorId),
    ),
  };
}
