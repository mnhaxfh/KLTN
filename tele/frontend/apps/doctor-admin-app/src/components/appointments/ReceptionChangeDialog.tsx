import { captureTeleSessionOwner } from "@app/api-client";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createAppointmentApi,
  createAppointmentChangeApi,
  refreshAppointmentViews,
  useAuthStore,
} from "@app/api-client";
import type {
  ChangeKind,
  ChangeProposal,
  ChangeRequest,
} from "@app/api-client";
import {
  Badge,
  Button,
  Calendar,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Input,
  Message,
  SkeletonCard,
  Textarea,
  formatVietnamDateTime,
  useUI,
} from "@app/ui";
import { api } from "../../api";
import {
  appointmentDateInput,
  fromDateInput,
  toDateInput,
} from "../../lib/dateInput";
import {
  buildChangePayload,
  changeError,
  CHANGE_KINDS,
  CHANGE_STATUS,
  EVENT_LABELS,
  PROPOSAL_STATUS,
} from "../../lib/appointmentChange";
import {
  canHandleRequest,
  phoneDecisionValid,
  proposalCanDecide,
  adjustmentChoices,
  type AdjustmentMode,
} from "../../lib/receptionChange";

const appointments = createAppointmentApi(api),
  changes = createAppointmentChangeApi(api);
type Operation = {
  label: string;
  execute: () => Promise<unknown>;
  done?: (result: unknown) => void;
};

export function ReceptionChangeDialog({
  appointmentId,
  requestId: initialRequest,
  onClose,
}: {
  appointmentId: string;
  requestId?: string;
  onClose: () => void;
}) {
  const { identity, notify, confirm } = useUI(),
    cache = useQueryClient();
  const actor = useAuthStore((s) => s.user?.id ?? "");
  const alive = useRef(true),
    fence = useRef(false),
    pending = useRef<Operation | null>(null);
  const [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [error, setError] = useState("");
  const [selected, setSelected] = useState(initialRequest ?? "");
  const [kind, setKind] = useState<ChangeKind>("doctor_change"),
    [reason, setReason] = useState("");
  const [note, setNote] = useState(""),
    [publicText, setPublicText] = useState("");
  const [mode, setMode] = useState<AdjustmentMode>("doctor"),
    [date, setDate] = useState(""),
    [doctor, setDoctor] = useState(""),
    [time, setTime] = useState("");
  const [phone, setPhone] = useState(""),
    [contacted, setContacted] = useState(false),
    [phoneNote, setPhoneNote] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [, setTick] = useState(0);
  useEffect(() => {
    alive.current = true;
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, []);
  const aQuery = useQuery({
    queryKey: ["appointment", identity, appointmentId],
    queryFn: ({ signal }) => appointments.getById(appointmentId, signal),
    refetchInterval: busy || uncertain ? false : 15_000,
  });
  const list = useQuery({
    queryKey: ["appointment-change-requests", identity, appointmentId],
    queryFn: ({ signal }) => changes.list(appointmentId, signal),
    enabled: Boolean(aQuery.data) && !aQuery.isError,
    refetchInterval: busy || uncertain ? false : 15_000,
  });
  const selectedRequest =
    list.data?.items.find((r) => r.id === selected) ??
    list.data?.items.find(
      (r) => r.is_current && ["open", "in_progress"].includes(r.status),
    ) ??
    list.data?.items[0];
  const requestId = selectedRequest?.id;
  const detail = useQuery({
    queryKey: ["appointment-change-request", identity, requestId],
    queryFn: ({ signal }) => changes.detail(requestId!, signal),
    enabled: Boolean(requestId) && !aQuery.isError && !list.isError,
    refetchInterval: busy || uncertain ? false : 15_000,
  });
  const props = useQuery({
    queryKey: ["appointment-change-proposals", identity, requestId],
    queryFn: ({ signal }) => changes.proposals(requestId!, signal),
    enabled: Boolean(requestId) && !aQuery.isError && !list.isError,
    refetchInterval: busy || uncertain ? false : 15_000,
  });
  const a = aQuery.data,
    r = detail.data?.request;
  const failed =
    aQuery.isError ||
    list.isError ||
    (Boolean(requestId) && (detail.isError || props.isError));
  const loading =
    aQuery.isPending ||
    list.isPending ||
    (Boolean(requestId) && (detail.isPending || props.isPending));
  const ready =
    !failed && !loading && Boolean(a) && (!requestId || r?.id === requestId);
  const owned = Boolean(r && canHandleRequest(r, actor));
  const active = Boolean(
    r?.is_current && ["open", "in_progress"].includes(r.status),
  );
  const locked = busy || uncertain || !ready;
  const day =
    mode === "doctor" && a ? appointmentDateInput(a.scheduled_at) : date;
  const options = useQuery({
    queryKey: [
      "appointment-change-options",
      identity,
      appointmentId,
      day,
      a?.schedule_revision,
    ],
    queryFn: ({ signal }) => changes.options(appointmentId, day, signal),
    enabled: ready && owned && Boolean(day) && a?.status === "confirmed",
    refetchInterval: busy || uncertain ? false : 15_000,
  });
  const choices = adjustmentChoices(options.data?.options ?? [], mode, a?.scheduled_at ?? "", a?.doctor_id ?? "");
  const doctors = [
    ...new Map(
      choices.map((o) => [
        o.doctor_id,
        { value: o.doctor_id, label: o.doctor_name },
      ]),
    ).values(),
  ];
  // Chỉ mặc định bác sĩ hiện tại; không tự thay bằng bác sĩ khác khi hết chỗ.
  const selectedDoctor = doctor
    ? doctors.some(d => d.value === doctor) ? doctor : ""
    : mode === "time" && doctors.some(d => d.value === a?.doctor_id) ? a!.doctor_id! : "";
  const doctorChoices = choices.filter(o => o.doctor_id === selectedDoctor);
  const choice = doctorChoices.find(o => mode === "doctor" || Date.parse(o.scheduled_at) === Date.parse(time));
  const proposal = props.data?.[0];
  useEffect(() => {
    // Lời xác nhận cuộc gọi chỉ dành cho đúng phương án đã trao đổi.
    // Không mang sang bản mới do lễ tân khác thay thế trong lúc đang xem.
    setPhone("");
    setContacted(false);
    setPhoneNote("");
  }, [requestId, proposal?.id]);
  // Giờ tương đối máy chủ: không dùng đồng hồ lịch của máy người dùng để mở quyền.
  const anchor = useRef({ data: proposal, time: performance.now() });
  if (anchor.current.data !== proposal)
    anchor.current = { data: proposal, time: performance.now() };
  const serverNow = proposal
    ? Date.parse(proposal.server_time) + performance.now() - anchor.current.time
    : NaN;
  const canDecide = Boolean(
    proposal && active && proposalCanDecide(proposal, serverNow),
  );
  const fresh =
    aQuery.isFetching ||
    list.isFetching ||
    detail.isFetching ||
    props.isFetching;
  async function reload() {
    refreshAppointmentViews(cache);
    await Promise.all([
      aQuery.refetch(),
      list.refetch(),
      ...(requestId ? [detail.refetch(), props.refetch()] : []),
      ...(ready && owned && day && a?.status === "confirmed" ? [options.refetch()] : []),
    ]);
  }
  function owns(sessionOwner: ReturnType<typeof captureTeleSessionOwner>) {
    const s = useAuthStore.getState();
    return (
      alive.current &&
      s.user?.id === actor &&
      s.user?.role === "receptionist" &&
      captureTeleSessionOwner() === sessionOwner
    );
  }
  async function run(operation?: Operation, message?: string) {
    if (fence.current || (!operation && !pending.current)) return;
    fence.current = true;
    setBusy(true);
    const sessionOwner = captureTeleSessionOwner(),
      op = pending.current ?? operation!;
    try {
      if (
        !pending.current &&
        message &&
        !(await confirm({ header: op.label, message, acceptLabel: "Xác nhận" }))
      )
        return;
      if (!owns(sessionOwner)) return;
      pending.current = op;
      setError("");
      const result = await op.execute();
      if (!owns(sessionOwner)) return;
      pending.current = null;
      setUncertain(false);
      op.done?.(result);
      notify({ severity: "success", summary: op.label });
      await reload();
    } catch (cause) {
      if (!owns(sessionOwner)) return;
      const e = changeError(cause);
      setError(e.message);
      setUncertain(e.uncertain);
      if (!e.uncertain) {
        pending.current = null;
        if (e.status === 409) {
          setDoctor("");
          setTime("");
        }
        await reload();
      }
    } finally {
      fence.current = false;
      if (alive.current) {
        if (pending.current && !owns(sessionOwner)) setUncertain(true);
        setBusy(false);
      }
    }
  }
  function propose() {
    if (
      !r ||
      !choice ||
      options.isFetching ||
      options.isError ||
      options.data?.schedule_revision !== a?.schedule_revision
    )
      return;
    const key = crypto.randomUUID(),
      payload = {
        expected_request_version: r.version,
        doctor_id: choice.doctor_id,
        scheduled_at: choice.scheduled_at,
        patient_message: publicText.trim(),
      };
    void run(
      {
        label: "Đã gửi phương án",
        execute: () => changes.propose(r.id, payload, key),
        done: () => {
          setPublicText("");
          setDoctor("");
          setTime("");
        },
      },
      "Gửi phương án này cho bệnh nhân? Phương án mới thay thế bản đang chờ, chưa sửa lịch chính thức và chưa giữ chỗ.",
    );
  }
  function decide(p: ChangeProposal, approved: boolean) {
    if (!phoneDecisionValid(a?.patient_phone, phone, contacted, phoneNote))
      return;
    const key = crypto.randomUUID(),
      payload = {
        expected_proposal_version: p.version,
        choice: approved ? ("approved" as const) : ("rejected" as const),
        contacted_patient: true as const,
        contact_phone: phone.trim(),
        note_internal: phoneNote.trim(),
      };
    void run(
      {
        label: approved
          ? "Đã ghi nhận đồng ý qua điện thoại"
          : "Đã ghi nhận từ chối qua điện thoại",
        execute: () => changes.phoneDecision(p.id, payload, key),
        done: () => {
          setPhone("");
          setPhoneNote("");
          setContacted(false);
        },
      },
      approved
        ? "Bạn đã trao đổi và bệnh nhân đồng ý đúng bác sĩ, ngày giờ của phương án này? Xác nhận sẽ áp dụng lịch nếu vẫn đủ điều kiện."
        : "Ghi nhận bệnh nhân từ chối sau cuộc trao đổi điện thoại? Lịch chính thức được giữ nguyên.",
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy && !uncertain) onClose();
      }}
    >
      <DialogContent
        className="max-w-3xl [&_button]:min-h-11 [&_button]:min-w-11"
        closeOnEscape={!busy && !uncertain}
        dismissableMask={!busy && !uncertain}
        hideClose={busy || uncertain}
      >
        <DialogHeader>
          <DialogTitle>Xử lý điều chỉnh lịch hẹn</DialogTitle>
          <DialogDescription>
            Gửi phương án và ghi nhận quyết định; lịch chính thức giữ nguyên
            trong thời gian chờ.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Message severity="error" text={error} className="mb-3 w-full" />
        )}
        {uncertain && (
          <section className="mb-4 space-y-2">
            <Message
              severity="warn"
              text="Chưa biết kết quả thao tác. Nội dung đã khóa; thử lại sẽ dùng cùng nội dung và khóa để tránh xử lý trùng."
            />
            <Button loading={busy} onClick={() => void run()}>
              Thử lại thao tác vừa gửi
            </Button>
          </section>
        )}
        {failed ? (
          <section className="space-y-3">
            <Message
              severity="error"
              text="Không tải được dữ liệu hoặc quyền truy cập đã thay đổi. Nội dung cũ được ẩn."
            />
            <Button onClick={() => void reload()} disabled={busy}>
              Tải lại dữ liệu
            </Button>
          </section>
        ) : loading ? (
          <SkeletonCard />
        ) : (
          ready &&
          a && (
            <div className="space-y-5">
              <section
                aria-label="Lịch chính thức"
                className="rounded-[var(--radius)] bg-muted p-4 space-y-1"
              >
                <h3 className="font-semibold">
                  {a.patient_name || "Bệnh nhân"} ·{" "}
                  {a.doctor_name || "Chưa phân công"}
                </h3>
                <p>
                  {formatVietnamDateTime(a.scheduled_at)} · {a.duration_minutes}{" "}
                  phút · phiên bản {a.schedule_revision}
                </p>
                <p className="text-sm">
                  Điện thoại hồ sơ: {a.patient_phone || "Chưa có số liên hệ"}
                </p>
                {a.patient_phone && (
                  <a
                    className="text-primary underline"
                    href={`tel:${a.patient_phone}`}
                  >
                    Gọi bệnh nhân
                  </a>
                )}
                <p className="text-xs break-words">{a.reason}</p>
              </section>
              <Button
                variant="outline"
                loading={fresh}
                disabled={busy}
                onClick={() => void reload()}
              >
                Làm mới tiến độ
              </Button>
              {list.data && list.data.items.length > 0 && (
                <div className="space-y-1">
                  <label htmlFor="reception-change-history">
                    Yêu cầu của lịch này
                  </label>
                  <Dropdown
                    dropdownIcon={<ChevronDown size={18} />}
                    inputId="reception-change-history"
                    className="w-full"
                    value={requestId}
                    disabled={locked}
                    onChange={(e) => {
                      setSelected(e.value);
                      setDoctor("");
                      setTime("");
                      setNote("");
                      setPublicText("");
                      setContacted(false);
                      setPhoneNote("");
                    }}
                    options={list.data.items.map((q) => ({
                      value: q.id,
                      label: `${CHANGE_KINDS.find((k) => k.value === q.kind)?.label} · ${CHANGE_STATUS[q.status]} · ${formatVietnamDateTime(q.created_at)}`,
                    }))}
                  />
                </div>
              )}
              {r && (
                <section className="space-y-3" aria-label="Nội dung yêu cầu">
                  <div className="flex flex-wrap gap-2">
                    <Badge>{CHANGE_STATUS[r.status]}</Badge>
                    {r.is_urgent && (
                      <Badge variant="warning">Ưu tiên liên hệ</Badge>
                    )}
                  </div>
                  <h3 className="font-semibold">
                    {CHANGE_KINDS.find((k) => k.value === r.kind)?.label}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Lý do nội bộ — không tự gửi cho bệnh nhân
                  </p>
                  <p className="whitespace-pre-wrap break-words">
                    {r.reason_internal}
                  </p>
                  {r.status === "superseded" && (
                    <Message
                      severity="warn"
                      text="Yêu cầu thuộc phiên bản lịch cũ, không thể tiếp tục áp dụng."
                    />
                  )}
                  {active && !owned && (
                    <Message
                      severity="warn"
                      text="Yêu cầu đang do lễ tân khác xử lý. Bạn vẫn có thể ghi nhận cuộc trao đổi điện thoại về phương án đang chờ."
                    />
                  )}
                  {owned && r.status === "open" && (
                    <Button
                      disabled={locked || fresh}
                      onClick={() =>
                        void run({
                          label: "Đã tiếp nhận yêu cầu",
                          execute: () => changes.receive(r.id, r.version),
                        })
                      }
                    >
                      Tiếp nhận yêu cầu
                    </Button>
                  )}
                  {owned && (
                    <details>
                      <summary className="cursor-pointer min-h-11 py-3">
                        Từ chối yêu cầu điều chỉnh
                      </summary>
                      <div className="space-y-2">
                        <label htmlFor="reception-reject-note">
                          Lý do từ chối nội bộ
                        </label>
                        <Textarea
                          id="reception-reject-note"
                          className="w-full"
                          rows={2}
                          maxLength={1000}
                          value={note}
                          disabled={locked}
                          onChange={(e) => setNote(e.target.value)}
                        />
                        <Button
                          variant="outline"
                          disabled={locked || fresh || !note.trim()}
                          onClick={() => {
                            const payload = {
                              expected_request_version: r.version,
                              note_internal: note.trim(),
                            };
                            void run(
                              {
                                label: "Đã từ chối yêu cầu",
                                execute: () => changes.reject(r.id, payload),
                                done: () => setNote(""),
                              },
                              "Đóng yêu cầu này? Phương án đang chờ sẽ bị thu hồi; lịch chính thức giữ nguyên.",
                            );
                          }}
                        >
                          Từ chối yêu cầu
                        </Button>
                      </div>
                    </details>
                  )}
                  <details>
                    <summary className="cursor-pointer min-h-11 py-3">
                      Lịch sử xử lý
                    </summary>
                    <ol className="space-y-2 text-sm">
                      {detail.data?.history?.map((e) => (
                        <li
                          key={e.version}
                          className="border-l border-border pl-3"
                        >
                          <p>
                            {EVENT_LABELS[e.action] ?? "Cập nhật yêu cầu"} ·{" "}
                            {formatVietnamDateTime(e.created_at)}
                          </p>
                          {e.note_internal && (
                            <p className="whitespace-pre-wrap break-words text-muted-foreground">
                              {e.note_internal}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  </details>
                </section>
              )}
              {proposal && (
                <section
                  className="space-y-3 rounded-[var(--radius)] border border-border p-4"
                  aria-label="Phương án hiện có"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="font-semibold">
                      Phương án #{proposal.version}
                    </h3>
                    <Badge>
                      {
                        PROPOSAL_STATUS[
                          proposal.status === "awaiting_patient" && !canDecide
                            ? "expired"
                            : proposal.status
                        ]
                      }
                    </Badge>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Trước điều chỉnh
                      </p>
                      <p>{proposal.original_doctor_name}</p>
                      <p>
                        {formatVietnamDateTime(proposal.original_scheduled_at)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Đề xuất</p>
                      <p>{proposal.doctor_name}</p>
                      <p>{formatVietnamDateTime(proposal.scheduled_at)}</p>
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap break-words">
                    {proposal.patient_message}
                  </p>
                  <p className="font-medium">
                    Hạn xác nhận phương án:{" "}
                    {formatVietnamDateTime(proposal.expires_at)}
                  </p>
                  {proposal.decision && (
                    <Message
                      severity="info"
                      text={`${proposal.decision.choice === "approved" ? "Đã đồng ý" : "Đã từ chối"} · ${proposal.decision.on_behalf ? `${proposal.decision.actor_name} ghi nhận qua điện thoại` : "Bệnh nhân thao tác trên hệ thống"} · ${formatVietnamDateTime(proposal.decision.created_at)}`}
                    />
                  )}
                  {owned && proposal.status === "awaiting_patient" && (
                    <Button
                      variant="outline"
                      disabled={locked || fresh}
                      onClick={() => {
                        const key = crypto.randomUUID();
                        void run(
                          {
                            label: "Đã thu hồi phương án",
                            execute: () =>
                              changes.withdrawProposal(
                                proposal.id,
                                proposal.version,
                                key,
                              ),
                          },
                          "Thu hồi phương án này? Không ai có thể xác nhận bản đã thu hồi.",
                        );
                      }}
                    >
                      Thu hồi phương án
                    </Button>
                  )}
                  {canDecide && (
                    <section
                      className="space-y-3 border-t border-border pt-3"
                      aria-label="Ghi nhận quyết định qua điện thoại"
                    >
                      <h4 className="font-semibold">
                        Ghi nhận quyết định qua điện thoại
                      </h4>
                      {!a.patient_phone && (
                        <Message
                          severity="warn"
                          text="Hồ sơ chưa có số liên hệ. Cần bổ sung/đồng bộ số điện thoại của bệnh nhân trước; không thể xác nhận hộ bằng số tự nhập."
                        />
                      )}
                      <div>
                        <label htmlFor="reception-contact-phone">
                          Số điện thoại đã gọi (phải khớp hồ sơ)
                        </label>
                        <Input
                          id="reception-contact-phone"
                          className="w-full"
                          maxLength={20}
                          value={phone}
                          disabled={locked || !a.patient_phone}
                          onChange={(e) => setPhone(e.target.value)}
                        />
                      </div>
                      <div className="flex gap-2 items-start">
                        <Checkbox
                          inputId="reception-contacted"
                          checked={contacted}
                          disabled={locked || !a.patient_phone}
                          onChange={(e) => setContacted(Boolean(e.checked))}
                        />
                        <label htmlFor="reception-contacted">
                          Tôi đã thực sự trao đổi với bệnh nhân về đúng bác sĩ,
                          ngày giờ của phương án này.
                        </label>
                      </div>
                      <div>
                        <label htmlFor="reception-phone-note">
                          Ghi chú cuộc trao đổi (nội bộ)
                        </label>
                        <Textarea
                          id="reception-phone-note"
                          className="w-full"
                          rows={2}
                          maxLength={1000}
                          value={phoneNote}
                          disabled={locked || !a.patient_phone}
                          onChange={(e) => setPhoneNote(e.target.value)}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Không liên lạc được không phải là đồng ý. Hai cách xác
                        nhận dùng cùng hạn máy chủ.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          disabled={
                            locked ||
                            fresh ||
                            !phoneDecisionValid(
                              a.patient_phone,
                              phone,
                              contacted,
                              phoneNote,
                            )
                          }
                          onClick={() => decide(proposal, true)}
                        >
                          Xác nhận thay bệnh nhân
                        </Button>
                        <Button
                          variant="outline"
                          disabled={
                            locked ||
                            fresh ||
                            !phoneDecisionValid(
                              a.patient_phone,
                              phone,
                              contacted,
                              phoneNote,
                            )
                          }
                          onClick={() => decide(proposal, false)}
                        >
                          Ghi nhận bệnh nhân từ chối
                        </Button>
                      </div>
                    </section>
                  )}
                  {props.data && props.data.length > 1 && (
                    <details>
                      <summary className="min-h-11 cursor-pointer py-3">
                        Các phương án trước
                      </summary>
                      {props.data.slice(1).map((p) => (
                        <p key={p.id} className="py-2 text-sm">
                          #{p.version} · {PROPOSAL_STATUS[p.status]} ·{" "}
                          {p.doctor_name} ·{" "}
                          {formatVietnamDateTime(p.scheduled_at)}
                        </p>
                      ))}
                    </details>
                  )}
                </section>
              )}
              {owned && a.status === "confirmed" && (
                <section
                  className="space-y-3 border-t border-border pt-4"
                  aria-label="Gửi phương án mới"
                >
                  <h3 className="font-semibold">
                    {proposal?.status === "awaiting_patient"
                      ? "Thay thế bằng phương án mới"
                      : "Gửi phương án cho bệnh nhân"}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Đổi bác sĩ cùng giờ: trước 30 phút. Đổi giờ: trước 60 phút
                    theo cả giờ cũ và mới. Gửi phương án chưa giữ chỗ; xác nhận
                    sẽ kiểm tra lại.
                  </p>
                  <label htmlFor="reception-proposal-mode">
                    Cách điều chỉnh
                  </label>
                  <Dropdown
                    dropdownIcon={<ChevronDown size={18} />}
                    inputId="reception-proposal-mode"
                    className="w-full"
                    value={mode}
                    disabled={locked}
                    options={[
                      { value: "doctor", label: "Đổi bác sĩ, giữ nguyên giờ" },
                      { value: "time", label: "Đổi giờ, chọn bác sĩ cụ thể" },
                    ]}
                    onChange={(e) => {
                      setMode(e.value);
                      setDate(appointmentDateInput(a.scheduled_at));
                      setDoctor("");
                      setTime("");
                    }}
                  />
                  {mode === "time" && (
                    <div>
                      <label htmlFor="reception-proposal-date">
                        Ngày đề xuất
                      </label>
                      <Calendar
                        icon={<CalendarDays size={18} />}
                        prevIcon={<ChevronLeft size={18} />}
                        nextIcon={<ChevronRight size={18} />}
                        inputId="reception-proposal-date"
                        className="w-full"
                        dateFormat="dd/mm/yy"
                        showIcon
                        value={fromDateInput(date)}
                        disabled={locked}
                        onChange={(e) => {
                          setDate(toDateInput(e.value as Date | null));
                          setDoctor("");
                          setTime("");
                        }}
                      />
                    </div>
                  )}
                  {mode === "doctor" && <p className="rounded-lg bg-muted p-3 text-sm" role="status">
                    Giữ nguyên: {formatVietnamDateTime(a.scheduled_at)} · {a.duration_minutes} phút.
                  </p>}
                  {mode === "time" && !options.isFetching && !options.isError && !choices.some(o => o.doctor_id === a.doctor_id) && <Message severity="info"
                    text="Bác sĩ hiện tại không có giờ trống phù hợp trong ngày này. Bạn có thể chọn bác sĩ khác hoặc đổi ngày." />}
                  {options.isError ? (
                    <div className="space-y-2">
                      <Message
                        severity="error"
                        text="Không tải được phương án còn phù hợp. Lịch có thể vừa thay đổi."
                      />
                      <Button
                        variant="outline"
                        disabled={locked}
                        onClick={() => void options.refetch()}
                      >
                        Tải lại phương án trống
                      </Button>
                    </div>
                  ) : options.isFetching ? (
                    <p role="status">Đang kiểm tra lịch trực và giờ trống…</p>
                  ) : day && choices.length === 0 ? (
                    <Message
                      severity="warn"
                      text={mode === "doctor" ? "Không có bác sĩ thay thế còn trống đúng giờ hiện tại. Bạn có thể chuyển sang đổi giờ." : "Không có giờ mới phù hợp với lịch trực, thời lượng và hạn xác nhận trong ngày đã chọn."}
                    />
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="min-w-0">
                        <label htmlFor="reception-proposal-doctor">
                          Bác sĩ đề xuất
                        </label>
                        <Dropdown
                          dropdownIcon={<ChevronDown size={18} />}
                          inputId="reception-proposal-doctor"
                          className="w-full"
                          placeholder="Chọn bác sĩ"
                          value={selectedDoctor}
                          disabled={locked || !day}
                          options={doctors}
                          onChange={(e) => {
                            setDoctor(e.value);
                            setTime("");
                          }}
                        />
                      </div>
                      {mode === "time" && <div className="min-w-0">
                        <label htmlFor="reception-proposal-time">
                          Giờ đề xuất
                        </label>
                        <Dropdown
                          dropdownIcon={<ChevronDown size={18} />}
                          inputId="reception-proposal-time"
                          className="w-full"
                          placeholder="Chọn giờ"
                          value={choice?.scheduled_at ?? ""}
                          disabled={locked || !selectedDoctor}
                          options={doctorChoices
                            .map((o) => ({
                              value: o.scheduled_at,
                              label: formatVietnamDateTime(o.scheduled_at),
                            }))}
                          onChange={(e) => setTime(e.value)}
                        />
                      </div>}
                    </div>
                  )}
                  {choice && (
                    <div className="space-y-2 rounded-lg border border-border p-3 text-sm" aria-label="Tóm tắt phương án">
                    <p>Hiện tại: {a.doctor_name || "Bác sĩ đang phụ trách"} · {formatVietnamDateTime(a.scheduled_at)}</p>
                    <p>Đề xuất: {choice.doctor_name} · {formatVietnamDateTime(choice.scheduled_at)}</p>
                    <p className="text-primary">
                      Hạn xác nhận dự kiến từ máy chủ:{" "}
                      {formatVietnamDateTime(choice.expires_at)}
                    </p>
                    </div>
                  )}
                  <div>
                    <label htmlFor="reception-patient-message">
                      Nội dung gửi bệnh nhân (không dùng lý do nội bộ)
                    </label>
                    <Textarea
                      id="reception-patient-message"
                      className="w-full"
                      rows={3}
                      maxLength={500}
                      value={publicText}
                      disabled={locked}
                      onChange={(e) => setPublicText(e.target.value)}
                    />
                  </div>
                  <Button
                    disabled={
                      locked ||
                      fresh ||
                      options.isFetching ||
                      options.isError ||
                      !choice ||
                      !publicText.trim()
                    }
                    onClick={propose}
                  >
                    Gửi phương án cho bệnh nhân
                  </Button>
                </section>
              )}
              {!active && a.status === "confirmed" && (
                <form
                  className="space-y-3 border-t border-border pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!reason.trim()) return;
                    const key = crypto.randomUUID(),
                      payload = buildChangePayload(a, kind, reason, "", false);
                    void run({
                      label: "Đã mở yêu cầu điều chỉnh",
                      execute: () => changes.create(a.id, payload, key),
                      done: (result) => {
                        setSelected((result as ChangeRequest).id);
                        setReason("");
                      },
                    });
                  }}
                >
                  <h3 className="font-semibold">Lễ tân chủ động điều chỉnh</h3>
                  <label htmlFor="reception-change-kind">Loại yêu cầu</label>
                  <Dropdown
                    dropdownIcon={<ChevronDown size={18} />}
                    inputId="reception-change-kind"
                    className="w-full"
                    value={kind}
                    disabled={locked}
                    options={CHANGE_KINDS}
                    onChange={(e) => setKind(e.value)}
                  />
                  <div>
                    <label htmlFor="reception-create-reason">
                      Lý do nội bộ
                    </label>
                    <Textarea
                      id="reception-create-reason"
                      className="w-full"
                      rows={2}
                      maxLength={1000}
                      value={reason}
                      disabled={locked}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={locked || fresh || !reason.trim()}
                  >
                    Mở yêu cầu điều chỉnh
                  </Button>
                </form>
              )}
              {a.status === "confirmed" && (
                <details className="border-t border-border pt-3">
                  <summary className="min-h-11 cursor-pointer py-3 text-danger">
                    Hủy do cơ sở không thể tiếp nhận
                  </summary>
                  <div className="space-y-3">
                    <p className="text-sm">
                      Thao tác hủy chính thức, thông báo bệnh nhân và bác sĩ;
                      không ghi thành vắng mặt. Không cần đợi bệnh nhân đồng ý,
                      không được dùng khi đã có nội dung khám/gọi.
                    </p>
                    <label htmlFor="reception-provider-reason">
                      Lý do hủy sẽ thông báo cho bệnh nhân
                    </label>
                    <Textarea
                      id="reception-provider-reason"
                      rows={2}
                      className="w-full"
                      value={cancelReason}
                      maxLength={500}
                      disabled={locked}
                      onChange={(e) => setCancelReason(e.target.value)}
                    />
                    <Button
                      variant="danger"
                      disabled={locked || fresh || !cancelReason.trim()}
                      onClick={() => {
                        const key = crypto.randomUUID(),
                          payload = {
                            expected_schedule_revision: a.schedule_revision!,
                            reason: cancelReason.trim(),
                          };
                        void run(
                          {
                            label: "Đã hủy lịch do cơ sở",
                            execute: () =>
                              changes.providerCancel(a.id, payload, key),
                            done: () => setCancelReason(""),
                          },
                          "Hủy chính thức lịch khám này do cơ sở không thể tiếp nhận? Mọi phương án đang chờ sẽ kết thúc.",
                        );
                      }}
                    >
                      Hủy lịch do cơ sở
                    </Button>
                  </div>
                </details>
              )}
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  disabled={busy || uncertain}
                  onClick={onClose}
                >
                  Đóng
                </Button>
              </div>
            </div>
          )
        )}
      </DialogContent>
    </Dialog>
  );
}
