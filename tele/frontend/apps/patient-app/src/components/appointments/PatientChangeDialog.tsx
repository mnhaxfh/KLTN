import { captureTeleSessionOwner } from "@app/api-client";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createAppointmentApi,
  createAppointmentChangeApi,
  refreshAppointmentViews,
  useAuthStore,
} from "@app/api-client";
import type { ChangeProposal, PatientDecisionPayload } from "@app/api-client";
import {
  Badge,
  Button,
  ChevronDown,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Message,
  SkeletonCard,
  formatVietnamDateTime,
  useUI,
} from "@app/ui";
import { api } from "../../api";
import {
  canPatientDecide,
  patientDecisionError,
  PROPOSAL_LABELS,
  REQUEST_LABELS,
} from "../../lib/appointmentChange";

const appointments = createAppointmentApi(api),
  changes = createAppointmentChangeApi(api);
type Attempt = {
  proposalId: string;
  key: string;
  payload: PatientDecisionPayload;
};

function ProposalDetails({ proposal: p }: { proposal: ChangeProposal }) {
  return (
    <section
      className="space-y-3 rounded-[var(--radius)] border border-border p-4"
      aria-label={`Phương án số ${p.version}`}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">Trước điều chỉnh</p>
          <p className="font-medium">{p.original_doctor_name}</p>
          <p>{formatVietnamDateTime(p.original_scheduled_at)}</p>
        </div>
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">Phương án đề xuất</p>
          <p className="font-medium">{p.doctor_name}</p>
          <p>{formatVietnamDateTime(p.scheduled_at)}</p>
        </div>
      </div>
      <p className="text-sm">Thời lượng: {p.duration_minutes} phút</p>
      <p className="whitespace-pre-wrap break-words">{p.patient_message}</p>
      <p className="text-sm font-medium">
        Hạn xác nhận phương án: {formatVietnamDateTime(p.expires_at)}
      </p>
      {p.decision && (
        <div
          className="space-y-1 rounded-[var(--radius)] bg-muted p-3"
          aria-label="Biên nhận phản hồi"
        >
          <p className="font-medium">
            {p.decision.choice === "approved"
              ? "Đã ghi nhận đồng ý"
              : "Đã ghi nhận từ chối"}
          </p>
          <p className="text-sm">
            {p.decision.on_behalf
              ? `${p.decision.actor_name} ghi nhận thay bạn sau trao đổi qua điện thoại.`
              : "Bạn phản hồi trực tiếp trên hệ thống."}
          </p>
          <p className="text-sm">
            {formatVietnamDateTime(p.decision.created_at)}
          </p>
        </div>
      )}
    </section>
  );
}

export function PatientChangeDialog({
  appointmentId,
  onClose,
}: {
  appointmentId: string;
  onClose: () => void;
}) {
  const { identity, notify, confirm } = useUI(),
    cache = useQueryClient();
  const actorId = useAuthStore((s) => s.user?.id);
  const alive = useRef(true),
    fence = useRef(false),
    attempt = useRef<Attempt | null>(null);
  const [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [error, setError] = useState("");
  const [selectedRequest, setSelectedRequest] = useState(""),
    [selectedProposal, setSelectedProposal] = useState("");
  const [, tick] = useState(0);
  useEffect(() => {
    alive.current = true;
    const timer = setInterval(() => tick((t) => t + 1), 1000);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, []);
  const aQuery = useQuery({
    queryKey: ["appointment", identity, appointmentId],
    queryFn: ({ signal }) => appointments.getById(appointmentId, signal),
    refetchInterval: busy || uncertain ? false : 10_000,
  });
  const list = useQuery({
    queryKey: ["appointment-change-requests", identity, appointmentId],
    queryFn: ({ signal }) => changes.list(appointmentId, signal),
    enabled: Boolean(aQuery.data) && !aQuery.isError,
    refetchInterval: busy || uncertain ? false : 10_000,
  });
  const request =
    list.data?.items.find((r) => r.id === selectedRequest) ??
    list.data?.items[0];
  const requestId = request?.id;
  const proposals = useQuery({
    queryKey: ["appointment-change-proposals", identity, requestId],
    queryFn: ({ signal }) => changes.proposals(requestId!, signal),
    enabled: Boolean(requestId) && !aQuery.isError && !list.isError,
    refetchInterval: busy || uncertain ? false : 10_000,
  });
  const p =
    proposals.data?.find((p) => p.id === selectedProposal) ??
    proposals.data?.[0];
  const latest = proposals.data?.[0];
  const anchor = useRef({ data: p, time: performance.now() });
  if (anchor.current.data !== p)
    anchor.current = { data: p, time: performance.now() };
  const serverNow = p
    ? Date.parse(p.server_time) + performance.now() - anchor.current.time
    : NaN;
  const a = aQuery.data;
  const failed =
    aQuery.isError ||
    list.isError ||
    (Boolean(requestId) && proposals.isError) ||
    Boolean(a && a.patient_id !== actorId);
  const loading =
    aQuery.isPending ||
    list.isPending ||
    (Boolean(requestId) && proposals.isPending);
  const fresh =
    aQuery.isFetching ||
    list.isFetching ||
    (Boolean(requestId) && proposals.isFetching);
  const canDecide = Boolean(
    !failed &&
    !loading &&
    a &&
    request &&
    p &&
    p.id === latest?.id &&
    canPatientDecide(a, request, p, serverNow),
  );
  const locked = busy || uncertain || failed || loading || fresh;
  const displayStatus =
    p?.status === "awaiting_patient" && serverNow > Date.parse(p.expires_at)
      ? "expired"
      : p?.status;
  const stateLabel =
    a?.status === "cancelled"
      ? "Đã hủy"
      : a?.status === "completed"
        ? "Đã hoàn thành"
        : a?.status === "no_show"
          ? "Vắng mặt"
          : a?.status === "confirmed"
            ? "Đã xác nhận"
            : "Đang chờ xử lý";
  async function reload() {
    refreshAppointmentViews(cache);
    await Promise.all([
      aQuery.refetch(),
      list.refetch(),
      ...(requestId ? [proposals.refetch()] : []),
    ]);
  }
  function owns(sessionOwner: ReturnType<typeof captureTeleSessionOwner>) {
    const state = useAuthStore.getState();
    return (
      alive.current &&
      state.isAuthenticated &&
      state.user?.id === actorId &&
      state.user?.role === "patient" &&
      captureTeleSessionOwner() === sessionOwner
    );
  }
  async function decide(choice?: "approved" | "rejected") {
    if (
      fence.current ||
      (!attempt.current && (!choice || !canDecide || locked || !p))
    )
      return;
    fence.current = true;
    setBusy(true);
    const sessionOwner = captureTeleSessionOwner();
    const op = attempt.current ?? {
      proposalId: p!.id,
      key: crypto.randomUUID(),
      payload: { expected_proposal_version: p!.version, choice: choice! },
    };
    try {
      if (
        !attempt.current &&
        !(await confirm({
          header:
            choice === "approved"
              ? "Đồng ý phương án điều chỉnh"
              : "Không đồng ý phương án",
          message:
            choice === "approved"
              ? `${p!.doctor_name} · ${formatVietnamDateTime(p!.scheduled_at)} · ${p!.duration_minutes} phút. Lịch sẽ thay đổi nếu phương án còn đủ điều kiện.`
              : "Lịch hiện tại được giữ nguyên. Lễ tân sẽ tiếp tục hỗ trợ phương án khác nếu phù hợp.",
          acceptLabel: choice === "approved" ? "Đồng ý" : "Không đồng ý",
        }))
      )
        return;
      if (!owns(sessionOwner)) return;
      attempt.current = op;
      setError("");
      await changes.decide(op.proposalId, op.payload, op.key);
      if (!owns(sessionOwner)) return;
      attempt.current = null;
      setUncertain(false);
      notify({
        severity: "success",
        summary:
          op.payload.choice === "approved"
            ? "Đã ghi nhận đồng ý phương án"
            : "Đã ghi nhận không đồng ý",
      });
      await reload();
    } catch (cause) {
      if (!owns(sessionOwner)) return;
      const e = patientDecisionError(cause);
      setError(e.message);
      setUncertain(e.uncertain);
      if (!e.uncertain) {
        attempt.current = null;
        await reload();
      }
    } finally {
      fence.current = false;
      if (alive.current) {
        if (attempt.current && !owns(sessionOwner)) setUncertain(true);
        setBusy(false);
      }
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy && !uncertain) onClose();
      }}
    >
      <DialogContent
        className="max-w-2xl [&_button]:min-h-11 [&_button]:min-w-11"
        hideClose={busy || uncertain}
        closeOnEscape={!busy && !uncertain}
        dismissableMask={!busy && !uncertain}
      >
        <DialogHeader>
          <DialogTitle>Điều chỉnh lịch khám</DialogTitle>
          <DialogDescription>
            Xem phương án của lễ tân và phản hồi về bác sĩ, thời gian khám.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Message severity="error" text={error} className="mb-3 w-full" />
        )}
        {uncertain && (
          <section className="mb-4 space-y-3">
            <Message
              severity="warn"
              text="Chưa xác định kết quả phản hồi. Vui lòng thử lại cùng phản hồi; hệ thống giữ khóa để tránh xử lý hai lần."
            />
            <Button loading={busy} onClick={() => void decide()}>
              Gửi lại phản hồi vừa chọn
            </Button>
          </section>
        )}
        {failed ? (
          <section className="space-y-3">
            <Message
              severity="error"
              text="Không đọc được lịch khám hoặc quyền truy cập đã thay đổi. Nội dung cũ được ẩn; vui lòng tải lại."
            />
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void reload()}
            >
              Thử lại
            </Button>
          </section>
        ) : loading ? (
          <SkeletonCard />
        ) : (
          a && (
            <div className="space-y-4">
              <section
                className="space-y-2 rounded-[var(--radius)] bg-muted p-4"
                aria-label="Lịch khám chính thức"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <h3 className="font-semibold">Lịch khám chính thức</h3>
                  <Badge>{stateLabel}</Badge>
                </div>
                <p>{a.doctor_name || "Đang cập nhật bác sĩ"}</p>
                <p>
                  {formatVietnamDateTime(a.scheduled_at)} · {a.duration_minutes}{" "}
                  phút
                </p>
                <p className="whitespace-pre-wrap break-words text-sm">
                  {a.reason}
                </p>
                {a.cancel_reason && (
                  <p className="text-sm">
                    {a.cancellation_source === "provider"
                      ? "Cơ sở đã hủy lịch"
                      : "Lý do hủy"}
                    : {a.cancel_reason}
                  </p>
                )}
              </section>
              <Button
                variant="outline"
                disabled={busy}
                loading={Boolean(fresh)}
                onClick={() => void reload()}
              >
                Làm mới phương án
              </Button>
              {!request ? (
                <Message
                  severity="info"
                  text="Lịch khám này chưa có đề nghị điều chỉnh. Lịch chính thức vẫn được giữ nguyên."
                />
              ) : (
                <>
                  {list.data && list.data.items.length > 1 && (
                    <div className="space-y-1">
                      <label htmlFor="patient-change-request">
                        Lịch sử đề nghị điều chỉnh
                      </label>
                      <Dropdown
                        inputId="patient-change-request"
                        className="w-full"
                        dropdownIcon={<ChevronDown size={18} />}
                        value={requestId}
                        disabled={locked}
                        options={list.data.items.map((r) => ({
                          value: r.id,
                          label: `${formatVietnamDateTime(r.created_at)} · ${REQUEST_LABELS[r.status]}`,
                        }))}
                        onChange={(e) => {
                          setSelectedRequest(e.value);
                          setSelectedProposal("");
                          setError("");
                        }}
                      />
                    </div>
                  )}
                  <div className="space-y-2">
                    <Badge>{REQUEST_LABELS[request.status]}</Badge>
                    <p className="whitespace-pre-wrap break-words">
                      {request.patient_message}
                    </p>
                  </div>
                  {!p ? (
                    <Message
                      severity="info"
                      text="Lễ tân chưa gửi phương án cụ thể. Bạn tiếp tục theo lịch chính thức hiện tại; đề nghị điều chỉnh chưa hủy hoặc đổi lịch."
                    />
                  ) : (
                    <>
                      {proposals.data && proposals.data.length > 1 && (
                        <div className="space-y-1">
                          <label htmlFor="patient-change-proposal">
                            Phiên bản phương án
                          </label>
                          <Dropdown
                            inputId="patient-change-proposal"
                            className="w-full"
                            dropdownIcon={<ChevronDown size={18} />}
                            value={p.id}
                            disabled={locked}
                            options={proposals.data.map((p) => ({
                              value: p.id,
                              label: `Phương án #${p.version} · ${PROPOSAL_LABELS[p.status]}`,
                            }))}
                            onChange={(e) => {
                              setSelectedProposal(e.value);
                              setError("");
                            }}
                          />
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold">
                          Phương án #{p.version}
                        </h3>
                        <Badge
                          variant={
                            displayStatus === "applied"
                              ? "success"
                              : displayStatus === "awaiting_patient"
                                ? "warning"
                                : "muted"
                          }
                        >
                          {displayStatus && PROPOSAL_LABELS[displayStatus]}
                        </Badge>
                      </div>
                      <ProposalDetails proposal={p} />
                      {p.id !== latest?.id && (
                        <Message
                          severity="warn"
                          text="Bạn đang xem phương án cũ. Chọn bản mới nhất để xem trạng thái hiện tại; không thể phản hồi bản đã được thay thế."
                        />
                      )}
                      {canDecide ? (
                        <section className="space-y-3">
                          <Message
                            severity="info"
                            text="Phương án chưa giữ chỗ. Sau khi bạn đồng ý, hệ thống kiểm tra lại bác sĩ và giờ trống. Nếu không còn phù hợp, lịch cũ vẫn được giữ."
                          />
                          <div className="flex flex-wrap gap-3">
                            <Button
                              disabled={locked}
                              onClick={() => void decide("approved")}
                            >
                              Đồng ý phương án
                            </Button>
                            <Button
                              variant="outline"
                              disabled={locked}
                              onClick={() => void decide("rejected")}
                            >
                              Không đồng ý
                            </Button>
                          </div>
                        </section>
                      ) : displayStatus === "expired" ? (
                        <Message
                          severity="warn"
                          text="Đã hết hạn phản hồi phương án này. Lịch chính thức không tự hủy; vui lòng liên hệ lễ tân để được hỗ trợ."
                        />
                      ) : displayStatus === "unavailable" ? (
                        <Message
                          severity="warn"
                          text="Phương án không còn khả dụng. Lịch cũ được giữ nguyên, vui lòng liên hệ lễ tân."
                        />
                      ) : displayStatus === "awaiting_patient" ? (
                        <Message
                          severity="warn"
                          text="Lịch hoặc phương án vừa thay đổi. Vui lòng làm mới trước khi phản hồi."
                        />
                      ) : null}
                    </>
                  )}
                </>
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
