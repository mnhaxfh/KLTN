import { useEffect, useRef, useState } from "react";
import { AiInsightCard, Button, Textarea, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@app/ui";
import type { LiveScribeField, LiveScribeSnapshot } from "@app/api-client";
import type { LiveScribeController } from "../hooks/useLiveScribe";
import { liveScribeFieldText, SCRIBE_LABELS } from "../lib/liveScribeInsertion";
import { highlightedScribeFields, scribeEditorText, scribeEditVersion } from "../lib/liveScribeSnapshot";
import { diffScribeLines, presentScribeGroups } from "../lib/liveScribeLineDiff";

function statusText(snapshot: LiveScribeSnapshot) {
  if (snapshot.final) return "Đã chốt bản nháp";
  return {
    listening: "Đang lắng nghe", thinking: "Đang soạn bản nháp",
    waiting_quota: "Đang chờ lượt AI", waiting_provider: "Đang chờ dịch vụ AI",
    error: "Không cập nhật được bản nháp; nội dung gần nhất được giữ lại",
  }[snapshot.status];
}

function ScribeFieldEditor({ field, snapshot, controller, onClose }: {
  field: LiveScribeField; snapshot: LiveScribeSnapshot; controller: LiveScribeController; onClose: () => void;
}) {
  const text = liveScribeFieldText(snapshot.draft, field);
  const [local, setLocal] = useState<string>(text);
  const [editBase, setEditBase] = useState<{ version: number; revision: number } | undefined>(() => ({
    version: snapshot.version, revision: snapshot.field_revisions[field] ?? 0,
  }));
  return <Dialog open onOpenChange={open => { if (!open && !controller.isPatching) onClose(); }}>
    <DialogContent dismissableMask={!controller.isPatching} closeOnEscape={!controller.isPatching} className="[&_button]:min-h-11">
      <DialogHeader><DialogTitle>{"Sửa " + SCRIBE_LABELS[field]}</DialogTitle>
        <DialogDescription>Lưu bản nháp sẽ khóa mục này, kể cả khi để trống.</DialogDescription></DialogHeader>
      <Textarea autoFocus rows={4} maxLength={24000} value={scribeEditorText(snapshot, field, local)}
        onChange={event => setLocal(event.target.value)} aria-label={"Sửa " + SCRIBE_LABELS[field]}
        className="text-base" disabled={controller.isPatching}
        onKeyDown={event => { if (event.key === "Escape" && !controller.isPatching) { event.preventDefault(); onClose(); } }} />
      {controller.actionError && <p role="alert" className="mt-2 text-sm text-danger">{controller.actionError}</p>}
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={controller.isPatching} onClick={onClose}>Hủy</Button>
        <Button type="button" disabled={controller.isPatching} loading={controller.isPatching} onClick={async () => {
          if (await controller.apply({ operation: "edit", field, value: local ?? text }, scribeEditVersion(snapshot, field, editBase))) onClose();
          else setEditBase(undefined);
        }}>Lưu bản nháp</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

interface LineMarks {
  lines: Record<string, number>;
  fields: Partial<Record<LiveScribeField, number>>;
  announcement?: { key: string; text: string };
}

const overviewFields: readonly LiveScribeField[] = ["chan_doan_so_bo", "huong_dieu_tri", "trieu_chung", "tien_su", "kham_lam_sang", "ket_luan"];
const overview = overviewFields.map(key => ({ key, label: key === "ket_luan" ? "Kết luận (gợi ý)" : SCRIBE_LABELS[key] }));

export default function LiveScribeDraft({ controller, onInsertAll, insertionDisabled, hideInsertAll }: {
  controller: LiveScribeController;
  onInsertAll: () => void;
  insertionDisabled: boolean;
  hideInsertAll: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  const [editingField, setEditingField] = useState<LiveScribeField | null>(null);
  const [marks, setMarks] = useState<LineMarks>({ lines: {}, fields: {} });
  const previous = useRef<LiveScribeSnapshot | undefined>(undefined);
  const snapshot = controller.view?.snapshot;
  const groups = snapshot ? presentScribeGroups(snapshot.draft) : [];
  const groupHighlights = highlightedScribeFields(controller.view, now);
  const waitSeconds = Math.max(0, Math.ceil(((controller.view?.retryAt ?? 0) - now) / 1000));
  const resumeSeconds = Math.max(0, Math.ceil((controller.resumeRetryAt - now) / 1000));
  const timed = Boolean(groupHighlights.length || Object.values(marks.lines).some(until => until > now) || waitSeconds || resumeSeconds);
  useEffect(() => {
    if (!timed) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [timed]);
  useEffect(() => { setNow(Date.now()); }, [controller.view, controller.resumeRetryAt]);
  useEffect(() => {
    if (!snapshot) return;
    const before = previous.current;
    if (before && snapshot.appointment_id === before.appointment_id && snapshot.room_name === before.room_name && snapshot.version <= before.version) return;
    const sameScope = before?.appointment_id === snapshot.appointment_id && before.room_name === snapshot.room_name;
    const diff = diffScribeLines(sameScope ? before?.draft : undefined, snapshot.draft);
    previous.current = snapshot;
    const time = Date.now();
    const validKeys = new Set(presentScribeGroups(snapshot.draft).flatMap(group => group.lines.map(line => line.key)));
    setMarks(old => {
      const lines = Object.fromEntries(Object.entries(sameScope ? old.lines : {}).filter(([key, until]) => until > time && validKeys.has(key)));
      const fields = Object.fromEntries(Object.entries(sameScope ? old.fields : {}).filter(([, until]) => until > time)) as LineMarks["fields"];
      for (const key of diff.highlightedLineKeys) lines[key] = time + 2000;
      for (const field of diff.fallbackFields) fields[field] = controller.view?.highlights[field] ?? time + 2000;
      return { lines, fields, announcement: diff.announcement ? { key: String(snapshot.version), text: diff.announcement } : sameScope ? old.announcement : undefined };
    });
  }, [snapshot, controller.view?.highlights]);

  function closeEditor() {
    const field = editingField;
    setEditingField(null);
    requestAnimationFrame(() => {
      const trigger = document.querySelector<HTMLElement>('button[data-ai-group-actions="' + field + '"]');
      (trigger ?? document.querySelector<HTMLElement>('[aria-label="AI hỗ trợ tư vấn online"]'))?.focus();
    });
  }

  if (!controller.enabled) return null;
  const messages = [controller.finalizeError, editingField ? null : controller.actionError].filter((message): message is string => !!message);
  let label = snapshot ? statusText(snapshot) : controller.isLoading ? "Đang tải bản nháp…" : "Chưa tham gia cuộc gọi";
  if (controller.isFinalizing && !snapshot?.final) label = "Đang chốt bản nháp…";
  if (!snapshot?.final && waitSeconds > 0) label += " · chờ " + waitSeconds + " giây";
  if (snapshot && snapshot.pending_count > 0) label += " · " + snapshot.pending_count + " đoạn chờ xử lý";
  const error = controller.loadError || (snapshot?.storage_error ? "Lỗi lưu trữ: bản nháp CHƯA được xác nhận đã lưu." : null);
  return <>
    <AiInsightCard
      overview={snapshot ? overview : undefined}
      groups={groups.map(group => ({ ...group, locked: snapshot?.locked_fields.includes(group.key),
        highlighted: (marks.fields[group.key] ?? 0) > now && groupHighlights.includes(group.key) }))}
      status={{
        label, loading: controller.isLoading, listening: controller.active && snapshot?.status === "listening" && !snapshot.final,
        error, messages,
        canRetry: controller.canRetry && Boolean(controller.loadError || snapshot?.status === "error" || snapshot?.storage_error),
        resume: snapshot?.deferral_limit_reached ? {
          label: resumeSeconds > 0 ? "Thử lại sau " + resumeSeconds + " giây" : "Thử lại",
          hint: "Đã đạt giới hạn chờ AI. " + (snapshot.can_resume ? "Có thể yêu cầu tiếp tục." : "Chưa thể yêu cầu tiếp tục."),
          disabled: !snapshot.can_resume || controller.isPatching || resumeSeconds > 0,
        } : undefined,
      }}
      highlightedLineKeys={Object.keys(marks.lines).filter(key => marks.lines[key]! > now)}
      announcement={marks.announcement} insertionDisabled={insertionDisabled} actionsDisabled={controller.isPatching}
      lockedEmptyGroups={snapshot?.locked_fields.filter(field => !groups.some(group => group.key === field)).map(field => ({ key: field, label: SCRIBE_LABELS[field] }))}
      onInsertAll={hideInsertAll ? undefined : onInsertAll}
      onEdit={field => setEditingField(field as LiveScribeField)}
      onToggleLock={field => {
        if (snapshot?.locked_fields.includes(field as LiveScribeField)) void controller.apply({ operation: "unlock", field: field as LiveScribeField });
        else setEditingField(field as LiveScribeField); // Existing edit/save operation is the API's locking mechanism.
      }}
      onRetry={controller.retry} onResume={() => void controller.apply({ operation: "resume" })}
    />
    {editingField && snapshot && <ScribeFieldEditor key={editingField} field={editingField} snapshot={snapshot} controller={controller} onClose={closeEditor} />}
  </>;
}
