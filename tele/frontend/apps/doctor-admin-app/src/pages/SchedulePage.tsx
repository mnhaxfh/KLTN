import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  CalendarDays,
  RefreshCw,
  Clock,
  Trash2,
  Button,
  Card,
  CardContent,
  Message,
  Badge,
  Skeleton,
  formatVietnamTime,
  useUI,
} from "@app/ui";
import { api } from "../api";
import { createScheduleApi } from "@app/api-client";
import {
  appointmentDateInput,
  fromDateInput,
  toDateInput,
} from "../lib/dateInput";

const scheduleApi = createScheduleApi(api);
interface Workday {
  id: string;
  work_date: string;
  start_time: string;
  end_time: string;
}
interface Slot {
  id: string;
  start_time: string;
  status: "AVAILABLE" | "BLOCKED" | "BOOKED" | "RESERVED";
}
const STATUS = {
  AVAILABLE: { label: "Trống", variant: "success" },
  BLOCKED: { label: "Tạm khóa", variant: "muted" },
  BOOKED: { label: "Đã đặt", variant: "primary" },
  RESERVED: { label: "Đang giữ chỗ", variant: "warning" },
} as const;
type Action = {
  kind: "register" | "unregister" | "block" | "unblock";
  id: string;
  date: string;
  identity: string;
};
function errorMessage(reason: unknown) {
  const detail = (reason as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail;
  return typeof detail === "string"
    ? detail
    : "Không thực hiện được thao tác. Vui lòng thử lại.";
}
export default function SchedulePage() {
  const queryClient = useQueryClient();
  const { identity, confirm, notify } = useUI();
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const pending = useRef(false);
  const today = appointmentDateInput(new Date().toISOString());
  const [month, setMonth] = useState(
    () => fromDateInput(`${today.slice(0, 7)}-01`)!,
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [error, setError] = useState("");
  const year = month.getFullYear(),
    index = month.getMonth();
  const fromDate = toDateInput(new Date(year, index, 1)),
    toDate = toDateInput(new Date(year, index + 1, 0));
  const workdays = useQuery<Workday[]>({
    queryKey: ["schedule", identity, "me", fromDate, toDate],
    queryFn: () => scheduleApi.listMyWorkdays(fromDate, toDate),
  });
  const days = new Map(
    (workdays.data ?? []).map((day) => [day.work_date, day]),
  );
  const selectedDay = selectedDate ? days.get(selectedDate) : undefined;
  const scheduleReady =
    !workdays.isFetching && !workdays.isError && !!workdays.data;
  const slots = useQuery<Slot[]>({
    queryKey: ["slots", identity, selectedDate],
    queryFn: () => scheduleApi.getSlots(selectedDate!),
    enabled: Boolean(selectedDay && scheduleReady),
  });
  const action = useMutation({
    mutationFn: async (operation: Action) => {
      if (operation.kind === "register")
        return scheduleApi.registerWorkday(operation.date);
      if (operation.kind === "unregister")
        return scheduleApi.unregisterWorkday(operation.id);
      if (operation.kind === "block")
        return scheduleApi.blockSlot(operation.id);
      return scheduleApi.unblockSlot(operation.id);
    },
    onSuccess: async (_, operation) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["schedule", operation.identity],
        }),
        queryClient.invalidateQueries({
          queryKey: ["slots", operation.identity, operation.date],
        }),
      ]);
      if (currentIdentity.current !== operation.identity) return;
      setError("");
      const detail = {
        register: "Đã đăng ký ngày làm việc.",
        unregister: "Đã bỏ đăng ký ngày làm việc.",
        block: "Đã tạm khóa khung giờ.",
        unblock: "Đã mở lại khung giờ.",
      }[operation.kind];
      notify({ severity: "success", summary: detail });
    },
    onError: (reason, operation) => {
      if (currentIdentity.current === operation.identity)
        setError(errorMessage(reason));
    },
  });
  const busy = action.isPending;
  async function run(kind: Action["kind"], id: string) {
    if (
      pending.current ||
      !selectedDate ||
      !scheduleReady ||
      selectedDate < today
    )
      return;
    if (
      (kind === "block" || kind === "unblock") &&
      (slots.isFetching || slots.isError)
    )
      return;
    pending.current = true;
    const owner = identity,
      date = selectedDate;
    try {
      if (
        kind === "unregister" &&
        !(await confirm({
          message:
            "Bỏ đăng ký ngày làm việc này? Các khung giờ trống của ngày sẽ được xóa.",
          header: "Bỏ đăng ký ngày",
          acceptLabel: "Bỏ đăng ký",
          rejectLabel: "Giữ lịch",
        }))
      )
        return;
      if (owner !== currentIdentity.current) return;
      await action.mutateAsync({ kind, id, date, identity: owner });
    } catch {
      /* Lỗi đã giữ cạnh thao tác để thử lại. */
    } finally {
      pending.current = false;
    }
  }
  const selected = fromDateInput(selectedDate ?? "");
  return (
    <div className="space-y-5 [&_button]:min-h-11">
      <Card>
        <CardContent className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-xl font-semibold">
                <CalendarDays size={22} className="text-primary" />
                Lịch làm việc của tôi
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Theo dõi ngày trực, đăng ký ngày làm việc và quản lý khung giờ
                tư vấn của bạn.
              </p>
            </div>
            <Button
              variant="outline"
              disabled={workdays.isFetching || busy}
              onClick={() => {
                void workdays.refetch();
                if (selectedDay) void slots.refetch();
              }}
            >
              <RefreshCw size={16} />
              Làm mới
            </Button>
          </div>
          {error && (
            <Message severity="error" text={error} className="mt-4 w-full" />
          )}
        </CardContent>
      </Card>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardContent className="p-3 sm:p-5">
            <h2 className="mb-2 text-base font-semibold">Lịch tháng</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              {workdays.isFetching
                ? "Đang tải lịch"
                : workdays.isError
                  ? "Chưa tải được lịch"
                  : `${days.size} ngày đã đăng ký`}{" "}
              · GMT+7
            </p>
            {workdays.isError && (
              <div className="mb-3 space-y-2">
                <Message
                  severity="error"
                  text="Không tải được lịch làm việc. Chưa thể chỉnh sửa."
                />
                <Button
                  variant="outline"
                  onClick={() => void workdays.refetch()}
                >
                  Thử lại
                </Button>
              </div>
            )}
            <Calendar
              inline
              aria-label="Lịch làm việc theo tháng"
              value={selected}
              viewDate={month}
              showOtherMonths={false}
              selectOtherMonths={false}
              disabled={busy || !scheduleReady}
              onViewDateChange={(e) => {
                if (busy) return;
                setMonth(
                  new Date(e.value.getFullYear(), e.value.getMonth(), 1),
                );
                setSelectedDate(null);
                setError("");
              }}
              onChange={(e) => {
                if (!e.value || !scheduleReady || busy) return;
                const key = toDateInput(e.value);
                if (key < today && !days.has(key)) return;
                setSelectedDate(key);
                setError("");
              }}
              dateTemplate={(date) => {
                const key = toDateInput(
                    new Date(date.year, date.month, date.day),
                  ),
                  registered = days.has(key);
                return (
                  <span
                    className="flex min-h-8 flex-col items-center justify-center gap-1"
                    aria-label={`${registered ? "Đã đăng ký" : "Chưa đăng ký"} ngày ${date.day}/${date.month + 1}/${date.year}`}
                  >
                    <span>{date.day}</span>
                    {registered && (
                      <span
                        aria-hidden
                        className="size-1.5 rounded-full bg-primary"
                      />
                    )}
                  </span>
                );
              }}
              className="w-full [&_.p-datepicker]:w-full [&_.p-datepicker]:p-0 [&_.p-datepicker-calendar_td]:p-0 [&_.p-datepicker-calendar_td>span]:size-11"
            />
            <p className="mt-4 text-xs leading-5 text-muted-foreground">
              Dấu chấm là ngày đã đăng ký. Chọn một ngày để xem hoặc đăng ký
              lịch; ngày đã qua chỉ được xem.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Clock size={18} className="text-primary" />
              Khung giờ tư vấn
            </h2>
            {!selectedDate ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Chọn một ngày trên lịch.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                <h3 className="text-sm font-semibold">
                  {selected?.toLocaleDateString("vi-VN", {
                    weekday: "long",
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                  })}
                </h3>
                {!scheduleReady ? (
                  <Message
                    severity="info"
                    text="Cần tải đầy đủ lịch làm việc trước khi chỉnh sửa."
                  />
                ) : !selectedDay ? (
                  <>
                    <p className="text-sm text-muted-foreground">
                      {selectedDate < today
                        ? "Ngày này chưa có lịch đăng ký."
                        : "Bạn chưa đăng ký làm việc vào ngày này."}
                    </p>
                    <Button
                      disabled={busy || selectedDate < today}
                      loading={busy}
                      onClick={() => void run("register", selectedDate)}
                    >
                      Đăng ký ngày làm việc
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      disabled={busy || selectedDate < today}
                      onClick={() => void run("unregister", selectedDay.id)}
                    >
                      <Trash2 size={15} />
                      Bỏ đăng ký ngày
                    </Button>
                    <p className="text-xs leading-5 text-muted-foreground">
                      {selectedDate < today
                        ? "Ngày đã qua: chỉ xem lịch."
                        : "Chọn khung giờ trống để tạm khóa; chọn khung giờ tạm khóa để mở lại. Khung giờ đã đặt hoặc đang giữ chỗ không được chỉnh sửa."}
                    </p>
                    {slots.isFetching ? (
                      <div
                        aria-busy
                        aria-label="Đang tải khung giờ"
                        className="grid grid-cols-2 gap-2"
                      >
                        {Array.from({ length: 6 }, (_, i) => (
                          <Skeleton key={i} className="h-16" />
                        ))}
                      </div>
                    ) : slots.isError ? (
                      <div className="space-y-2">
                        <Message
                          severity="error"
                          text="Không tải được khung giờ."
                        />
                        <Button
                          variant="outline"
                          onClick={() => void slots.refetch()}
                        >
                          Thử lại
                        </Button>
                      </div>
                    ) : !slots.data?.length ? (
                      <p className="text-sm text-muted-foreground">
                        Chưa có khung giờ trong ngày này.
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {slots.data.map((slot) => {
                          const state = STATUS[slot.status],
                            canToggle =
                              selectedDate >= today &&
                              ["AVAILABLE", "BLOCKED"].includes(slot.status);
                          return (
                            <Button
                              key={slot.id}
                              variant="outline"
                              disabled={!canToggle || busy}
                              onClick={() =>
                                void run(
                                  slot.status === "AVAILABLE"
                                    ? "block"
                                    : "unblock",
                                  slot.id,
                                )
                              }
                              aria-label={`${formatVietnamTime(slot.start_time)} - ${state.label}`}
                              className="h-auto flex-col gap-1 p-3"
                            >
                              <span>{formatVietnamTime(slot.start_time)}</span>
                              <Badge variant={state.variant}>
                                {state.label}
                              </Badge>
                            </Button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
