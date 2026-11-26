// apps/doctor-admin-app/src/components/appointments/TranscriptDrawer.tsx
// DESIGN.md §7, §7b — token only, mobile-first.
// Hiển thị transcript cuộc gọi video của lịch hẹn đã hoàn thành.
//
// Desktop: drawer trượt từ bên phải, rộng ~480px.
// Mobile:  fullscreen sheet (bottom-to-top không dùng vì nội dung dài — dùng full overlay).
// Nội dung: danh sách đoạn thoại (speaker, timestamp, text), nút "Sao chép toàn bộ".
// States: loading skeleton, error retry, empty, có dữ liệu.

import { useEffect, useRef, useState } from "react";
import { Copy, Check, RefreshCw, MessageSquare, Scroll } from "@app/ui";
import { Button, Message, Skeleton, cn, useUI } from "@app/ui";
import { AppointmentPanel } from "./AppointmentPanel";
import type { AppointmentOut } from "@app/api-client";
import type { TranscriptSegmentOut } from "@app/api-client";
import { useTranscriptView } from "../../hooks/useTranscriptView";
import TranscriptGapNotice from "../TranscriptGapNotice";
import { buildTranscriptCopyText, formatTranscriptTime, UNKNOWN_TRANSCRIPT_TIME } from "../../lib/transcriptTime";

// ── Helpers ────────────────────────────────────────────────────────────────

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

// ── Segment item ──────────────────────────────────────────────────────────

function SegmentItem({ seg }: { seg: TranscriptSegmentOut }) {
  const isDoctor = seg.speaker === "doctor";
  const timestamp = formatTranscriptTime(seg.start_ts);
  return (
    <div
      className={cn("flex gap-3", isDoctor ? "flex-row" : "flex-row-reverse")}
    >
      {/* Speaker dot */}
      <div
        aria-hidden="true"
        className={cn(
          "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
          isDoctor
            ? "bg-primary-soft text-primary"
            : "bg-muted text-muted-foreground",
        )}
      >
        {isDoctor ? "BS" : "BN"}
      </div>

      {/* Bubble */}
      <div
        className={cn(
          "max-w-[80%] space-y-0.5",
          isDoctor ? "items-start" : "items-end flex flex-col",
        )}
      >
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "text-[11px] font-semibold",
              isDoctor ? "text-primary" : "text-muted-foreground",
            )}
          >
            {isDoctor ? "Bác sĩ" : "Bệnh nhân"}
          </span>
          {timestamp ? <time className="font-mono text-xs text-muted-foreground" dateTime={timestamp.iso} title={`${timestamp.full} (giờ Việt Nam)`}>{timestamp.time}</time>
            : <span className="font-mono text-xs text-muted-foreground">{UNKNOWN_TRANSCRIPT_TIME}</span>}
        </div>
        <p
          className={cn(
            "rounded-[var(--radius)] px-3 py-2 text-sm leading-relaxed",
            isDoctor
              ? "bg-primary-soft text-foreground rounded-tl-none"
              : "bg-muted text-foreground rounded-tr-none",
          )}
        >
          {seg.text}
        </p>
      </div>
    </div>
  );
}

// ── Skeleton ──────────────────────────────────────────────────────────────

function TranscriptSkeleton() {
  return (
    <div
      className="space-y-4 p-4"
      aria-busy="true"
      aria-label="Đang tải transcript..."
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <div
          key={i}
          className={cn("flex gap-3", i % 2 === 0 ? "" : "flex-row-reverse")}
        >
          <Skeleton className="h-6 w-6 rounded-full shrink-0" />
          <div className="space-y-1.5 max-w-[70%]">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-10 w-48" />
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Props ─────────────────────────────────────────────────────────────────

interface TranscriptDrawerProps {
  /** null = đóng */
  appointment: AppointmentOut | null;
  onClose: () => void;
}

// ── Main component ─────────────────────────────────────────────────────────

export function TranscriptDrawer({
  appointment,
  onClose,
}: TranscriptDrawerProps) {
  const [copied, setCopied] = useState(false);
  const { notify } = useUI();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const {
    data,
    isLoading,
    isError,
    refetch,
  } = useTranscriptView(appointment?.id ?? null);
  const segments = data?.segments ?? [];
  const gaps = data?.gaps ?? [];
  const timestamps = segments.map(segment => formatTranscriptTime(segment.start_ts));

  if (!appointment) return null;

  const patientName =
    appointment.patient_name ||
    `Bệnh nhân ${appointment.patient_id.slice(0, 8)}`;
  const apptTime = formatDateTime(appointment.scheduled_at);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        buildTranscriptCopyText(segments, patientName, apptTime, gaps),
      );
      if (!mounted.current) return;
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      if (mounted.current)
        notify({
          severity: "error",
          summary: "Chưa sao chép được transcript",
          detail: "Trình duyệt chưa cho phép sao chép. Vui lòng thử lại.",
        });
    }
  };

  return (
    <AppointmentPanel
      title="Transcript cuộc hẹn"
      onClose={onClose}
      footer={
        !isLoading && !isError && segments.length > 0 ? (
          <Button
            variant="outline"
            className="w-full min-h-11"
            onClick={handleCopy}
            disabled={copied}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Đã sao chép" : "Sao chép toàn bộ"}
          </Button>
        ) : undefined
      }
    >
      <div className="mb-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Scroll
              size={16}
              className="text-primary shrink-0"
              aria-hidden="true"
            />
            <p className="text-xs font-bold uppercase tracking-widest text-primary">
              Transcript
            </p>
          </div>
          <h2 className="mt-0.5 text-base font-semibold text-foreground">
            {patientName}
          </h2>
          <p className="text-xs text-muted-foreground">{apptTime}</p>
        </div>
      </div>

      <div className="break-words">
        <TranscriptGapNotice gaps={gaps} />
        {isLoading && <TranscriptSkeleton />}

        {isError && (
          <div className="flex flex-col items-center gap-4 p-8 text-center">
            <MessageSquare
              size={32}
              className="text-muted-foreground opacity-40"
            />
            <Message
              severity="error"
              text="Không thể tải transcript. Vui lòng thử lại."
            />
            <Button size="sm" variant="outline" onClick={() => refetch()}>
              <RefreshCw size={13} />
              Thử lại
            </Button>
          </div>
        )}

        {!isLoading && !isError && segments.length === 0 && (
          <div className="flex flex-col items-center gap-3 p-8 text-center">
            <MessageSquare
              size={32}
              className="text-muted-foreground opacity-40"
            />
            <p className="text-sm text-muted-foreground">
              Ca khám này chưa có transcript.
            </p>
          </div>
        )}

        {!isLoading && !isError && segments.length > 0 && (
          <div className="space-y-4 p-4">
            {segments.map((seg, index) => {
              const timestamp = timestamps[index];
              const showDate = timestamp && (index === 0 || timestamps[index - 1]?.dayKey !== timestamp.dayKey);
              return <div key={seg.id}>
                {showDate && <p className="mb-2 text-xs text-muted-foreground">Ngày {timestamp.date} · giờ Việt Nam</p>}
                <SegmentItem seg={seg} />
              </div>;
            })}
          </div>
        )}
      </div>
    </AppointmentPanel>
  );
}
