import { useId, type ReactNode } from "react";
import { Badge, type BadgeVariant } from "./Badge";
import { Button } from "./Button";
import { Card } from "./Card";
import { ChevronDown, ChevronUp, History } from "./DentAiIcons";
import { SkeletonText } from "./Skeleton";

export interface TimelineItem {
  id: string;
  date: string;
  dateTime?: string;
  summary?: string;
  tags?: readonly { label: string; variant?: BadgeVariant; onClick?: () => void; ariaLabel?: string }[];
  content?: ReactNode;
}

export interface TimelineProps {
  items: readonly TimelineItem[];
  expandedId: string | null;
  onExpandedChange: (id: string | null) => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  disabled?: boolean;
  emptyState?: { title: string; description?: string };
}

/** Controlled presentation: the app owns selection, record data and all actions. */
export function Timeline({ items, expandedId, onExpandedChange, loading, error, onRetry,
  retryLabel = "Thử lại", disabled, emptyState = { title: "Chưa có hồ sơ", description: "Hồ sơ sẽ xuất hiện sau lần khám đầu tiên." } }: TimelineProps) {
  const id = useId();
  if (loading) return <div role="status" aria-label="Đang tải hồ sơ bệnh án" aria-busy="true" className="space-y-3">
    {[0, 1, 2].map(index => <Card key={index} className="space-y-3 border border-border p-3"><SkeletonText lines={index === 0 ? 4 : 2} /></Card>)}
  </div>;
  if (error) return <Card role="alert" className="space-y-2 border border-border p-3">
    <p className="text-sm text-danger">{error}</p>
    {onRetry && <Button type="button" variant="outline" onClick={onRetry} className="min-h-11 min-w-11 whitespace-normal">{retryLabel}</Button>}
  </Card>;
  if (!items.length) return <Card className="space-y-2 border border-border p-4" role="status">
    <History className="size-5 text-primary" aria-hidden="true" />
    <p className="text-sm font-semibold">{emptyState.title}</p>
    {emptyState.description && <p className="text-sm text-muted-foreground">{emptyState.description}</p>}
  </Card>;
  return <ol aria-label="Dòng thời gian hồ sơ bệnh án" className="min-w-0 space-y-3 border-l border-border pl-3">
    {items.map((item, index) => {
      const expanded = item.id === expandedId;
      const contentId = `${id}-${index}-content`;
      const triggerId = `${id}-${index}-trigger`;
      return <li key={item.id} className="relative min-w-0">
        <span className="absolute -left-4 top-4 size-2 rounded-full bg-primary" aria-hidden="true" />
        <Card className="min-w-0 overflow-hidden border border-border bg-card">
          <div className="flex min-w-0 items-center gap-2 px-3 py-1">
          <Button type="button" variant="ghost" id={triggerId} disabled={disabled} aria-expanded={expanded} aria-controls={contentId} data-timeline-record-id={item.id}
            onClick={() => onExpandedChange(expanded ? null : item.id)}
            className="h-auto min-h-11 min-w-0 flex-1 justify-start gap-2 whitespace-normal rounded-none p-0 text-left">
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <time dateTime={item.dateTime} className="shrink-0 text-xs font-semibold">{item.date}</time>
              {item.summary && <><span aria-hidden="true" className="text-muted-foreground">·</span><span className="min-w-0 flex-1 truncate text-xs font-normal text-muted-foreground" title={item.summary}>{item.summary}</span></>}
            </span>
            {expanded ? <ChevronUp className="size-4 shrink-0" aria-hidden="true" /> : <ChevronDown className="size-4 shrink-0" aria-hidden="true" />}
          </Button>
          {item.tags?.map(tag => tag.onClick ? <Button key={tag.label} type="button" variant="outline" disabled={disabled} onClick={tag.onClick} aria-label={tag.ariaLabel ?? tag.label}
            className="h-auto min-h-11 min-w-11 shrink-0 rounded-full px-2 text-xs font-normal">{tag.label}</Button>
            : <Badge key={tag.label} variant={tag.variant ?? "muted"} className="shrink-0 text-xs">{tag.label}</Badge>)}
          </div>
          <div id={contentId} role="region" aria-labelledby={triggerId} hidden={!expanded || !item.content}
            className="min-w-0 space-y-3 border-t border-border p-3 text-sm [&_button]:min-h-11 [&_a]:min-h-11 [overflow-wrap:anywhere]">
            {item.content}
          </div>
        </Card>
      </li>;
    })}
  </ol>;
}
