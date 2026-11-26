import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createAppointmentApi, validAppointmentId } from "@app/api-client";
import type { AppointmentOut } from "@app/api-client";
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Dropdown,
  Input,
  Message,
  Paginator,
  SkeletonCard,
  TabMenu,
  CalendarDays,
  RefreshCw,
  SlidersHorizontal,
  X,
  useUI,
  NoShowDialog,
  observeJoinWindow,
  useJoinWindowRefresh,
} from "@app/ui";
import { api } from "../api";
import { DoctorAppointmentCard } from "../components/appointments/DoctorAppointmentCard";
import { AppointmentDetailDrawer } from "../components/appointments/AppointmentDetailDrawer";
import { MedicalRecordModal } from "../components/appointments/MedicalRecordModal";
import { TranscriptDrawer } from "../components/appointments/TranscriptDrawer";
import { DateRangePicker } from "../components/appointments/DateRangePicker";
import { DoctorChangeRequestDialog } from '../components/appointments/DoctorChangeRequestDialog';
import type { DateRange } from "../components/appointments/DateRangePicker";
import {
  appointmentDateInput,
  fromDateInput,
  toDateInput,
} from "../lib/dateInput";

const appointmentApi = createAppointmentApi(api);
const PAGE_SIZE = 10;
const TABS = [
  { key: "upcoming", label: "Sắp tới" },
  { key: "all", label: "Tổng lịch" },
  { key: "changes", label: "Yêu cầu điều chỉnh" },
  { key: "completed", label: "Hoàn thành" },
  { key: "cancelled", label: "Đã hủy" },
  { key: "no_show", label: "Vắng mặt" },
  { key: "overdue", label: "Quá giờ cần xử lý" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
const STATUS_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "confirmed", label: "Đã xác nhận" },
  { value: "pending", label: "Chờ xác nhận" },
  { value: "completed", label: "Đã hoàn thành" },
  { value: "rescheduled", label: "Đã đổi lịch" },
  { value: "cancelled", label: "Đã hủy" },
  { value: "no_show", label: "Vắng mặt" },
];
const QUICK_DATES = [
  { key: "today", label: "Hôm nay" },
  { key: "week", label: "7 ngày tới" },
  { key: "month", label: "Tháng này" },
  { key: "all", label: "Tất cả" },
] as const;
type QuickDateKey = (typeof QUICK_DATES)[number]["key"];
function quickRange(key: QuickDateKey) {
  const today = fromDateInput(appointmentDateInput(new Date().toISOString()))!;
  if (key === "today")
    return { from_date: toDateInput(today), to_date: toDateInput(today) };
  if (key === "week") {
    const end = new Date(today);
    end.setDate(today.getDate() + 6);
    return { from_date: toDateInput(today), to_date: toDateInput(end) };
  }
  if (key === "month")
    return {
      from_date: toDateInput(
        new Date(today.getFullYear(), today.getMonth(), 1),
      ),
      to_date: toDateInput(
        new Date(today.getFullYear(), today.getMonth() + 1, 0),
      ),
    };
  return {};
}
function tabFilter(items: AppointmentOut[], tab: TabKey) {
  if (tab === 'changes') return items.filter(a => a.active_change_request);
  if (["completed", "cancelled", "no_show"].includes(tab)) return items.filter((a) => a.status === tab);
  if (tab === "overdue") return items.filter(a => a.is_overdue && !a.can_join);
  if (tab === "upcoming")
    return items.filter(
      (a) =>
        a.status === "confirmed" &&
        new Date(a.scheduled_at).getTime() >= Date.now(),
    );
  return items;
}
function groupByDate(items: AppointmentOut[]) {
  const grouped = new Map<string, AppointmentOut[]>();
  for (const a of items) {
    const key = appointmentDateInput(a.scheduled_at);
    grouped.set(key, [...(grouped.get(key) ?? []), a]);
  }
  return [...grouped].map(([date, appointments]) => ({
    date,
    label:
      fromDateInput(date)?.toLocaleDateString("vi-VN") ?? "Ngày chưa xác định",
    appointments,
  }));
}
type Overlay = { kind: "detail" | "record" | "transcript"; id: string } | null;

export default function DoctorAppointmentsPage() {
  const { identity } = useUI();
  return <DoctorAppointmentsWorkspace key={identity} />;
}

function DoctorAppointmentsWorkspace() {
  const { identity, notify } = useUI();
  const queryClient = useQueryClient();
  const [noShow, setNoShow] = useState<AppointmentOut | null>(null);
  useEffect(() => { setNoShow(null); }, [identity]);
  const markNoShow = useMutation({
    mutationFn: ({id, reason}: {id: string; reason: string}) => appointmentApi.updateStatus(id, {status:'no_show', no_show_reason:reason}),
    onSuccess: () => { notify({severity:'success', summary:'Đã ghi nhận vắng mặt'}); void queryClient.invalidateQueries({queryKey:['appointments']}); void queryClient.invalidateQueries({queryKey:['doctor','dashboard']}); },
  });
  const [params, setParams] = useSearchParams();
  const changeParam = params.get('appointment_id');
  const changeId = validAppointmentId(changeParam) ? changeParam : null;
  function openChange(id: string) { setParams(prev => { const next = new URLSearchParams(prev); next.set('appointment_id', id); return next; }); }
  function closeChange() { setParams(prev => { const next = new URLSearchParams(prev); next.delete('appointment_id'); return next; }, { replace: true }); }
  const latestParams = useRef(params);
  useEffect(() => {
    latestParams.current = params;
  }, [params]);
  const rawTab = params.get("tab");
  const activeTab = TABS.find((t) => t.key === rawTab)?.key ?? "upcoming";
  const rawPage = Number(params.get("page") ?? 1);
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const urlSearch = params.get("q") ?? "";
  const status =
    STATUS_OPTIONS.find((o) => o.value === params.get("status"))?.value ?? "";
  const quickDate =
    QUICK_DATES.find((o) => o.key === params.get("date"))?.key ?? "all";
  const dateFrom = params.get("dateFrom") ?? "",
    dateTo = params.get("dateTo") ?? "";
  const range = useMemo<DateRange>(
    () => ({ from: fromDateInput(dateFrom), to: fromDateInput(dateTo) }),
    [dateFrom, dateTo],
  );
  const invalidDates = Boolean(
    (dateFrom && !range.from) ||
      (dateTo && !range.to) ||
      (dateFrom && dateTo && dateFrom > dateTo),
  );
  const [search, setSearch] = useState(urlSearch);
  const deferredSearch = useDeferredValue(search);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [mobileFilter, setMobileFilter] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setSearch(urlSearch);
  }, [urlSearch]);
  useEffect(() => {
    setOverlay(null);
    setMobileFilter(false);
  }, [identity]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.key === "/" &&
        !target?.closest(
          "input,textarea,select,[contenteditable=true],[role=dialog]",
        ) &&
        !document.querySelector("[role=dialog]")
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (deferredSearch === urlSearch) return;
    const timer = setTimeout(
      () =>
        setParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            if (deferredSearch) next.set("q", deferredSearch);
            else next.delete("q");
            next.set("page", "1");
            return next;
          },
          { replace: true },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [deferredSearch, urlSearch, setParams]);
  const update = useCallback(
    (edit: (next: URLSearchParams) => void) => {
      const next = new URLSearchParams(latestParams.current);
      edit(next);
      next.set("page", "1");
      latestParams.current = next;
      setParams(next, { replace: true });
      setOverlay(null);
    },
    [setParams],
  );
  const setStatus = (value: string) =>
    update((next) => {
      if (value) next.set("status", value);
      else next.delete("status");
    });
  const setQuick = (key: QuickDateKey) =>
    update((next) => {
      next.set("date", key);
      next.delete("dateFrom");
      next.delete("dateTo");
    });
  const setRange = (value: DateRange, changedField?: keyof DateRange) =>
    update((next) => {
      // Hai Calendar có thể phát sự kiện liên tiếp trước render; chỉ sửa trường vừa đổi.
      for (const [name, field] of [
        ["dateFrom", "from"],
        ["dateTo", "to"],
      ] as const) {
        if (changedField && field !== changedField) continue;
        const key = toDateInput(value[field]);
        if (key) next.set(name, key);
        else next.delete(name);
      }
      next.set("date", "all");
    });
  const clear = () => {
    setSearch("");
    update((next) => {
      for (const key of ["q", "status", "date", "dateFrom", "dateTo"])
        next.delete(key);
    });
  };
  const apiDates = useMemo(
    () =>
      dateFrom || dateTo
        ? { from_date: dateFrom || undefined, to_date: dateTo || undefined }
        : quickRange(quickDate),
    [dateFrom, dateTo, quickDate],
  );
  const query = useQuery({
    queryKey: ["appointments", identity, apiDates],
    queryFn: ({ signal }) => observeJoinWindow(() => appointmentApi.list(apiDates, signal)),
    enabled: !invalidDates,
    refetchInterval: 30_000,
  });
  useJoinWindowRefresh(query.data, query.refetch, !invalidDates && !query.isError);
  const appointments = useMemo(() => query.data?.value ?? [], [query.data]);
  const available = !invalidDates && !query.isLoading && !query.isError;
  const filtered = useMemo(() => {
    const keyword = deferredSearch.trim().toLocaleLowerCase("vi");
    return tabFilter(appointments, activeTab)
      .filter(
        (a) =>
          (!status || a.status === status) &&
          (!keyword ||
            [a.patient_name, a.patient_phone, a.reason, a.id].some((v) =>
              String(v ?? "")
                .toLocaleLowerCase("vi")
                .includes(keyword),
            )),
      )
      .sort(
        (a, b) =>
          (new Date(a.scheduled_at).getTime() -
            new Date(b.scheduled_at).getTime()) *
          (activeTab === "upcoming" ? 1 : -1),
      );
  }, [appointments, activeTab, status, deferredSearch]);
  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)),
  );
  const groups = groupByDate(
    filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
  );
  const selected =
    available && overlay
      ? (appointments.find((a) => a.id === overlay.id) ?? null)
      : null;
  const hasFilters = Boolean(
    search || status || dateFrom || dateTo || quickDate !== "all",
  );
  const filters = (
    <div className="space-y-4 md:grid md:grid-cols-[minmax(12rem,0.7fr)_minmax(0,1.3fr)] md:gap-4 md:space-y-0">
      <div className="space-y-1">
        <label
          htmlFor={mobileFilter ? "doctor-status-mobile" : "doctor-status"}
          className="text-sm font-medium"
        >
          Trạng thái
        </label>
        <Dropdown
          inputId={mobileFilter ? "doctor-status-mobile" : "doctor-status"}
          aria-label="Lọc trạng thái"
          value={status}
          options={STATUS_OPTIONS}
          optionLabel="label"
          optionValue="value"
          onChange={(e) => setStatus(e.value)}
          className="w-full"
        />
      </div>
      <div className="flex flex-wrap gap-2 md:col-span-2 md:row-start-2" aria-label="Khoảng thời gian nhanh">
        {QUICK_DATES.map((o) => (
          <Button
            key={o.key}
            size="sm"
            variant={
              quickDate === o.key && !dateFrom && !dateTo
                ? "primary"
                : "outline"
            }
            aria-pressed={quickDate === o.key && !dateFrom && !dateTo}
            onClick={() => setQuick(o.key)}
          >
            {o.label}
          </Button>
        ))}
      </div>
      <div className="min-w-0 md:col-start-2 md:row-start-1"><DateRangePicker value={range} onChange={setRange} /></div>
    </div>
  );
  return (
    <div className="space-y-4 [&_button]:min-h-11">
      {selected && overlay?.kind === "detail" && (
        <AppointmentDetailDrawer
          appointment={selected}
          onClose={() => setOverlay(null)}
          onChangeRequest={() => { openChange(selected.id); setOverlay(null); }}
        />
      )}
      {changeParam && !changeId && <Message severity="warn" text="Mã lịch trong thông báo không hợp lệ." />}
      {changeId && <DoctorChangeRequestDialog key={`${identity}:${changeId}`} appointmentId={changeId}
        onClose={closeChange} />}
      <MedicalRecordModal
        key={overlay?.kind === "record" ? `record:${selected?.id}` : "record-closed"}
        appointment={overlay?.kind === "record" ? selected : null}
        onClose={() => setOverlay(null)}
      />
      <TranscriptDrawer
        key={overlay?.kind === "transcript" ? `transcript:${selected?.id}` : "transcript-closed"}
        appointment={overlay?.kind === "transcript" ? selected : null}
        onClose={() => setOverlay(null)}
      />
      <Dialog open={mobileFilter} onOpenChange={setMobileFilter}>
        <DialogContent className="max-w-lg [&_button]:min-h-11">
          <DialogHeader>
            <DialogTitle>Bộ lọc lịch hẹn</DialogTitle>
            <DialogDescription>
              Chọn trạng thái và khoảng thời gian cần xem.
            </DialogDescription>
          </DialogHeader>
          {mobileFilter && filters}
          {invalidDates && (
            <Message
              severity="error"
              text="Khoảng ngày chưa hợp lệ. Ngày bắt đầu phải trước hoặc bằng ngày kết thúc."
              className="mt-3 w-full"
            />
          )}
          <Button
            className="mt-5 w-full"
            onClick={() => setMobileFilter(false)}
          >
            Xem kết quả
          </Button>
        </DialogContent>
      </Dialog>
      <Card>
        <CardContent className="p-5">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <CalendarDays size={22} className="text-primary" />
            Lịch hẹn của tôi
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Theo dõi lịch tư vấn, xem bệnh án và tham gia cuộc gọi với bệnh
            nhân.
          </p>
        </CardContent>
      </Card>
      <TabMenu
        aria-label="Nhóm lịch hẹn"
        className="[&_.p-tabmenu-nav]:flex-wrap"
        activeIndex={TABS.findIndex((t) => t.key === activeTab)}
        model={TABS.map((t) => ({
          label: `${t.label} (${available ? tabFilter(appointments, t.key).length : "—"})`,
        }))}
        onTabChange={(e) =>
          update((next) => { next.set("tab", TABS[e.index].key); next.delete("status"); })
        }
      />
      <Card>
        {noShow && <NoShowDialog key={`${identity}:${noShow.id}`} name={noShow.patient_name || 'Bệnh nhân'} scheduledAt={noShow.scheduled_at}
          onClose={() => setNoShow(null)} onConfirm={async reason => { await markNoShow.mutateAsync({id:noShow.id, reason}); }} />}
        <CardContent className="space-y-4 p-4">
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
            <Input
              ref={searchRef}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Tìm lịch hẹn"
              placeholder="Bệnh nhân, số điện thoại, lý do, mã lịch…"
              className="min-w-0"
            />
            </div>
            <Button
              variant="outline"
              className="shrink-0 md:hidden"
              aria-label="Mở bộ lọc"
              onClick={() => setMobileFilter(true)}
            >
              <SlidersHorizontal size={18} />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Làm mới"
              disabled={query.isFetching || invalidDates}
              onClick={() => void query.refetch()}
            >
              <RefreshCw
                size={18}
                className={query.isFetching ? "animate-spin" : ""}
              />
            </Button>
          </div>
          {!mobileFilter && <div className="hidden md:block">{filters}</div>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm text-muted-foreground">
              {available
                ? `${filtered.length} lịch hẹn`
                : query.isLoading
                  ? "Đang tải lịch hẹn…"
                  : "Chưa có dữ liệu để thống kê"}
            </p>
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clear}>
                <X size={14} />
                Xóa bộ lọc
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
      {invalidDates ? (
        <Message
          severity="error"
          text="Khoảng ngày chưa hợp lệ. Ngày bắt đầu phải trước hoặc bằng ngày kết thúc."
          className="w-full"
        />
      ) : query.isLoading ? (
        <div aria-label="Đang tải lịch hẹn" aria-busy>
          {Array.from({ length: 4 }, (_, i) => (
            <SkeletonCard key={i} className="mb-3" />
          ))}
        </div>
      ) : query.isError ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <Message
              severity="error"
              text="Không thể tải dữ liệu lịch hẹn. Vui lòng thử lại."
            />
            <Button variant="outline" onClick={() => void query.refetch()}>
              Thử lại
            </Button>
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <p>
              {activeTab === "upcoming"
                ? "Không có lịch hẹn nào sắp tới."
                : activeTab === "completed"
                  ? "Chưa có lịch hẹn nào đã hoàn thành."
                  : "Không có lịch hẹn phù hợp."}
            </p>
            {hasFilters && (
              <Button variant="ghost" className="mt-3" onClick={clear}>
                Xóa bộ lọc
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {query.data?.value.some((a) => a.metadata_sync_pending) && (
            <Message
              severity="warn"
              text="Một số tên hoặc thông tin ảnh chưa cập nhật được từ dentAI. Vui lòng làm mới sau."
              className="w-full"
            />
          )}
          {groups.map((group) => (
            <section
              key={group.date}
              className="space-y-3"
              aria-label={`Lịch ngày ${group.label}`}
            >
              <h2 className="text-sm font-semibold text-muted-foreground">
                {group.label}
              </h2>
              {group.appointments.map((a) => (
                <DoctorAppointmentCard
                  key={a.id}
                  appointment={a}
                  onMarkNoShow={() => setNoShow(a)}
                  onChangeRequest={() => openChange(a.id)}
                  onViewDetail={(id) => setOverlay({ kind: "detail", id })}
                  onViewRecord={(id) => setOverlay({ kind: "record", id })}
                  onViewTranscript={(id) =>
                    setOverlay({ kind: "transcript", id })
                  }
                />
              ))}
            </section>
          ))}
          <Paginator
            first={(safePage - 1) * PAGE_SIZE}
            rows={PAGE_SIZE}
            totalRecords={filtered.length}
            onPageChange={(e) =>
              setParams((prev) => {
                const next = new URLSearchParams(prev);
                next.set("page", String(e.page + 1));
                return next;
              })
            }
          />
        </>
      )}
    </div>
  );
}
