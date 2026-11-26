import { captureTeleSessionOwner } from "@app/api-client";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  ChevronDown,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Message,
  RefreshCw,
  Stethoscope,
  Textarea,
  formatVietnamDateTime,
  useUI,
} from "@app/ui";
import {
  createAppointmentApi,
  useAuthStore,
  type AppointmentOut,
  type DoctorReassignmentOptions,
} from "@app/api-client";
import { api } from "../api";

const appointmentApi = createAppointmentApi(api);
type TimedOptions = DoctorReassignmentOptions & { requestStartedAt: number };
type Recovery = {
  kind: "conflict" | "uncertain";
  attemptedDoctorId: string;
  revision: number;
};

function errorMessage(error: unknown, fallback: string) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail;
  return typeof detail === "string" ? detail : fallback;
}

function remainingMilliseconds(options: TimedOptions | undefined) {
  if (!options) return 0;
  // Tính cả thời gian chờ phản hồi để mạng chậm không kéo dài hạn của máy chủ.
  // Chỉ dùng đồng hồ tăng dần, không dùng giờ hiện tại trên thiết bị.
  const serverNow =
    Date.parse(options.server_time) +
    Math.max(0, performance.now() - options.requestStartedAt);
  const remaining = Date.parse(options.change_deadline) - serverNow;
  return Number.isFinite(remaining) ? Math.max(0, remaining) : 0;
}

export function DoctorReassignmentDialog({
  appointment,
  onClose,
}: {
  appointment: AppointmentOut;
  onClose: () => void;
}) {
  const { identity, notify } = useUI();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const owner = useRef({
    identity,
    userId: user?.id,
    role: user?.role,
    sessionOwner: captureTeleSessionOwner(),
  });
  const mounted = useRef(true);
  const pending = useRef(false);
  const recoveryAbort = useRef<AbortController | null>(null);
  const [currentAppointment, setCurrentAppointment] = useState(appointment);
  const [selection, setSelection] = useState<{
    doctorId: string;
    revision: number;
  } | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [, tick] = useState(0);
  const isCurrentOwner = () => {
    const auth = useAuthStore.getState();
    return (
      mounted.current &&
      identity === owner.current.identity &&
      auth.isAuthenticated &&
      auth.user?.id === owner.current.userId &&
      auth.user?.role === "receptionist" &&
      owner.current.role === "receptionist" &&
      captureTeleSessionOwner() === owner.current.sessionOwner
    );
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      recoveryAbort.current?.abort();
    };
  }, []);

  const optionsQuery = useQuery({
    queryKey: ["appointment-doctor-options", identity, appointment.id],
    queryFn: async ({ signal }): Promise<TimedOptions> => {
      if (!isCurrentOwner())
        throw new DOMException("Phiên đăng nhập đã thay đổi", "AbortError");
      const requestStartedAt = performance.now();
      const result = await appointmentApi.getDoctorOptions(
        appointment.id,
        signal,
      );
      if (!isCurrentOwner())
        throw new DOMException("Phiên đăng nhập đã thay đổi", "AbortError");
      return { ...result, requestStartedAt };
    },
    enabled: user?.role === "receptionist" && !saving && !checking && !recovery,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 30_000,
    retry: false,
  });
  const options =
    optionsQuery.data?.appointment_id === appointment.id
      ? optionsQuery.data
      : undefined;
  const revisionValid = Boolean(
    options &&
    Number.isInteger(options.schedule_revision) &&
    options.schedule_revision >= 0,
  );
  const doctors = (options?.doctors ?? []).filter(
    (doctor) => doctor.doctor_id !== options?.current_doctor_id,
  );
  const selectedDoctor = doctors.find(
    (doctor) =>
      doctor.doctor_id === selection?.doctorId &&
      selection.revision === options?.schedule_revision,
  );
  const optionsVersion = options
    ? `${options.schedule_revision}:${options.current_doctor_id}:${options.scheduled_at}:${options.duration_minutes}`
    : "";
  const previousVersion = useRef("");
  useEffect(() => {
    if (
      previousVersion.current &&
      optionsVersion &&
      previousVersion.current !== optionsVersion
    )
      setSelection(null);
    if (optionsVersion) previousVersion.current = optionsVersion;
  }, [optionsVersion]);
  useEffect(() => {
    if (selection && options && !optionsQuery.isFetching && !selectedDoctor)
      setSelection(null);
  }, [selection, options, optionsQuery.isFetching, selectedDoctor]);

  useEffect(() => {
    const timer = window.setInterval(() => tick((value) => value + 1), 1000);
    const remaining = remainingMilliseconds(options);
    const deadline =
      remaining > 0
        ? window.setTimeout(
            () => tick((value) => value + 1),
            Math.min(remaining, 2_147_483_647),
          )
        : undefined;
    return () => {
      window.clearInterval(timer);
      if (deadline !== undefined) window.clearTimeout(deadline);
    };
  }, [options]);

  const remaining = remainingMilliseconds(options);
  const seconds = Math.ceil(remaining / 1000);
  const countdown = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const busy = saving || checking;
  const ready = Boolean(
    options &&
    !optionsQuery.isFetching &&
    !optionsQuery.isError &&
    revisionValid &&
    options.can_change &&
    remaining > 0 &&
    !recovery &&
    !busy &&
    isCurrentOwner(),
  );
  const trimmedReason = reason.trim();
  const validReason = trimmedReason.length >= 1 && trimmedReason.length <= 500;
  const currentDoctorName =
    options?.current_doctor_name ||
    (!options || options.current_doctor_id === currentAppointment.doctor_id
      ? currentAppointment.doctor_name || "Tên bác sĩ đang được cập nhật"
      : "Tên bác sĩ đang được cập nhật");

  function invalidateRelated() {
    return Promise.all(
      [
        ["appointments"],
        ["appointment", appointment.id, identity],
        ["doctor", "dashboard"],
        ["patient", "dashboard"],
        ["available-times"],
        ["available-doctors"],
        ["available-dates"],
        ["booking-dates"],
        ["booking-doctors"],
        ["booking-slots"],
        ["slots"],
        ["schedule-overview"],
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  }

  async function readCurrentState(attempt: Recovery) {
    if (!isCurrentOwner()) return;
    recoveryAbort.current?.abort();
    const controller = new AbortController();
    recoveryAbort.current = controller;
    const [latest, refreshed] = await Promise.all([
      appointmentApi.getById(appointment.id, controller.signal),
      optionsQuery.refetch({ cancelRefetch: true, throwOnError: true }),
    ]);
    if (!isCurrentOwner() || controller.signal.aborted) return;
    const freshOptions = refreshed.data;
    if (
      !freshOptions ||
      latest.id !== appointment.id ||
      freshOptions.appointment_id !== appointment.id ||
      freshOptions.current_doctor_id !== latest.doctor_id ||
      Date.parse(freshOptions.scheduled_at) !==
        Date.parse(latest.scheduled_at) ||
      freshOptions.duration_minutes !== latest.duration_minutes ||
      (typeof latest.schedule_revision === "number" &&
        latest.schedule_revision !== freshOptions.schedule_revision)
    ) {
      throw new Error(
        "Lịch hẹn vừa thay đổi trong lúc kiểm tra. Vui lòng kiểm tra lại.",
      );
    }
    setCurrentAppointment(latest);
    setSelection(null);
    setRecovery(null);
    setError("");
    setNotice(
      attempt.kind === "uncertain" &&
        latest.doctor_id === attempt.attemptedDoctorId &&
        freshOptions.schedule_revision > attempt.revision
        ? `Đã kiểm tra: bác sĩ phụ trách hiện tại là ${latest.doctor_name || "bác sĩ đã chọn"}.`
        : "Đã tải trạng thái hiện tại. Vui lòng chọn lại bác sĩ và kiểm tra trước khi xác nhận.",
    );
  }

  async function checkCurrentState() {
    if (pending.current || !recovery || !isCurrentOwner()) return;
    pending.current = true;
    setChecking(true);
    try {
      await readCurrentState(recovery);
      if (isCurrentOwner()) void invalidateRelated();
    } catch (failure) {
      if (isCurrentOwner())
        setError(
          errorMessage(
            failure,
            "Chưa kiểm tra được trạng thái lịch hẹn. Vui lòng thử lại.",
          ),
        );
    } finally {
      pending.current = false;
      if (isCurrentOwner()) setChecking(false);
    }
  }

  async function submit() {
    if (
      pending.current ||
      !ready ||
      !options ||
      !selectedDoctor ||
      !validReason ||
      remainingMilliseconds(options) <= 0 ||
      !isCurrentOwner()
    )
      return;
    pending.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    const attempt: Recovery = {
      kind: "uncertain",
      attemptedDoctorId: selectedDoctor.doctor_id,
      revision: options.schedule_revision,
    };
    try {
      await appointmentApi.changeDoctor(appointment.id, {
        doctor_id: selectedDoctor.doctor_id,
        expected_schedule_revision: options.schedule_revision,
        reason: trimmedReason,
      });
      if (!isCurrentOwner()) return;
      void invalidateRelated();
      notify({ severity: "success", summary: "Đã đổi bác sĩ phụ trách" });
      onClose();
    } catch (failure) {
      if (!isCurrentOwner()) return;
      const status = (failure as { response?: { status?: number } }).response
        ?.status;
      setSelection(null);
      if (status === 409) {
        const conflict: Recovery = { ...attempt, kind: "conflict" };
        setRecovery(conflict);
        setError(
          errorMessage(
            failure,
            "Lịch hẹn vừa thay đổi. Vui lòng chọn lại bác sĩ.",
          ),
        );
        void invalidateRelated();
        try {
          await readCurrentState(conflict);
        } catch {
          if (isCurrentOwner())
            setError(
              "Lịch hẹn vừa thay đổi. Chưa tải được trạng thái mới; vui lòng kiểm tra lại.",
            );
        }
      } else if (status === undefined || status >= 500 || status === 408) {
        setRecovery(attempt);
        setError(
          "Chưa rõ kết quả đổi bác sĩ do mất phản hồi. Kiểm tra trạng thái hiện tại trước khi chọn và gửi lại.",
        );
      } else {
        setError(
          errorMessage(
            failure,
            "Không thể đổi bác sĩ. Vui lòng kiểm tra lại lịch hẹn.",
          ),
        );
        void optionsQuery.refetch();
      }
    } finally {
      pending.current = false;
      if (isCurrentOwner()) setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending.current) onClose();
      }}
    >
      <DialogContent
        className="max-w-lg [&_button]:min-h-11 [&_button]:min-w-11"
        closeOnEscape={!busy}
        dismissableMask={!busy}
        hideClose={busy}
      >
        <DialogHeader>
          <DialogTitle>Đổi bác sĩ phụ trách</DialogTitle>
          <DialogDescription>
            Chọn bác sĩ tiếp nhận lịch hẹn đã xác nhận.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <dl className="space-y-2 rounded-xl border border-border p-4 text-sm">
            <div>
              <dt className="text-muted-foreground">Bệnh nhân</dt>
              <dd className="break-words font-medium">
                {currentAppointment.patient_name || "Bệnh nhân"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Bác sĩ hiện tại</dt>
              <dd className="break-words font-medium">{currentDoctorName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Giờ hẹn · thời lượng</dt>
              <dd className="font-medium">
                {formatVietnamDateTime(
                  options?.scheduled_at || currentAppointment.scheduled_at,
                )}{" "}
                ·{" "}
                {options?.duration_minutes ??
                  currentAppointment.duration_minutes}{" "}
                phút
              </dd>
            </div>
          </dl>
          <p className="text-sm text-muted-foreground">
            Đổi bác sĩ giữ nguyên mã lịch hẹn, giờ hẹn, thời lượng và trạng thái
            đã xác nhận. Chỉ thực hiện trước giờ hẹn ít nhất 30 phút.
          </p>
          {optionsQuery.isFetching && (
            <p role="status" className="text-sm text-muted-foreground">
              Đang kiểm tra bác sĩ có thể tiếp nhận…
            </p>
          )}
          {optionsQuery.isError && !recovery && (
            <div className="space-y-2">
              <Message
                severity="error"
                text={errorMessage(
                  optionsQuery.error,
                  "Không tải được danh sách bác sĩ có thể tiếp nhận.",
                )}
              />
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setSelection(null);
                  void optionsQuery.refetch();
                }}
              >
                <RefreshCw size={18} />
                Thử lại
              </Button>
            </div>
          )}
          {options &&
            !optionsQuery.isFetching &&
            !optionsQuery.isError &&
            !recovery &&
            (!options.can_change ? (
              <Message
                severity="warn"
                text={
                  options.block_reason || "Lịch hẹn hiện không thể đổi bác sĩ."
                }
              />
            ) : remaining <= 0 ? (
              <Message
                severity="warn"
                text="Đã qua hạn đổi bác sĩ trước giờ hẹn 30 phút."
              />
            ) : !revisionValid ? (
              <Message
                severity="error"
                text="Chưa xác định được phiên bản lịch hẹn. Vui lòng làm mới danh sách bác sĩ."
              />
            ) : doctors.length === 0 ? (
              <Message
                severity="info"
                text="Không có bác sĩ khác đủ điều kiện tiếp nhận trọn thời lượng lịch hẹn này."
              />
            ) : (
              <p
                role="timer"
                aria-live="off"
                className="text-sm text-muted-foreground"
              >
                Thời gian còn lại để đổi bác sĩ:{" "}
                <span className="font-medium tabular-nums">{countdown}</span>
              </p>
            ))}
          {options && !recovery && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy || optionsQuery.isFetching}
              onClick={() => {
                setSelection(null);
                void optionsQuery.refetch();
              }}
            >
              <RefreshCw size={18} />
              Tải lại danh sách bác sĩ
            </Button>
          )}
          <div className="space-y-1">
            <label
              htmlFor="reassign-doctor"
              className="block text-sm font-medium"
            >
              Bác sĩ mới
            </label>
            <Dropdown
              inputId="reassign-doctor"
              aria-label="Bác sĩ mới"
              ariaLabel="Bác sĩ mới"
              dropdownIcon={<ChevronDown size={18} />}
              value={selectedDoctor?.doctor_id ?? null}
              options={doctors.map((doctor) => ({
                value: doctor.doctor_id,
                label: `${doctor.full_name}${doctor.specialty ? ` · ${doctor.specialty}` : ""}`,
              }))}
              onChange={(event) => {
                if (!ready || !options) return;
                setSelection(
                  event.value
                    ? {
                        doctorId: event.value,
                        revision: options.schedule_revision,
                      }
                    : null,
                );
                setNotice("");
              }}
              placeholder="Chọn bác sĩ tiếp nhận"
              emptyMessage="Không có bác sĩ đủ điều kiện tiếp nhận."
              disabled={!ready || doctors.length === 0}
              className="w-full"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="reassign-doctor-reason"
              className="block text-sm font-medium"
            >
              Lý do đổi bác sĩ <span className="text-danger">*</span>
            </label>
            <Textarea
              id="reassign-doctor-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={500}
              required
              disabled={busy}
              placeholder="Nhập lý do đổi bác sĩ"
            />
            <p className="text-xs text-muted-foreground">
              {trimmedReason.length}/500 ký tự, không tính khoảng trắng ở đầu và
              cuối.
            </p>
          </div>
          {notice && (
            <Message
              severity="info"
              text={notice}
              className="w-full justify-start"
            />
          )}
          {error && (
            <Message
              severity={recovery?.kind === "uncertain" ? "warn" : "error"}
              text={error}
              className="w-full justify-start"
            />
          )}
          {recovery && (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              loading={checking || saving}
              disabled={busy}
              onClick={() => void checkCurrentState()}
            >
              <RefreshCw size={18} />
              Kiểm tra trạng thái hiện tại
            </Button>
          )}
          {selectedDoctor && !recovery && (
            <p className="text-sm">
              Xác nhận chuyển lịch hẹn cho{" "}
              <strong>{selectedDoctor.full_name}</strong> vào đúng giờ hẹn trên.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (!pending.current) onClose();
              }}
            >
              Đóng
            </Button>
            <Button
              type="submit"
              loading={saving}
              disabled={busy || !ready || !selectedDoctor || !validReason}
            >
              <Stethoscope size={18} />
              Xác nhận đổi bác sĩ
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
