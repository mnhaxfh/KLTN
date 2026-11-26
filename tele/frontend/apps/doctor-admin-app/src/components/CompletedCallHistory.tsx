import { useEffect, useRef, useState } from "react";
import type { CompletedAppointmentHistoryOut } from "@app/api-client";
import { Button, Message, SkeletonCard, formatVietnamAppointmentDateTime } from "@app/ui";
import ReadOnlyAppointmentReport from "./ReadOnlyAppointmentReport";

export default function CompletedCallHistory({ rows, patientId, appointmentId, callId, active, loading, error, onRetry }: {
  rows: readonly CompletedAppointmentHistoryOut[];
  patientId?: string;
  appointmentId: string;
  callId: string | null;
  active: boolean;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}) {
  const [selection, setSelection] = useState<{ appointmentId: string; recordId: string; callId: string | null } | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const selected = active && patientId && selection && selection.callId === callId
    ? rows.find(row => row.appointment_id === selection.appointmentId && row.record_id === selection.recordId)
    : undefined;
  useEffect(() => {
    if (selected || !trigger.current) return;
    const frame = requestAnimationFrame(() => {
      const target = trigger.current;
      trigger.current = null;
      if (target?.isConnected && target.checkVisibility()) target.focus({ preventScroll: true });
      else document.querySelector<HTMLElement>('.doctor-call-tabs [role="tab"][aria-selected="true"]')
        ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected]);
  useEffect(() => { if (!selected) setSelection(null); }, [selected]);

  if (loading) return <div role="status" aria-label="Đang tải lịch khám cũ" aria-busy="true"><SkeletonCard /></div>;
  if (error) return <div className="space-y-2">
    <Message severity="error" text="Không tải được lịch khám cũ." />
    <Button type="button" variant="outline" onClick={onRetry}>Thử lại lịch khám cũ</Button>
  </div>;
  if (!rows.length) return <p role="status" className="text-sm text-muted-foreground">Chưa có lịch khám cũ đã hoàn thành.</p>;

  return <>
    <ul className="divide-y divide-border rounded-[var(--radius)] border border-border">
      {rows.map(row => {
        const recordId = row.record_id;
        const reason = row.reason?.trim();
        return <li key={row.appointment_id} data-history-appointment-id={row.appointment_id}
          className="flex min-w-0 items-center justify-between gap-2 px-3 py-2">
          <div className="min-w-0 text-sm">
            <time dateTime={row.scheduled_at} className="font-semibold">{formatVietnamAppointmentDateTime(row.scheduled_at)}</time>
            {row.doctor_name && <p className="break-words">{row.doctor_name}</p>}
            {reason && <p className="truncate text-xs text-muted-foreground" title={reason}>{reason}</p>}
          </div>
          {recordId ? <Button type="button" variant="outline" size="sm" className="min-h-11 shrink-0 px-2"
            onClick={event => {
              trigger.current = event.currentTarget;
              setSelection({ appointmentId: row.appointment_id, recordId, callId });
            }}>Xem kết quả</Button>
            : <span className="shrink-0 text-xs text-muted-foreground">Chưa có kết quả</span>}
        </li>;
      })}
    </ul>
    {selected?.record_id && patientId && <ReadOnlyAppointmentReport
      key={selected.record_id} row={{ ...selected, record_id: selected.record_id }}
      patientId={patientId} appointmentId={appointmentId} callId={callId} onClose={() => setSelection(null)} />}
  </>;
}
