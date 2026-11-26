import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Message,
  Paginator,
  SkeletonCard,
  TabMenu,
  Textarea,
  CalendarPlus,
  CalendarDays,
  useUI,
} from "@app/ui";
import {
  useMyAppointments,
  useCancelAppointment,
} from "../hooks/useAppointments";
import { AppointmentCard } from "../components/appointments/AppointmentCard";
import { AppointmentResultModal } from "../components/appointments/AppointmentResultModal";
import { PatientChangeDialog } from '../components/appointments/PatientChangeDialog';
import { validAppointmentId } from '../lib/appointmentChange';
import type { AppointmentOut } from "@app/api-client";

const PAGE_SIZE = 10;
const FILTERS = [
  { key: "all", label: "Tất cả" },
  { key: "upcoming", label: "Sắp tới" },
  { key: "completed", label: "Hoàn thành" },
  { key: "cancelled", label: "Đã hủy" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];
const EMPTY: Record<FilterKey, string> = {
  all: "Bạn chưa có lịch khám nào.",
  completed: "Chưa có lịch khám nào đã hoàn thành.",
  upcoming: "Không có lịch khám nào sắp tới.",
  cancelled: "Không có lịch khám nào đã hủy hoặc được ghi nhận vắng mặt.",
};
function filterItems(items: AppointmentOut[], filter: FilterKey) {
  if (filter === "completed") return items.filter(a => a.status === "completed");
  if (filter === "cancelled") return items.filter(a => a.status === "cancelled" || a.status === "no_show");
  if (filter === "upcoming") {
    const now = Date.now();
    return items.filter(a => ["confirmed", "pending", "rescheduled"].includes(a.status) &&
      new Date(a.scheduled_at).getTime() > now);
  }
  return items;
}
function cancelMessage(reason: unknown) {
  const detail = (reason as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail))
    return detail[0]?.msg || "Không thể hủy lịch. Vui lòng thử lại.";
  return "Không thể hủy lịch. Vui lòng thử lại.";
}
function AppointmentsWorkspace() {
  const { identity, notify } = useUI();
  const owner = useRef(identity);
  owner.current = identity;
  const pending = useRef(false);
  const [params, setParams] = useSearchParams();
  const changeParam = params.get('appointment_id');
  const changeId = validAppointmentId(changeParam) ? changeParam : null;
  function openChange(id: string) { setParams(prev => { const next = new URLSearchParams(prev); next.set('appointment_id', id); return next; }); }
  function closeChange() { setParams(prev => { const next = new URLSearchParams(prev); next.delete('appointment_id'); return next; }, { replace: true }); }
  const status = params.get("status");
  const filter = status === "no_show" ? "cancelled" : FILTERS.find(f => f.key === status)?.key ?? "all";
  const rawPage = Number(params.get("page") ?? "1"),
    page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const [resultId, setResultId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const query = useMyAppointments(
    filter === "completed" ? filter : undefined,
  );
  const cancel = useCancelAppointment();
  const appointments = useMemo(() => query.data ?? [], [query.data]);
  const filtered = useMemo(
    () => filterItems(appointments, filter),
    [appointments, filter],
  );
  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)),
  );
  const selected =
    !query.isLoading && !query.isError
      ? (appointments.find((a) => a.id === resultId) ?? null)
      : null;
  useEffect(() => {
    setResultId(null);
    setCancelId(null);
    setReason("");
    setError("");
  }, [identity]);
  function chooseFilter(index: number) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("status", FILTERS[index].key);
      next.set("page", "1");
      return next;
    });
    setResultId(null);
    setCancelId(null);
  }
  function requestCancel(id: string) {
    if (cancel.isPending) return;
    setCancelId(id);
    setReason("");
    setError("");
  }
  async function confirmCancel() {
    if (!cancelId || pending.current) return;
    if (!reason.trim()) {
      setError("Vui lòng nhập lý do hủy lịch.");
      return;
    }
    pending.current = true;
    const originalOwner = identity;
    try {
      await cancel.mutateAsync({ id: cancelId, reason: reason.trim() });
      if (owner.current !== originalOwner) return;
      setCancelId(null);
      notify({ severity: "success", summary: "Đã hủy lịch khám" });
    } catch (failure) {
      if (owner.current === originalOwner) setError(cancelMessage(failure));
    } finally {
      pending.current = false;
    }
  }
  return (
    <div className="space-y-4 [&_button]:min-h-11 [&_a.p-button]:min-h-11">
      {changeId && <PatientChangeDialog key={`${identity}:${changeId}`} appointmentId={changeId} onClose={closeChange} />}
      {changeParam && !changeId && <Message severity="error" text="Liên kết lịch khám không hợp lệ. Vui lòng mở lại từ danh sách hoặc thông báo." />}
      {selected && (
        <AppointmentResultModal
          key={`${identity}:${selected.id}`}
          open
          onClose={() => setResultId(null)}
          appointment={selected}
        />
      )}
      <Dialog
        open={Boolean(cancelId)}
        onOpenChange={(open) => {
          if (!open && !cancel.isPending) setCancelId(null);
        }}
      >
        <DialogContent
          className="max-w-lg [&_button]:min-h-11"
          hideClose={cancel.isPending}
          closeOnEscape={!cancel.isPending}
          dismissableMask={!cancel.isPending}
        >
          <DialogHeader>
            <DialogTitle>Xác nhận hủy lịch khám</DialogTitle>
            <DialogDescription>
              Nhập lý do hủy lịch khám này. Lịch đã hủy không thể khôi phục.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            label="Lý do hủy"
            aria-required
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={cancel.isPending}
            maxLength={500}
          />
          {error && (
            <Message severity="error" text={error} className="mt-3 w-full" />
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={cancel.isPending}
              onClick={() => setCancelId(null)}
            >
              Quay lại
            </Button>
            <Button
              variant="danger"
              disabled={cancel.isPending}
              loading={cancel.isPending}
              onClick={() => void confirmCancel()}
            >
              Hủy lịch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Card>
        <CardContent className="flex flex-wrap items-start justify-between gap-3 p-5">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold">
              <CalendarDays size={22} className="text-primary" />
              Lịch khám của tôi
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Quản lý lịch tư vấn trực tuyến và xem kết quả khám.
            </p>
          </div>
          <Button asChild>
            <Link to="/book">
              <CalendarPlus size={16} />
              Đặt lịch tư vấn online
            </Link>
          </Button>
        </CardContent>
      </Card>
      <TabMenu
        aria-label="Lọc lịch khám"
        activeIndex={FILTERS.findIndex((f) => f.key === filter)}
        model={FILTERS.map((f) => ({ label: f.label }))}
        onTabChange={(event) => chooseFilter(event.index)}
        className="[&_.p-tabmenu-nav]:flex-wrap"
      />
      {query.isLoading ? (
        <div aria-busy aria-label="Đang tải lịch khám" className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : query.isError ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <Message
              severity="error"
              text="Không thể tải dữ liệu lịch khám. Vui lòng thử lại."
            />
            <Button variant="outline" onClick={() => void query.refetch()}>
              Thử lại
            </Button>
          </CardContent>
        </Card>
      ) : !filtered.length ? (
        <Card>
          <CardContent className="space-y-3 p-8 text-center">
            <p>{EMPTY[filter]}</p>
            {filter !== "all" ? (
              <Button variant="outline" onClick={() => chooseFilter(0)}>
                Xem tất cả lịch khám
              </Button>
            ) : (
              <Button asChild>
                <Link to="/book">Đặt lịch tư vấn online</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {filtered.length} lịch khám
          </p>
          <div className="space-y-3">
            {filtered
              .slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
              .map((a) => (
                <AppointmentCard
                  key={a.id}
                  appointment={a}
                  onCancel={requestCancel}
                  isCancelling={cancel.isPending && cancelId === a.id}
                  onViewResult={setResultId}
                  onViewChange={openChange}
                />
              ))}
          </div>
          <Paginator
            first={(safePage - 1) * PAGE_SIZE}
            rows={PAGE_SIZE}
            totalRecords={filtered.length}
            onPageChange={(event) =>
              setParams((prev) => {
                const next = new URLSearchParams(prev);
                next.set("page", String(event.page + 1));
                return next;
              })
            }
          />
        </>
      )}
    </div>
  );
}

export default function MyAppointmentsPage() {
  const { identity } = useUI();
  return <AppointmentsWorkspace key={identity} />;
}
