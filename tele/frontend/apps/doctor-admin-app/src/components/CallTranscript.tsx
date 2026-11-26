import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Captions, ChevronDown, ChevronUp, Message, SkeletonText } from "@app/ui";
import type { TranscriptSegmentOut, TranscriptGapOut } from "@app/api-client";
import TranscriptGapNotice from "./TranscriptGapNotice";
import { formatTranscriptTime, UNKNOWN_TRANSCRIPT_TIME } from "../lib/transcriptTime";

export interface CallTranscriptProps {
  segments: readonly TranscriptSegmentOut[];
  gaps?: readonly TranscriptGapOut[];
  active: boolean;
  visible: boolean;
  loading?: boolean;
  error?: boolean;
  onRetry: () => void;
}

export default function CallTranscript({ segments, gaps = [], active, visible, loading, error, onRetry }: CallTranscriptProps) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [unread, setUnread] = useState(0);
  const previousIds = useRef(new Set(segments.map(segment => segment.id)));
  const atBottom = useRef(true);
  const scroll = useRef<HTMLDivElement>(null);
  const timestamps = segments.map(segment => formatTranscriptTime(segment.start_ts));

  useLayoutEffect(() => {
    const added = segments.filter(segment => !previousIds.current.has(segment.id)).length;
    previousIds.current = new Set(segments.map(segment => segment.id));
    if (added && !atBottom.current) setUnread(count => count + added);
    if (expanded && visible && atBottom.current && scroll.current) {
      scroll.current.scrollTop = scroll.current.scrollHeight;
      setUnread(0);
    }
  }, [segments, expanded, visible]);

  function goToBottom() {
    setExpanded(true);
    atBottom.current = true;
    setUnread(0);
    requestAnimationFrame(() => { if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight; });
  }

  return <section className="min-w-0 overflow-hidden rounded-[var(--radius)] border border-border bg-card [&_button]:min-h-11 [&_button]:whitespace-normal" aria-label="Transcript cuộc gọi">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3">
      <Button type="button" variant="ghost" onClick={() => setExpanded(value => !value)}
        aria-expanded={expanded} aria-controls={`${id}-body`} className="h-auto min-w-0 gap-2 px-0 text-sm">
        <Captions className="size-4 shrink-0 text-primary" aria-hidden="true" />Ghi chép cuộc gọi ({segments.length})
        {expanded ? <ChevronUp className="size-4 shrink-0" aria-hidden="true" /> : <ChevronDown className="size-4 shrink-0" aria-hidden="true" />}
      </Button>
      {unread > 0 && <Button type="button" variant="soft" size="sm" onClick={goToBottom} className="h-auto gap-1 px-2 text-xs">
        <ChevronDown className="size-4" aria-hidden="true" />Xuống cuối ({unread})
      </Button>}
    </div>
    {loading && segments.length === 0 && <div role="status" aria-label="Đang tải transcript" className="p-3"><SkeletonText lines={1} /></div>}
    {error && <div className="space-y-2 p-3"><Message severity="error" text="Không tải được transcript hoặc chưa xác minh được khoảng gián đoạn." /><Button type="button" variant="outline" onClick={onRetry}>Thử lại transcript</Button></div>}
    <TranscriptGapNotice gaps={gaps} />
    <div id={`${id}-body`} hidden={!expanded}>
      <div ref={scroll} className="max-h-80 min-h-0 space-y-2 overflow-y-auto overscroll-contain p-3" role="region" aria-label="Nội dung transcript" tabIndex={0}
        onScroll={event => {
          const element = event.currentTarget;
          if (!element.clientHeight) return;
          atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight <= 32;
          if (atBottom.current) setUnread(0);
        }}>
        {!loading && !error && segments.length === 0 && <p className="text-sm text-muted-foreground">{active ? "Đang chờ giọng nói…" : "Tham gia cuộc gọi để xem transcript."}</p>}
        {!error && segments.map((segment, index) => {
          const timestamp = timestamps[index];
          const showDate = timestamp && (index === 0 || timestamps[index - 1]?.dayKey !== timestamp.dayKey);
          return <div key={segment.id}>
            {showDate && <p className="mb-2 text-xs text-muted-foreground">Ngày {timestamp.date} · giờ Việt Nam</p>}
            <div className={`rounded-[var(--radius)] border p-3 ${segment.speaker === "doctor" ? "border-primary/20 bg-primary-soft/50" : "border-border bg-muted/30"}`}>
              <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
                {segment.speaker === "doctor" ? "Bác sĩ" : "Bệnh nhân"}
                {timestamp ? <time className="font-mono font-normal" dateTime={timestamp.iso} title={`${timestamp.full} (giờ Việt Nam)`}>{timestamp.time}</time>
                  : <span className="font-mono font-normal">{UNKNOWN_TRANSCRIPT_TIME}</span>}
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-5">{segment.text}</p>
            </div>
          </div>;
        })}
      </div>
    </div>
  </section>;
}
