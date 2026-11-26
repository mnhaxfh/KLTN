import { useEffect, useRef, useState } from 'react';
import { Message } from 'primereact/message';
import { Button } from './Button';
import { Textarea } from './Input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './Dialog';
import { formatVietnamDateTime } from './dateTime';

export function NoShowDialog({ name, scheduledAt, onClose, onConfirm }: {
  name: string; scheduledAt: string; onClose: () => void; onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose(); }}>
    <DialogContent closeOnEscape={!busy} dismissableMask={!busy} hideClose={busy}>
      <DialogHeader><DialogTitle>Ghi nhận vắng mặt</DialogTitle><DialogDescription>{name} · {formatVietnamDateTime(scheduledAt)}</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={async event => {
        event.preventDefault(); if (pending.current || !reason.trim()) return;
        pending.current = true; setBusy(true); setError('');
        try { await onConfirm(reason.trim()); if (alive.current) onClose(); }
        catch (failure: unknown) {
          const detail = (failure as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
          if (alive.current) setError(typeof detail === 'string' ? detail : 'Chưa ghi nhận được vắng mặt. Vui lòng thử lại.');
        } finally { pending.current = false; if (alive.current) setBusy(false); }
      }}>
        <p className="text-sm text-muted-foreground">Xác nhận bệnh nhân không tham gia. Hệ thống sẽ kiểm tra lại giờ hẹn và phòng gọi trước khi lưu.</p>
        <label htmlFor="no-show-reason" className="block text-sm font-medium">Lý do ghi nhận vắng mặt</label>
        <Textarea id="no-show-reason" rows={3} maxLength={500} required disabled={busy} value={reason} onChange={event=>setReason(event.target.value)} />
        {error && <Message severity="error" text={error} />}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Đóng</Button><Button type="submit" loading={busy} disabled={busy || !reason.trim()}>Xác nhận vắng mặt</Button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
