import { captureTeleSessionOwner } from "@app/api-client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BrainCircuit,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock3,
  RefreshCw,
  Stethoscope,
  Video,
  XCircle,
  Button,
  Input,
  Textarea,
  Card,
  CardContent,
  DataTable,
  Column,
  Paginator,
  Dropdown,
  TabMenu,
  Calendar,
  Tag,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Message,
  SkeletonCard,
  useUI,
  formatVietnamDateTime,
  formatVietnamTime,
  NoShowDialog,
  AppointmentAttendance,
  observeJoinWindow,
  useJoinWindowRefresh,
} from "@app/ui";
import {
  createAppointmentApi,
  createScheduleApi,
  useAuthStore,
  validAppointmentId,
  type AppointmentOut,
  type StatusUpdatePayload,
} from "@app/api-client";
import {
  fromDateInput,
  toDateInput,
  appointmentDateInput,
} from "../lib/dateInput";
import { api } from "../api";
import { ReceptionChangeDialog } from "../components/appointments/ReceptionChangeDialog";
import { ReceptionChangeQueue } from "../components/appointments/ReceptionChangeQueue";

const appointmentApi = createAppointmentApi(api),
  scheduleApi = createScheduleApi(api);
const STATUS = {
  pending: { label: "Chờ lễ tân xác nhận", severity: "warning" },
  confirmed: { label: "Đã xác nhận", severity: "success" },
  rescheduled: { label: "Đã đổi lịch", severity: "info" },
  completed: { label: "Đã hoàn thành", severity: "success" },
  cancelled: { label: "Đã hủy", severity: "danger" },
  no_show: { label: "Vắng mặt", severity: "secondary" },
} as const;
type DialogState = {
  type: "detail" | "cancel" | "reschedule" | "no_show";
  appointment: AppointmentOut;
} | null;
type AvailableTime = { start_time: string; open_count: number };
type ActionOwner = { userId?: string; role?: string; sessionOwner: ReturnType<typeof captureTeleSessionOwner> };
function actionOwner(): ActionOwner {
  const user = useAuthStore.getState().user;
  return {
    userId: user?.id,
    role: user?.role,
    sessionOwner: captureTeleSessionOwner(),
  };
}
const EMPTY: AppointmentOut[] = [];
function initialDate(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return toDateInput(date);
}
function StatusBadge({ status }: { status: string }) {
  const config = STATUS[status as keyof typeof STATUS];
  return (
    <Tag
      rounded
      value={config?.label ?? status}
      severity={config?.severity ?? "secondary"}
    />
  );
}
function DateField({
  label,
  id,
  value,
  onChange,
  minDate,
  disabled,
}: {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  minDate?: Date;
  disabled?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-sm text-muted-foreground">
        {label}
      </label>
      <Calendar
        inputId={id}
        aria-label={label}
        value={fromDateInput(value)}
        onChange={(event) => onChange(toDateInput(event.value as Date | null))}
        dateFormat="dd/mm/yy"
        showIcon
        icon={<CalendarDays size={18} />}
        prevIcon={<ChevronLeft size={18} />}
        nextIcon={<ChevronRight size={18} />}
        minDate={minDate}
        disabled={disabled}
        className="w-full"
        inputClassName="w-full min-w-0"
      />
    </div>
  );
}
function MetricCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number | null;
  icon: ReactNode;
}) {
  return (
    <Card>
      <CardContent>
        <div className="flex items-center justify-between gap-2">
          <span className="text-primary">{icon}</span>
          <span className="text-2xl font-semibold">{value ?? "—"}</span>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}
function errorDetail(error: any) {
  const detail = error?.response?.data?.detail;
  return typeof detail === "string" ? detail : "Không thể cập nhật lịch hẹn.";
}

export default function AppointmentRequestsPage() {
  const { identity } = useUI();
  return <AppointmentRequestsWorkspace key={identity} />;
}

function AppointmentRequestsWorkspace() {
  const queryClient = useQueryClient(),
    user = useAuthStore((state) => state.user);
  const { identity, notify, confirm } = useUI();
  const isReceptionist = user?.role === "receptionist";
  const [section, setSection] = useState(0);
  const [params, setParams] = useSearchParams();
  const changeParam = params.get('appointment_id'), requestParam = params.get('change_request_id');
  const changeDialog = validAppointmentId(changeParam) ? { appointmentId: changeParam,
    requestId: validAppointmentId(requestParam) ? requestParam : undefined } : null;
  function setChangeDialog(value: {appointmentId: string; requestId?: string} | null) {
    setParams(prev => { const next = new URLSearchParams(prev); next.delete('change_request_id');
      if (value) { next.set('appointment_id', value.appointmentId); if(value.requestId) next.set('change_request_id', value.requestId); }
      else next.delete('appointment_id'); return next;
    }, { replace: !value });
  }
  const [statusFilter, setStatusFilter] = useState("all"),
    [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState(
      isReceptionist ? "" : initialDate(-30),
    ),
    [toDate, setToDate] = useState(isReceptionist ? "" : initialDate(60));
  const [first, setFirst] = useState(0),
    [rows, setRows] = useState(10);
  const [dialog, setDialog] = useState<DialogState>(null),
    [cancelReason, setCancelReason] = useState("");
  const [rescheduleDate, setRescheduleDate] = useState(""),
    [rescheduleAt, setRescheduleAt] = useState(""),
    [actionError, setActionError] = useState("");
  const invalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);
  const fence = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function ownsAction(owner: ActionOwner) {
    const auth = useAuthStore.getState();
    return (
      mounted.current &&
      auth.isAuthenticated &&
      auth.user?.id === owner.userId &&
      auth.user?.role === owner.role &&
      captureTeleSessionOwner() === owner.sessionOwner
    );
  }
  useEffect(() => {
    setFirst(0);
  }, [statusFilter, search, fromDate, toDate]);
  useEffect(() => {
    setDialog(null);
    setActionError("");
    setCancelReason("");
    setRescheduleDate("");
    setRescheduleAt("");
    fence.current = false;
  }, [identity]);
  const appointmentsQuery = useQuery({
    queryKey: ["appointments", identity, statusFilter, fromDate, toDate],
    queryFn: ({ signal }) =>
      observeJoinWindow(() =>
        appointmentApi.list(
          {
        status: ["all", "overdue"].includes(statusFilter)
          ? undefined
          : statusFilter,
        from_date: fromDate || undefined,
        to_date: toDate || undefined,
          },
          signal,
        ),
      ),
    enabled: !invalidDateRange,
    refetchInterval: 30_000,
  });
  useJoinWindowRefresh(
    appointmentsQuery.data,
    appointmentsQuery.refetch,
    !invalidDateRange && !appointmentsQuery.isError,
  );
  const rescheduleTimesQuery = useQuery({
    queryKey: [
      "available-times",
      "receptionist-reschedule",
      identity,
      rescheduleDate,
    ],
    queryFn: () =>
      scheduleApi.getAvailableTimes(rescheduleDate) as Promise<AvailableTime[]>,
    enabled:
      isReceptionist &&
      dialog?.type === "reschedule" &&
      Boolean(rescheduleDate),
  });
  const updateStatus = useMutation({
    mutationFn: ({
      id,
      payload,
      owner,
    }: {
      id: string;
      payload: StatusUpdatePayload;
      owner: ActionOwner;
    }) => {
      if (!ownsAction(owner))
        throw new DOMException("Phiên đăng nhập đã thay đổi", "AbortError");
      return appointmentApi.updateStatus(id, payload);
    },
    onSuccess: (_, operation) => {
      if (!ownsAction(operation.owner)) return;
      setDialog(null);
      setCancelReason("");
      setRescheduleDate("");
      setRescheduleAt("");
      setActionError("");
      notify({ severity: "success", summary: "Đã cập nhật lịch hẹn" });
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["doctor", "dashboard"] });
    },
    onError: (error: any, operation) => {
      if (!ownsAction(operation.owner)) return;
      const message = errorDetail(error);
      setActionError(message);
      notify({
        severity: "error",
        summary: "Chưa cập nhật được lịch hẹn",
        detail: message,
      });
    },
  });
  const appointments = invalidDateRange
    ? EMPTY
    : (appointmentsQuery.data?.value ?? EMPTY);
  const filtered = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase("vi");
    const candidates =
      statusFilter === "overdue"
        ? appointments.filter(
            (item) =>
              (item.is_overdue && !item.can_join) || item.overdue_unconfirmed,
          )
        : appointments;
    return keyword
      ? candidates.filter((item) =>
          [item.patient_name, item.doctor_name, item.reason, item.id].some(
            (value) =>
              String(value ?? "")
                .toLocaleLowerCase("vi")
                .includes(keyword),
          ),
        )
      : candidates;
  }, [appointments, search, statusFilter]);
  const metrics = useMemo(
    () => ({
      total: appointments.length,
      pending: appointments.filter((item) =>
        ["pending", "rescheduled"].includes(item.status),
      ).length,
      confirmed: appointments.filter((item) => item.status === "confirmed")
        .length,
      upcoming: appointments.filter(
        (item) =>
          item.status === "confirmed" &&
          new Date(item.scheduled_at) >= new Date(),
      ).length,
      completed: appointments.filter((item) => item.status === "completed")
        .length,
    }),
    [appointments],
  );
  const displayedFirst = filtered.length
    ? Math.min(first, Math.floor((filtered.length - 1) / rows) * rows)
    : 0;
  const ready =
    !invalidDateRange &&
    !appointmentsQuery.isLoading &&
    !appointmentsQuery.isError;
  async function runStatus(
    appointment: AppointmentOut,
    payload: StatusUpdatePayload,
    ask = false,
  ) {
    if (fence.current || updateStatus.isPending) return;
    fence.current = true;
    const owner = actionOwner();
    try {
      if (
        ask &&
        !(await confirm({
          header:
            payload.status === "no_show"
              ? "Đánh dấu vắng mặt"
              : "Xác nhận lịch hẹn",
          message: `${appointment.patient_name || "Bệnh nhân"} · ${formatVietnamDateTime(appointment.scheduled_at)}`,
          acceptLabel: "Xác nhận",
        }))
      )
        return;
      if (!ownsAction(owner)) return;
      setActionError("");
      await updateStatus.mutateAsync({ id: appointment.id, payload, owner });
    } catch {
      /* Lỗi đã được hiển thị trong onError. */
    } finally {
      fence.current = false;
    }
  }
  function openDialog(
    type: NonNullable<DialogState>["type"],
    appointment: AppointmentOut,
  ) {
    if (updateStatus.isPending) return;
    setActionError("");
    setCancelReason("");
    setRescheduleAt("");
    setRescheduleDate(appointmentDateInput(appointment.scheduled_at));
    setDialog({ type, appointment });
  }
  function actions(appointment: AppointmentOut) {
    const waiting = ["pending", "rescheduled"].includes(appointment.status),
      editable = ["pending", "confirmed", "rescheduled", "no_show"].includes(
        appointment.status,
      );
    return (
      <div className="flex flex-wrap items-center gap-2">
        {isReceptionist && waiting && !appointment.overdue_unconfirmed && (
          <Button
            type="button"
            variant="soft"
            disabled={updateStatus.isPending}
            onClick={() =>
              void runStatus(appointment, { status: "confirmed" }, true)
            }
          >
            <CheckCircle2 size={18} />
            Xác nhận
          </Button>
        )}
        {isReceptionist && editable && appointment.status !== "confirmed" && (
          <Button
            type="button"
            variant="outline"
            disabled={updateStatus.isPending}
            onClick={() => openDialog("reschedule", appointment)}
          >
            <CalendarClock size={18} />
            Đổi lịch
          </Button>
        )}
        {isReceptionist && appointment.status === "confirmed" && (
          <Button
            type="button"
            variant="outline"
            disabled={updateStatus.isPending}
            onClick={() => setChangeDialog({ appointmentId: appointment.id })}
          >
            <Stethoscope size={18} />
            Điều chỉnh / hủy
          </Button>
        )}
        {isReceptionist &&
          ["pending", "rescheduled", "no_show"].includes(
            appointment.status,
          ) && (
            <Button
              type="button"
              variant="danger"
              disabled={updateStatus.isPending}
              onClick={() => openDialog("cancel", appointment)}
            >
              <XCircle size={18} />
              Hủy
            </Button>
          )}
        {isReceptionist && appointment.can_mark_no_show && (
          <Button
            type="button"
            variant="outline"
            disabled={updateStatus.isPending}
            onClick={() => openDialog("no_show", appointment)}
          >
            Vắng mặt
          </Button>
        )}
        {!isReceptionist &&
          appointment.status === "confirmed" &&
          !appointment.can_join &&
          appointment.join_too_early && (
            <Button disabled>
              <Video size={18} /> Vào phòng khám
            </Button>
        )}
        {!isReceptionist &&
          appointment.status === "confirmed" &&
          appointment.can_join && (
            <Button asChild>
              <Link to={`/call/${appointment.id}`}>
                <Video size={18} />
                Vào phòng khám
              </Link>
            </Button>
          )}
        <Button
          type="button"
          variant="ghost"
          disabled={updateStatus.isPending}
          aria-label="Xem chi tiết"
          onClick={() => openDialog("detail", appointment)}
        >
          <ChevronRight size={18} />
          Chi tiết
        </Button>
      </div>
    );
  }
  const patient = (item: AppointmentOut) => (
    <div className="min-w-0">
      <p className="font-medium break-words">
        {item.patient_name || `Bệnh nhân ${item.patient_id.slice(0, 8)}`}
      </p>
      <p className="mt-1 text-xs text-muted-foreground break-words">
        {item.patient_phone || "Chưa cập nhật điện thoại"}
      </p>
    </div>
  );
  const consultation = (item: AppointmentOut) => (
    <div className="space-y-2">
      <p className="break-words">
        {item.reason || "Không có ghi chú triệu chứng."}
      </p>
      {item.has_ai_context && (
        <Tag
          value="Có kết quả AI"
          icon={<BrainCircuit size={16} />}
          className="bg-primary-soft text-primary"
        />
      )}
    </div>
  );
  return (
    <div className="space-y-6 [&_button]:min-h-11 [&_button]:min-w-11">
      <Card>
        <CardContent>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold">
                {isReceptionist
                  ? "Quản lý lịch tư vấn từ xa"
                  : "Lịch hẹn của tôi"}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Tiếp nhận yêu cầu, kiểm tra thông tin và bàn giao lịch đã xác
                nhận cho bác sĩ phụ trách.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => void appointmentsQuery.refetch()}
              loading={appointmentsQuery.isFetching}
              disabled={invalidDateRange}
            >
              <RefreshCw size={18} />
              Làm mới
            </Button>
          </div>
        </CardContent>
      </Card>
      <section
        aria-label="Thống kê lịch tư vấn"
        className="grid grid-cols-2 gap-4 lg:grid-cols-4"
      >
        <MetricCard
          icon={<CalendarDays size={20} />}
          label="Tổng lịch"
          value={ready ? metrics.total : null}
        />
        <MetricCard
          icon={<Clock3 size={20} />}
          label={isReceptionist ? "Chờ xử lý" : "Lịch sắp tới"}
          value={
            ready ? (isReceptionist ? metrics.pending : metrics.upcoming) : null
          }
        />
        <MetricCard
          icon={<CheckCircle2 size={20} />}
          label="Đã xác nhận"
          value={ready ? metrics.confirmed : null}
        />
        <MetricCard
          icon={<Stethoscope size={20} />}
          label="Hoàn thành"
          value={ready ? metrics.completed : null}
        />
      </section>
      {isReceptionist && (
        <TabMenu
          model={[
            { label: "Danh sách lịch hẹn" },
            { label: "Yêu cầu điều chỉnh" },
          ]}
          activeIndex={section}
          onTabChange={(e) => setSection(e.index)}
        />
      )}
      {isReceptionist && section === 1 ? (
        <ReceptionChangeQueue
          appointments={appointments}
          onOpen={(appointmentId, requestId) =>
            setChangeDialog({ appointmentId, requestId })
          }
        />
      ) : (
        <>
      <Card>
        <CardContent>
          <div className="grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_180px_170px_170px_auto]">
            <div className="space-y-1">
              <label
                htmlFor="reception-search"
                className="block text-sm text-muted-foreground"
              >
                Tìm lịch hẹn
              </label>
              <Input
                id="reception-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Bệnh nhân, bác sĩ, lý do hoặc mã lịch"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label
                htmlFor="reception-status"
                className="block text-sm text-muted-foreground"
              >
                Trạng thái
              </label>
              <Dropdown
                dropdownIcon={<ChevronDown size={18} />}
                inputId="reception-status"
                aria-label="Trạng thái"
                ariaLabel="Trạng thái"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.value)}
                options={[
                  { value: "all", label: "Mọi trạng thái" },
                  { value: "overdue", label: "Quá giờ cần xử lý" },
                  ...Object.entries(STATUS).map(([value, config]) => ({
                    value,
                    label: config.label,
                  })),
                ]}
                className="w-full"
              />
            </div>
            <DateField
              id="reception-from"
              label="Từ ngày"
              value={fromDate}
              onChange={setFromDate}
            />
            <DateField
              id="reception-to"
              label="Đến ngày"
              value={toDate}
              onChange={setToDate}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
                setFromDate("");
                setToDate("");
              }}
            >
              Xóa lọc
            </Button>
          </div>
        </CardContent>
      </Card>
      {invalidDateRange && (
        <Message
          severity="error"
          text="Từ ngày phải trước hoặc bằng đến ngày."
          className="w-full justify-start"
        />
      )}
      {actionError && !dialog && (
        <Message
          severity="error"
          text={actionError}
          className="w-full justify-start"
        />
      )}
      {!invalidDateRange && appointmentsQuery.isError && (
        <Card>
          <CardContent>
            <Message
              severity="error"
              text="Không tải được lịch hẹn. Vui lòng thử lại."
            />
            <Button
              type="button"
              variant="outline"
              className="mt-4"
              onClick={() => void appointmentsQuery.refetch()}
            >
              Thử lại
            </Button>
          </CardContent>
        </Card>
      )}
      {ready && appointments.some((item) => item.metadata_sync_pending) && (
        <Message
          severity="warn"
          text="Một số tên hoặc thông tin ảnh chưa cập nhật được từ dentAI. Vui lòng làm mới sau."
          className="w-full justify-start"
        />
      )}
      {!invalidDateRange && appointmentsQuery.isLoading && (
        <section
          role="status"
          aria-label="Đang tải lịch hẹn"
          className="space-y-4"
        >
          <SkeletonCard />
          <SkeletonCard />
        </section>
      )}
      {ready && (
        <Card>
          <CardContent>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                    <h2 className="text-base font-semibold">
                      Danh sách lịch hẹn
                    </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {filtered.length} lịch trong khoảng đã chọn
                </p>
              </div>
              <Tag value="GMT+7" severity="secondary" />
            </div>
            {/* API trả toàn bộ danh sách theo bộ lọc; phân trang tại client, không giả lập lazy/server. */}
            <div className="hidden lg:block">
              <DataTable
                value={filtered}
                dataKey="id"
                paginator
                first={displayedFirst}
                rows={rows}
                rowsPerPageOptions={[10, 20, 50]}
                onPage={(event) => {
                  setFirst(event.first);
                  setRows(event.rows);
                }}
                emptyMessage="Không có lịch phù hợp. Thử đổi bộ lọc."
                tableStyle={{ minWidth: "52rem" }}
              >
                <Column
                  header="STT"
                  body={(_row, options) => options.rowIndex + 1}
                  style={{ width: "4rem" }}
                />
                <Column
                  header="Thời gian"
                  body={(item: AppointmentOut) => (
                    <span className="whitespace-nowrap">
                      {formatVietnamDateTime(item.scheduled_at)}
                    </span>
                  )}
                />
                <Column header="Bệnh nhân" body={patient} />
                <Column
                  header="Bác sĩ"
                  body={(item: AppointmentOut) =>
                    item.doctor_name || "Đang phân công"
                  }
                />
                <Column header="Nội dung tư vấn" body={consultation} />
                <Column
                  header="Trạng thái"
                  body={(item: AppointmentOut) => (
                    <div className="space-y-2">
                      <StatusBadge status={item.status} />
                      {((item.is_overdue && !item.can_join) ||
                        item.overdue_unconfirmed) && (
                        <p className="text-sm text-warning">
                          Quá giờ cần xử lý
                        </p>
                      )}
                    </div>
                  )}
                />
                <Column header="Thao tác" body={actions} />
              </DataTable>
            </div>
            <div className="space-y-4 lg:hidden">
              {filtered.length === 0 ? (
                <p
                  role="status"
                  className="py-6 text-center text-muted-foreground"
                >
                  Không có lịch phù hợp. Thử đổi bộ lọc.
                </p>
              ) : (
                filtered
                  .slice(displayedFirst, displayedFirst + rows)
                  .map((item) => (
                    <article
                      key={item.id}
                      className="space-y-3 rounded-xl border border-border p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {patient(item)}
                        <StatusBadge status={item.status} />
                      </div>
                      <p className="text-sm">
                        {formatVietnamDateTime(item.scheduled_at)} · BS.{" "}
                        {item.doctor_name || "Đang phân công"}
                      </p>
                      {consultation(item)}
                      <AppointmentAttendance appointment={item} />
                      {actions(item)}
                    </article>
                  ))
              )}
              <Paginator
                first={displayedFirst}
                rows={rows}
                totalRecords={filtered.length}
                rowsPerPageOptions={[10, 20, 50]}
                onPageChange={(event) => {
                  setFirst(event.first);
                  setRows(event.rows);
                }}
              />
            </div>
          </CardContent>
        </Card>
      )}
        </>
      )}
      {changeParam && !changeDialog && <Message severity="warn" text="Mã lịch trong thông báo không hợp lệ." />}
      {isReceptionist && changeDialog && (
        <ReceptionChangeDialog
          key={`${identity}:${changeDialog.appointmentId}`}
          appointmentId={changeDialog.appointmentId}
          requestId={changeDialog.requestId}
          onClose={() => setChangeDialog(null)}
        />
      )}
      {dialog?.type === "detail" && (
        <DetailDialog
          appointment={dialog.appointment}
          isReceptionist={isReceptionist}
          onClose={() => setDialog(null)}
          onChangeDoctor={() => {
            setChangeDialog({ appointmentId: dialog.appointment.id });
            setDialog(null);
          }}
        />
      )}
      {dialog?.type === "no_show" && (
        <NoShowDialog
          key={`${identity}:${dialog.appointment.id}`}
          name={dialog.appointment.patient_name || "Bệnh nhân"}
          scheduledAt={dialog.appointment.scheduled_at}
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            await updateStatus.mutateAsync({
              id: dialog.appointment.id,
              payload: { status: "no_show", no_show_reason: reason },
              owner: actionOwner(),
            });
          }}
        />
      )}
      {dialog && dialog.type !== "detail" && dialog.type !== "no_show" && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open && !updateStatus.isPending) setDialog(null);
            }}
          >
            <DialogContent
              className="[&_button]:min-h-11 [&_button]:min-w-11"
              closeOnEscape={!updateStatus.isPending}
              dismissableMask={!updateStatus.isPending}
              hideClose={updateStatus.isPending}
            >
              <DialogHeader>
                <DialogTitle>
                  {dialog.type === "cancel" ? "Hủy lịch hẹn" : "Đổi lịch hẹn"}
                </DialogTitle>
                <DialogDescription>
                  {dialog.appointment.patient_name || "Bệnh nhân"} ·{" "}
                  {formatVietnamDateTime(dialog.appointment.scheduled_at)}
                </DialogDescription>
              </DialogHeader>
              {dialog.type === "cancel" ? (
                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (cancelReason.trim())
                      void runStatus(dialog.appointment, {
                        status: "cancelled",
                        cancel_reason: cancelReason.trim(),
                      });
                  }}
                >
                  <p className="text-sm text-muted-foreground">
                    Lịch sẽ bị hủy và khung giờ được mở lại.
                  </p>
                  <label
                    htmlFor="cancel-reason"
                    className="block text-sm font-medium"
                  >
                    Lý do hủy lịch
                  </label>
                  <Textarea
                    id="cancel-reason"
                    required
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    rows={3}
                    placeholder="Nhập lý do hủy lịch"
                    disabled={updateStatus.isPending}
                  />
                {actionError && <Message severity="error" text={actionError} />}
                  <Button
                    type="submit"
                    variant="danger"
                    className="w-full"
                    loading={updateStatus.isPending}
                    disabled={!cancelReason.trim()}
                  >
                    Xác nhận hủy lịch
                  </Button>
                </form>
              ) : (
                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (
                      rescheduleAt &&
                      !rescheduleTimesQuery.isError &&
                      !rescheduleTimesQuery.isFetching
                    )
                      void runStatus(dialog.appointment, {
                        status: "rescheduled",
                        scheduled_at: rescheduleAt,
                      });
                  }}
                >
                  <p className="text-sm text-muted-foreground">
                    Chỉ các khung giờ còn trống trong lịch làm việc của bác sĩ
                    được hiển thị.
                  </p>
                  <DateField
                    id="reschedule-date"
                    label="Ngày hẹn mới"
                    value={rescheduleDate}
                    onChange={(value) => {
                      setRescheduleDate(value);
                      setRescheduleAt("");
                    }}
                    minDate={fromDateInput(initialDate(0)) ?? undefined}
                    disabled={updateStatus.isPending}
                  />
                  {rescheduleTimesQuery.isFetching ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      Đang tải khung giờ trống…
                    </p>
                  ) : rescheduleTimesQuery.isError ? (
                    <div className="space-y-2">
                      <Message
                        severity="error"
                        text="Không tải được khung giờ trống."
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void rescheduleTimesQuery.refetch()}
                      >
                        Thử lại
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-1">
                    <label htmlFor="reschedule-time" className="block text-sm">
                        Khung giờ còn trống
                      </label>
                      <Dropdown
                        dropdownIcon={<ChevronDown size={18} />}
                        inputId="reschedule-time"
                        aria-label="Khung giờ còn trống"
                        ariaLabel="Khung giờ còn trống"
                        value={rescheduleAt || null}
                        onChange={(event) => setRescheduleAt(event.value ?? "")}
                        options={(rescheduleTimesQuery.data ?? [])
                          .filter((slot) => slot.open_count > 0)
                          .map((slot) => ({
                            value: slot.start_time,
                            label: formatVietnamTime(slot.start_time),
                          }))}
                        placeholder="Chọn khung giờ"
                        emptyMessage="Không có khung giờ trống trong ngày này."
                        disabled={updateStatus.isPending || !rescheduleDate}
                        className="w-full"
                      />
                    </div>
                  )}
                {actionError && <Message severity="error" text={actionError} />}
                  <Button
                    type="submit"
                    className="w-full"
                    loading={updateStatus.isPending}
                    disabled={
                      !rescheduleAt ||
                      rescheduleTimesQuery.isFetching ||
                      rescheduleTimesQuery.isError
                    }
                  >
                    Lưu giờ hẹn mới
                  </Button>
                </form>
              )}
            </DialogContent>
          </Dialog>
        )}
    </div>
  );
}
function DetailDialog({
  appointment,
  isReceptionist,
  onClose,
  onChangeDoctor,
}: {
  appointment: AppointmentOut;
  isReceptionist: boolean;
  onClose: () => void;
  onChangeDoctor: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-2xl [&_button]:min-h-11 [&_button]:min-w-11">
        <DialogHeader>
          <DialogTitle>Chi tiết lịch hẹn</DialogTitle>
          <DialogDescription>
            {appointment.patient_name || "Bệnh nhân"}
          </DialogDescription>
        </DialogHeader>
        <StatusBadge status={appointment.status} />
        <AppointmentAttendance appointment={appointment} />
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <DetailItem
            label="Thời gian"
            value={formatVietnamDateTime(appointment.scheduled_at)}
          />
          <DetailItem
            label="Thời lượng"
            value={`${appointment.duration_minutes} phút`}
          />
          <DetailItem
            label="Bác sĩ phụ trách"
            value={appointment.doctor_name || "Chưa phân công"}
          />
          <DetailItem
            label="Điện thoại bệnh nhân"
            value={appointment.patient_phone || "Chưa cập nhật"}
          />
        </div>
        <section className="mt-4 space-y-2 rounded-xl bg-muted p-4">
          <h3 className="text-sm font-medium">Lý do khám</h3>
          <p className="break-words text-sm">
            {appointment.reason || "Không có ghi chú."}
          </p>
        </section>
        {appointment.has_ai_context && (
          <section className="mt-4 space-y-2 rounded-xl bg-primary-soft p-4">
            <h3 className="flex items-center gap-2 text-sm font-medium text-primary">
              <BrainCircuit size={18} />
              Kết quả chẩn đoán AI đính kèm
            </h3>
            <p className="break-words text-sm">
              {appointment.ai_summary ||
                `Ca dentAI #${appointment.dental_case_id ?? "đã liên kết"}`}
            </p>
            <p className="text-xs text-muted-foreground">
              Kết quả AI hỗ trợ bác sĩ đánh giá, không thay thế chẩn đoán lâm
              sàng.
            </p>
          </section>
        )}
        {appointment.cancel_reason && (
          <Message
            severity="warn"
            text={`Lý do hủy: ${appointment.cancel_reason}`}
            className="mt-4 w-full"
          />
        )}
        <p className="mt-4 break-all text-xs text-muted-foreground">
          Mã lịch hẹn: {appointment.id}
        </p>
        {isReceptionist && appointment.status === "confirmed" && (
          <Button
            type="button"
            variant="outline"
            className="mt-4 w-full"
            onClick={onChangeDoctor}
          >
            <Stethoscope size={18} />
            Điều chỉnh / hủy
          </Button>
        )}
        {!isReceptionist &&
          appointment.status === "confirmed" &&
          !appointment.can_join &&
          appointment.join_too_early && (
            <Button className="mt-4 w-full" disabled>
              <Video size={18} /> Vào phòng tư vấn
            </Button>
        )}
        {!isReceptionist &&
          appointment.status === "confirmed" &&
          appointment.can_join && (
            <Button asChild className="mt-4 w-full">
              <Link to={`/call/${appointment.id}`}>
                <Video size={18} />
                Vào phòng tư vấn
              </Link>
            </Button>
          )}
      </DialogContent>
    </Dialog>
  );
}
function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-2 rounded-xl border border-border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="break-words text-sm font-medium">{value}</p>
    </div>
  );
}
