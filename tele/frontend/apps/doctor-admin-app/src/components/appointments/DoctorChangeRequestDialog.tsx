import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createAppointmentApi, createAppointmentChangeApi, refreshAppointmentViews, useAuthStore } from '@app/api-client';
import type { ChangeKind, ChangeProposal, ChangeRequestPayload } from '@app/api-client';
import { Badge, Button, Card, CardContent, Checkbox, Dialog, DialogContent, DialogDescription,
  DialogHeader, DialogTitle, Dropdown, Input, Message, SkeletonCard, Textarea,
  formatVietnamDateTime, useUI } from '@app/ui';
import { api } from '../../api';
import { buildChangePayload, canWithdrawChange, changeError, CHANGE_KINDS, CHANGE_STATUS,
  EVENT_LABELS, PROPOSAL_STATUS } from '../../lib/appointmentChange';

const appointments = createAppointmentApi(api);
const changes = createAppointmentChangeApi(api);

function ProposalSummary({ proposal: p }: { proposal: ChangeProposal }) {
  const expired = p.status === 'awaiting_patient' && Date.parse(p.server_time) > Date.parse(p.expires_at);
  return <section className="space-y-3 rounded-[var(--radius)] border border-border p-4" aria-label="Phương án lễ tân">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Phương án #{p.version}</h3>
      <Badge variant={p.status === 'applied' ? 'success' : 'info'}>{PROPOSAL_STATUS[expired ? 'expired' : p.status] ?? 'Đang cập nhật'}</Badge>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div><p className="text-xs text-muted-foreground">Lịch trước điều chỉnh</p><p>{p.original_doctor_name}</p><p>{formatVietnamDateTime(p.original_scheduled_at)}</p></div>
      <div><p className="text-xs text-muted-foreground">Phương án đề xuất</p><p>{p.doctor_name}</p><p>{formatVietnamDateTime(p.scheduled_at)}</p></div>
    </div>
    <p className="whitespace-pre-wrap break-words">{p.patient_message}</p>
    <p className="text-xs text-muted-foreground">Hạn xác nhận phương án: {formatVietnamDateTime(p.expires_at)}</p>
    {p.decision && <p className="rounded-[var(--radius)] bg-muted p-3 text-sm">
      {p.decision.choice === 'approved' ? 'Bệnh nhân đã đồng ý' : 'Bệnh nhân đã từ chối'}
      {p.decision.on_behalf ? `; ${p.decision.actor_name} ghi nhận qua điện thoại` : ' trên hệ thống'}
      {' · '}{formatVietnamDateTime(p.decision.created_at)}.
    </p>}
    {p.status === 'awaiting_patient' && <p className="text-xs text-muted-foreground">Lịch chính thức vẫn được giữ trong lúc chờ quyết định. Lễ tân phụ trách liên hệ và áp dụng phương án.</p>}
  </section>;
}

export function DoctorChangeRequestDialog({ appointmentId, onClose }: {
  appointmentId: string; onClose: () => void;
}) {
  const { identity, notify, confirm } = useUI();
  const userId = useAuthStore(s => s.user?.id ?? '');
  const cache = useQueryClient();
  const alive = useRef(true), fence = useRef(false);
  const attempt = useRef<{ key: string; payload: ChangeRequestPayload } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [uncertain, setUncertain] = useState(false);
  const [kind, setKind] = useState<ChangeKind>('doctor_change'), [reason, setReason] = useState('');
  const [hint, setHint] = useState(''), [urgent, setUrgent] = useState(false), [selectedId, setSelectedId] = useState('');
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const appointment = useQuery({ queryKey: ['appointment', identity, appointmentId],
    queryFn: ({ signal }) => appointments.getById(appointmentId, signal), refetchInterval: busy ? false : 15_000 });
  const list = useQuery({ queryKey: ['appointment-change-requests', identity, appointmentId],
    queryFn: ({ signal }) => changes.list(appointmentId, signal), enabled: Boolean(appointment.data) && !appointment.isError,
    refetchInterval: busy ? false : 15_000 });
  const requestId = list.data?.items.find(r => r.id === selectedId)?.id ?? list.data?.items[0]?.id;
  const detail = useQuery({ queryKey: ['appointment-change-request', identity, requestId],
    queryFn: ({ signal }) => changes.detail(requestId!, signal), enabled: Boolean(requestId) && !appointment.isError,
    refetchInterval: busy ? false : 15_000 });
  const proposals = useQuery({ queryKey: ['appointment-change-proposals', identity, requestId],
    queryFn: ({ signal }) => changes.proposals(requestId!, signal), enabled: Boolean(requestId) && !appointment.isError,
    refetchInterval: busy ? false : 15_000 });
  const a = appointment.data;
  const request = !detail.isError ? detail.data?.request : undefined;
  const unavailable = appointment.isError;
  const loading = appointment.isPending || list.isPending;
  const refreshing = appointment.isFetching || list.isFetching || (Boolean(requestId) && detail.isFetching);
  const canCreate = Boolean(a?.can_request_change && !list.isError && !unavailable);
  let valid = false;
  try { if (a) { buildChangePayload(a, kind, reason, hint, urgent); valid = true; } } catch { /* Hiển thị kiểm tra cạnh form. */ }
  const combinedLength = [reason.trim(), kind === 'reschedule' && hint.trim() ? `Gợi ý thời gian cho lễ tân: ${hint.trim()}` : ''].filter(Boolean).join('\n').length;
  const reload = async () => {
    refreshAppointmentViews(cache);
    await Promise.allSettled([appointment.refetch(), list.refetch(),
      ...(requestId ? [detail.refetch(), proposals.refetch()] : [])]);
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (fence.current || !a || refreshing || (!uncertain && (!canCreate || !valid))) return;
    const pending = attempt.current ?? { key: crypto.randomUUID(), payload: buildChangePayload(a, kind, reason, hint, urgent) };
    attempt.current = pending;
    fence.current = true; setBusy(true); setError('');
    try {
      const result = await changes.create(a.id, pending.payload, pending.key);
      if (!alive.current) return;
      attempt.current = null; setUncertain(false); setSelectedId(result.id); setReason(''); setHint(''); setUrgent(false);
      notify({ severity: 'success', summary: 'Đã gửi yêu cầu cho lễ tân', detail: 'Lịch chính thức chưa thay đổi.' });
      await reload();
    } catch (failure) {
      if (!alive.current) return;
      const feedback = changeError(failure);
      setError(feedback.message); setUncertain(feedback.uncertain);
      if (!feedback.uncertain) { attempt.current = null; await reload(); }
    } finally { fence.current = false; if (alive.current) setBusy(false); }
  }

  async function withdraw() {
    if (fence.current || !request || !canWithdrawChange(request, userId) || refreshing) return;
    fence.current = true; setBusy(true); setError('');
    try {
      if (!await confirm({ header: 'Rút yêu cầu điều chỉnh?', acceptLabel: 'Rút yêu cầu', rejectLabel: 'Giữ yêu cầu',
        message: 'Lễ tân và bệnh nhân sẽ không tiếp tục xác nhận phương án đang chờ của yêu cầu này. Lịch chính thức vẫn được giữ.' })) return;
      if (!alive.current) return;
      await changes.withdraw(request.id, request.version);
      if (!alive.current) return;
      notify({ severity: 'success', summary: 'Đã rút yêu cầu điều chỉnh' });
      await reload();
    } catch (failure) {
      if (alive.current) { setError(changeError(failure).message); await reload(); }
    } finally { fence.current = false; if (alive.current) setBusy(false); }
  }

  return <Dialog open onOpenChange={open => { if (!open && !fence.current) onClose(); }}>
    <DialogContent className="max-w-2xl text-sm [&_button]:min-h-11" closeOnEscape={!busy} dismissableMask={!busy} hideClose={busy}>
      <DialogHeader><DialogTitle>Yêu cầu điều chỉnh lịch hẹn</DialogTitle>
        <DialogDescription>{unavailable ? 'Vui lòng kiểm tra lại quyền truy cập lịch.' :
          a ? `${a.patient_name || 'Bệnh nhân'} · ${formatVietnamDateTime(a.scheduled_at)}` : 'Đang kiểm tra lịch và quyền truy cập.'}</DialogDescription>
      </DialogHeader>
      {unavailable ? <div className="space-y-3"><Message severity="warn" text="Không thể đọc lại lịch hoặc bạn không còn phụ trách lịch này. Các thao tác đã được khóa." /><Button variant="outline" onClick={() => void appointment.refetch()}>Thử lại</Button></div> : loading ? <SkeletonCard /> : <div className="space-y-4">
        {error && <div role="alert"><Message severity="error" text={error} className="w-full" /></div>}
        <Message severity="info" text="Đây là đề nghị gửi lễ tân. Bác sĩ không tự đổi bác sĩ, giờ khám hoặc hủy lịch chính thức." className="w-full" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Tiến độ yêu cầu</h3>
          <Button type="button" size="sm" variant="outline" disabled={busy || refreshing} onClick={() => void reload()}>Tải lại</Button>
        </div>
        {list.isError ? <Message severity="error" text="Chưa tải được yêu cầu. Hãy tải lại trước khi gửi để tránh xử lý trùng." /> : !requestId ?
          <p className="rounded-[var(--radius)] border border-dashed border-border p-4 text-muted-foreground">Lịch này chưa có yêu cầu điều chỉnh. Điền nội dung bên dưới nếu cần lễ tân hỗ trợ.</p> : <>
          <label htmlFor="doctor-change-history" className="sr-only">Chọn yêu cầu</label>
          <Dropdown inputId="doctor-change-history" aria-label="Chọn yêu cầu" className="w-full" value={requestId}
            options={(list.data?.items ?? []).map(r => ({ value: r.id, label: `${CHANGE_STATUS[r.status]} · ${formatVietnamDateTime(r.created_at)}` }))}
            optionLabel="label" optionValue="value" onChange={e => setSelectedId(e.value)} disabled={busy} />
          {detail.isPending ? <SkeletonCard /> : detail.isError ? <Message severity="error" text="Chưa đọc được tiến độ mới nhất. Vui lòng tải lại." /> : request &&
            <Card><CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{CHANGE_KINDS.find(k => k.value === request.kind)?.label}</h3>
                <Badge variant={request.status === 'resolved' ? 'success' : 'info'}>{CHANGE_STATUS[request.status]}</Badge>
                {request.is_urgent && <Badge variant="warning">Cần xử lý gấp</Badge>}
              </div>
              {!request.is_current && ['open', 'in_progress', 'superseded'].includes(request.status) && <Message severity="warn" text="Yêu cầu này không còn áp dụng cho phiên bản lịch hiện tại." />}
              {request.reason_internal && <section><h4 className="text-xs font-semibold text-muted-foreground">Lý do nội bộ đã gửi lễ tân</h4><p className="whitespace-pre-wrap break-words">{request.reason_internal}</p></section>}
              <p className="whitespace-pre-wrap break-words text-muted-foreground">{request.patient_message}</p>
              {detail.data?.history && <ol className="space-y-2 border-l border-border pl-4" aria-label="Lịch sử xử lý">{detail.data.history.map(e =>
                <li key={e.version}><p className="font-medium">{EVENT_LABELS[e.action] ?? 'Cập nhật yêu cầu'}</p>
                  <p className="text-xs text-muted-foreground">{formatVietnamDateTime(e.created_at)}</p>
                  {e.note_internal && <p className="whitespace-pre-wrap break-words">{e.note_internal}</p>}</li>)}</ol>}
              {canWithdrawChange(request, userId) && <Button type="button" variant="outline" loading={busy} disabled={busy || refreshing} onClick={() => void withdraw()}>Rút yêu cầu</Button>}
            </CardContent></Card>}
          {proposals.isPending ? <SkeletonCard /> : proposals.isError ? <Message severity="warn" text="Chưa tải được phương án của lễ tân. Vui lòng tải lại." /> :
            proposals.data?.[0] ? <ProposalSummary proposal={proposals.data[0]} /> : <p className="text-muted-foreground">Lễ tân chưa gửi phương án cho yêu cầu này.</p>}
        </>}
        {(canCreate || uncertain) && <form className="space-y-4 border-t border-border pt-4" onSubmit={event => void submit(event)}>
          <h3 className="font-semibold">Gửi yêu cầu mới</h3>
          <div className="space-y-1"><label htmlFor="doctor-change-kind" className="font-medium">Loại điều chỉnh</label>
            <Dropdown inputId="doctor-change-kind" className="w-full" value={kind} options={CHANGE_KINDS} optionLabel="label" optionValue="value"
              onChange={e => setKind(e.value)} disabled={busy || uncertain} /></div>
          <div className="space-y-1"><label htmlFor="doctor-change-reason" className="font-medium">Lý do gửi lễ tân <span aria-hidden="true">*</span></label>
            <Textarea id="doctor-change-reason" rows={3} className="w-full text-base" required maxLength={1000} value={reason}
              onChange={e => setReason(e.target.value)} disabled={busy || uncertain} aria-describedby="doctor-change-privacy" />
            <p id="doctor-change-privacy" className="text-xs text-muted-foreground">Nội dung nội bộ; không tự gửi lý do này cho bệnh nhân.</p></div>
          {kind === 'reschedule' && <div className="space-y-1"><label htmlFor="doctor-change-hint" className="font-medium">Gợi ý thời gian cho lễ tân (không bắt buộc)</label>
            <Input id="doctor-change-hint" className="w-full text-base" maxLength={200} placeholder="Ví dụ: chiều thứ Sáu hoặc sau 15 giờ" value={hint}
              onChange={e => setHint(e.target.value)} disabled={busy || uncertain} /></div>}
          <div className="flex min-h-11 items-center gap-2"><Checkbox inputId="doctor-change-urgent" checked={urgent} onChange={e => setUrgent(Boolean(e.checked))} disabled={busy || uncertain} />
            <label htmlFor="doctor-change-urgent">Cần lễ tân ưu tiên xử lý</label></div>
          <p className="text-xs text-muted-foreground">Đổi giờ cần xác nhận trước 60 phút theo giờ cũ và mới; chỉ đổi bác sĩ cùng giờ trước 30 phút. Đánh dấu gấp không bỏ qua các hạn này.</p>
          {combinedLength > 1000 && <Message severity="error" text="Tổng lý do và gợi ý thời gian không được quá 1000 ký tự." />}
          {uncertain && <Message severity="warn" text="Chưa xác định kết quả gửi. Nội dung đang được giữ để gửi lại cùng khóa, tránh tạo yêu cầu trùng; bạn cũng có thể tải lại tiến độ." />}
          <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Đóng</Button>
            <Button type="submit" loading={busy} disabled={busy || refreshing || (!uncertain && !valid)}>{uncertain ? 'Gửi lại yêu cầu' : 'Gửi yêu cầu cho lễ tân'}</Button></div>
        </form>}
        {!canCreate && !uncertain && a?.change_request_block_reason && <p className="text-xs text-muted-foreground">{a.change_request_block_reason}</p>}
      </div>}
    </DialogContent>
  </Dialog>;
}
