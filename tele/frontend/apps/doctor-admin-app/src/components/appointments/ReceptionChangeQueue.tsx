import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createAppointmentChangeApi } from "@app/api-client";
import type { AppointmentOut, ChangeKind, ChangeStatus } from "@app/api-client";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dropdown,
  ChevronDown,
  Message,
  Paginator,
  SkeletonCard,
  formatVietnamDateTime,
  useUI,
} from "@app/ui";
import { api } from "../../api";
import { CHANGE_KINDS, CHANGE_STATUS } from "../../lib/appointmentChange";

const changes = createAppointmentChangeApi(api);
export function ReceptionChangeQueue({
  appointments,
  onOpen,
}: {
  appointments: AppointmentOut[];
  onOpen: (appointmentId: string, requestId: string) => void;
}) {
  const { identity } = useUI();
  const [status, setStatus] = useState<ChangeStatus | "">("open"),
    [kind, setKind] = useState<ChangeKind | "">("");
  const [first, setFirst] = useState(0);
  const query = useQuery({
    queryKey: [
      "appointment-change-requests",
      identity,
      "queue",
      status,
      kind,
      first,
    ],
    queryFn: ({ signal }) =>
      changes.queue(
        {
          status: status || undefined,
          kind: kind || undefined,
          limit: 20,
          offset: first,
        },
        signal,
      ),
    refetchInterval: 15_000,
  });
  useEffect(() => {
    if (query.data && first >= query.data.total && first > 0)
      setFirst(Math.max(0, Math.ceil(query.data.total / 20) * 20 - 20));
  }, [query.data, first]);
  const lookup = new Map(appointments.map((a) => [a.id, a]));
  return (
    <Card>
      <CardContent>
        <section className="space-y-4" aria-label="Hàng đợi yêu cầu điều chỉnh">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-semibold">Yêu cầu điều chỉnh</h2>
              <p className="text-sm text-muted-foreground">
                Lọc riêng yêu cầu; không phụ thuộc bộ lọc ngày và trạng thái của
                danh sách lịch.
              </p>
            </div>
            <Button
              variant="outline"
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Làm mới yêu cầu
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="reception-request-status">
                Trạng thái yêu cầu
              </label>
              <Dropdown
                dropdownIcon={<ChevronDown size={18} />}
                inputId="reception-request-status"
                placeholder="Mọi trạng thái"
                className="w-full"
                value={status}
                onChange={(e) => {
                  setStatus(e.value);
                  setFirst(0);
                }}
                options={[
                  { value: "", label: "Mọi trạng thái" },
                  ...Object.entries(CHANGE_STATUS).map(([value, label]) => ({
                    value,
                    label,
                  })),
                ]}
              />
            </div>
            <div>
              <label htmlFor="reception-request-kind">Loại điều chỉnh</label>
              <Dropdown
                dropdownIcon={<ChevronDown size={18} />}
                inputId="reception-request-kind"
                placeholder="Mọi loại"
                className="w-full"
                value={kind}
                onChange={(e) => {
                  setKind(e.value);
                  setFirst(0);
                }}
                options={[{ value: "", label: "Mọi loại" }, ...CHANGE_KINDS]}
              />
            </div>
          </div>
          {query.isPending ? (
            <SkeletonCard />
          ) : query.isError ? (
            <Message
              severity="error"
              text="Không tải được hàng đợi yêu cầu. Vui lòng làm mới để thử lại."
            />
          ) : query.data?.items.length === 0 ? (
            <p role="status" className="py-6 text-center text-muted-foreground">
              Không có yêu cầu phù hợp.
            </p>
          ) : (
            query.data?.items.map((r) => {
              const a = lookup.get(r.appointment_id);
              return (
                <article
                  key={r.id}
                  className="space-y-3 rounded-[var(--radius)] border border-border p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">
                      {a?.patient_name ||
                        `Lịch ${r.appointment_id.slice(0, 8)}`}
                    </h3>
                    <div className="flex gap-2">
                      <Badge>{CHANGE_STATUS[r.status]}</Badge>
                      {r.is_urgent && (
                        <Badge variant="warning">Ưu tiên liên hệ</Badge>
                      )}
                    </div>
                  </div>
                  <p className="text-sm">
                    {CHANGE_KINDS.find((k) => k.value === r.kind)?.label} ·{" "}
                    {formatVietnamDateTime(r.original_scheduled_at)}
                    {a?.doctor_name ? ` · ${a.doctor_name}` : ""}
                  </p>
                  <p className="text-sm whitespace-pre-wrap break-words">
                    {r.reason_internal}
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => onOpen(r.appointment_id, r.id)}
                  >
                    Xem và xử lý yêu cầu
                  </Button>
                </article>
              );
            })
          )}
          {query.data && !query.isError && (
            <Paginator
              first={first}
              rows={20}
              totalRecords={query.data.total}
              onPageChange={(e) => setFirst(e.first)}
            />
          )}
        </section>
      </CardContent>
    </Card>
  );
}
