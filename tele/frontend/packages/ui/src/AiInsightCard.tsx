import { useId, useRef, useState } from "react";
import { Menu } from "primereact/menu";
import { AudioLines, LockKeyhole, MoreHorizontal, Sparkles } from "./DentAiIcons";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Card } from "./Card";
import { SkeletonText } from "./Skeleton";

export interface AiInsightLine { key: string; text: string; origin: "ai" | "doctor_edit" }
export interface AiInsightGroup { key: string; label: string; lines: readonly AiInsightLine[]; locked?: boolean; highlighted?: boolean }
export interface AiInsightStatus {
  label: string;
  loading?: boolean;
  listening?: boolean;
  error?: string | null;
  canRetry?: boolean;
  messages?: readonly string[];
  resume?: { label: string; hint: string; disabled: boolean };
}
export interface AiInsightCardProps {
  groups: readonly AiInsightGroup[];
  overview?: readonly Pick<AiInsightGroup, "key" | "label">[];
  status: AiInsightStatus;
  highlightedLineKeys?: readonly string[];
  announcement?: { key: string; text: string };
  onInsertLine?: (groupKey: string, lineKey: string) => void;
  onInsertAll?: () => void;
  onEdit?: (groupKey: string) => void;
  onToggleLock?: (groupKey: string) => void;
  onRetry?: () => void;
  onResume?: () => void;
  insertionDisabled?: boolean;
  actionsDisabled?: boolean;
  insertAllDisabled?: boolean;
  suggestedQuestions?: readonly string[];
  lockedEmptyGroups?: readonly { key: string; label: string }[];
}

function EmptyLocksMenu({ groups, disabled, onUnlock }: { groups: readonly { key: string; label: string }[]; disabled?: boolean; onUnlock?: (key: string) => void }) {
  const menu = useRef<Menu>(null);
  const id = useId();
  return <>
    <Button type="button" variant="ghost" size="sm" disabled={disabled} aria-label="Mục trống đã khóa" aria-haspopup="menu" aria-controls={id}
      onClick={event => menu.current?.toggle(event)} className="h-auto shrink-0 gap-1 px-2 text-xs">
      <LockKeyhole className="size-4" aria-hidden="true" />{groups.length}
    </Button>
    <Menu ref={menu} popup id={id} className="[&_.p-menuitem-link]:min-h-11" model={groups.map(group => ({ label: "Mở khóa " + group.label, disabled, command: () => onUnlock?.(group.key) }))} />
  </>;
}

function GroupMenu({ group, disabled, onEdit, onToggleLock }: {
  group: AiInsightGroup; disabled?: boolean; onEdit?: (key: string) => void; onToggleLock?: (key: string) => void;
}) {
  const menu = useRef<Menu>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  return <>
    <Button type="button" variant="ghost" size="icon" disabled={disabled} aria-label={`Thao tác ${group.label}`}
      aria-haspopup="menu" aria-expanded={open} aria-controls={id} data-ai-group-actions={group.key}
      onClick={event => menu.current?.toggle(event)} className="shrink-0 text-muted-foreground">
      <MoreHorizontal className="size-4" aria-hidden="true" />
    </Button>
    <Menu ref={menu} popup id={id} onShow={() => setOpen(true)} onHide={() => setOpen(false)}
      className="[&_.p-menuitem-link]:min-h-11" model={[
        { label: "Sửa", disabled, command: () => onEdit?.(group.key) },
        { label: group.locked ? "Mở khóa" : "Khóa", disabled, command: () => onToggleLock?.(group.key) },
      ]} />
  </>;
}

/** Presentation only. Every mutation and insertion is an explicit caller callback. */
export function AiInsightCard({ groups, status, highlightedLineKeys = [], announcement, onInsertLine, onInsertAll,
  onEdit, onToggleLock, onRetry, onResume, insertionDisabled, actionsDisabled, insertAllDisabled, suggestedQuestions = [], lockedEmptyGroups = [], overview }: AiInsightCardProps) {
  const id = useId();
  const [questionsExpanded, setQuestionsExpanded] = useState(false);
  const nonempty = groups.map(group => ({ ...group, lines: group.lines.filter(line => line.text.trim()) })).filter(group => group.lines.length);
  const visibleGroups = overview?.map(group => nonempty.find(item => item.key === group.key)
    ?? { ...group, lines: [], locked: lockedEmptyGroups.some(item => item.key === group.key), highlighted: false }) ?? nonempty;
  const questions = suggestedQuestions.filter(question => question.trim());
  const highlights = new Set(highlightedLineKeys);
  const hasData = nonempty.length > 0;
  const statusLabel = !hasData && status.listening ? status.label.replace(/^Đang lắng nghe/u, "AI đang lắng nghe…") : status.label;
  return <Card data-ai-insight-card className="min-w-0 border border-border bg-card p-3 text-foreground [&_button]:min-h-11 [&_button]:min-w-11 [&_button]:whitespace-normal">
    <div data-ai-line-announcer className="sr-only" aria-live="polite" aria-atomic="true"><span key={announcement?.key}>{announcement?.text}</span></div>
    {(hasData || overview) && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-title`} className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-primary" aria-hidden="true" />AI tóm tắt
          {hasData && <span className="text-xs font-normal text-muted-foreground">{nonempty.reduce((count, group) => count + group.lines.length, 0)} dòng</span>}
        </h3>
        {hasData && (!overview || onInsertAll) && <Button type="button" variant="ghost" size="sm" onClick={onInsertAll}
          disabled={insertionDisabled || insertAllDisabled || !onInsertAll} className="h-auto px-2 text-xs text-primary">Dùng toàn bộ gợi ý</Button>}
      </div>
      {hasData && <p className="text-xs text-muted-foreground">Bản nháp AI — bác sĩ kiểm tra trước khi lưu</p>}
    </>}
    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground" aria-label="Trạng thái trợ lý AI">
      <AudioLines className={`size-4 shrink-0 text-primary ${status.listening ? "call-ai-waveform" : ""}`} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate" title={statusLabel}>{statusLabel}</span>
      {!overview && lockedEmptyGroups.length > 0 && <EmptyLocksMenu groups={lockedEmptyGroups} disabled={actionsDisabled} onUnlock={onToggleLock} />}
      {status.canRetry && <Button type="button" variant="ghost" size="sm" onClick={onRetry} aria-label="Tải lại bản nháp" className="h-auto shrink-0 px-2 text-xs">Thử lại</Button>}
    </div>
    {status.loading && !hasData && <div role="status" aria-label="Đang tải bản nháp AI" aria-busy="true" className="py-2"><SkeletonText lines={2} /></div>}
    {status.error && <p role="alert" className="py-2 text-xs text-danger">{status.error}</p>}
    {status.messages?.map((message, index) => <p key={index} role="alert" className="py-1 text-xs text-muted-foreground">{message}</p>)}
    {status.resume && <div className="flex flex-wrap items-center gap-2 py-2 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1">{status.resume.hint}</span>
      <Button type="button" variant="outline" size="sm" onClick={onResume} disabled={status.resume.disabled}>{status.resume.label}</Button>
    </div>}
    {visibleGroups.length > 0 && <div aria-labelledby={`${id}-title`}
      className={overview ? "mt-2 grid grid-cols-2 gap-2" : undefined}>
      {visibleGroups.map(group => <section key={group.key} aria-label={group.label} data-ai-group={group.key}
        className={`min-w-0 py-1 motion-safe:transition-colors motion-reduce:transition-none ${overview ? "rounded-[var(--radius)] border px-2" : "border-t"} ${group.highlighted && !group.lines.some(line => highlights.has(line.key)) ? "border-primary" : "border-border"}`}>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h4 className={`flex min-w-0 flex-wrap items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground ${overview ? "py-2" : ""}`}>
            {group.locked && <LockKeyhole className="size-4 shrink-0" aria-label="Đã khóa" />}{group.label}
          </h4>
          {(group.lines.length > 0 || group.locked) &&
            <GroupMenu group={group} disabled={actionsDisabled} onEdit={onEdit} onToggleLock={onToggleLock} />}
        </div>
        {group.lines.length === 0 ? <p className="px-1 pb-2 text-sm text-muted-foreground">Chưa có gợi ý</p> : <ul className={onInsertLine ? "space-y-1" : "space-y-0.5"}>
          {group.lines.map(line => <li key={line.key} data-insight-line-key={line.key}
            className={`min-w-0 rounded-[var(--radius)] px-1 motion-safe:transition-colors motion-reduce:transition-none ${onInsertLine ? "flex items-start gap-2" : ""} ${highlights.has(line.key) ? "bg-primary-soft" : ""}`}>
            <div className={`min-w-0 flex-1 text-sm leading-5 ${onInsertLine ? "py-2" : "py-0.5"}`}>
              <span className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{line.text}</span>
              {line.origin === "doctor_edit" && <Badge variant="muted" className="ml-2 text-xs">Bác sĩ sửa</Badge>}
            </div>
            {onInsertLine && <Button type="button" variant="ghost" size="sm" disabled={insertionDisabled} onClick={() => onInsertLine(group.key, line.key)}
              aria-label={`Chèn ${group.label}: ${line.text}`}
              className="h-auto min-h-11 min-w-11 shrink-0 px-2 text-xs text-primary">Chèn</Button>}
          </li>)}
        </ul>}
      </section>)}
    </div>}
    {questions.length > 0 && <div className="space-y-2 border-t border-border pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-medium text-muted-foreground">Câu hỏi gợi ý</h4>
        {questions.length > 3 && <Button type="button" variant="ghost" size="sm" aria-expanded={questionsExpanded} aria-controls={`${id}-questions`}
          onClick={() => setQuestionsExpanded(value => !value)} className="h-auto px-2 text-xs">{questionsExpanded ? "Thu gọn câu hỏi" : `Xem thêm ${questions.length - 3} câu hỏi`}</Button>}
      </div>
      <ul id={`${id}-questions`} className="flex flex-wrap gap-2">
        {(questionsExpanded ? questions : questions.slice(0, 3)).map((question, index) => <li key={index} className="max-w-full rounded-full border border-border bg-muted/30 px-3 py-2 text-xs [overflow-wrap:anywhere]">{question}</li>)}
      </ul>
    </div>}
  </Card>;
}
