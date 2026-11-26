// apps/patient-app/src/components/appointments/AppointmentCard.tsx
// DESIGN.md §7, §7b — chỉ dùng token và @app/ui. Mobile-first.
import { Link } from "react-router-dom";
import { Clock, FileText, Video, X, ClipboardList, formatVietnamTime, formatVietnamAppointmentDate, formatVietnamAppointmentDateTime } from "@app/ui";
import { Badge, Button, Card, CardContent, AppointmentAttendance } from "@app/ui";
import type { BadgeVariant } from "@app/ui";
import type { AppointmentOut } from "@app/api-client";
import { patientChangeLabel } from '../../lib/appointmentChange';

// ── Helpers ────────────────────────────────────────────────────────────────

function formatAppointmentTime({ scheduled_at, scheduled_end_at, duration_minutes }: AppointmentOut): string {
  const start = new Date(scheduled_at);
  if (!Number.isFinite(start.getTime())) return "Chưa có giờ hẹn";
  const end = scheduled_end_at ? new Date(scheduled_end_at) : new Date(start.getTime() + duration_minutes * 60_000);
  if (!Number.isFinite(end.getTime())) return formatVietnamAppointmentDateTime(start);
  const startDate = formatVietnamAppointmentDate(start);
  return startDate === formatVietnamAppointmentDate(end)
    ? `${formatVietnamTime(start)} – ${formatVietnamTime(end)} · ${startDate}`
    : `${formatVietnamAppointmentDateTime(start)} – ${formatVietnamAppointmentDateTime(end)}`;
}

// ── Status config ──────────────────────────────────────────────────────────

type StatusConfig = { label: string; variant: BadgeVariant };

const STATUS_CONFIG: Record<string, StatusConfig> = {
  pending: { label: "Chờ xác nhận", variant: "warning" },
  confirmed: { label: "Đã xác nhận", variant: "info" },
  completed: { label: "Hoàn thành", variant: "success" },
  cancelled: { label: "Đã hủy", variant: "danger" },
  rescheduled: { label: "Dời lịch", variant: "muted" },
  no_show: { label: "Vắng mặt", variant: "danger" },
};

function getStatusConfig(status: string): StatusConfig {
  return STATUS_CONFIG[status] ?? { label: status, variant: "muted" };
}

// ── Props ──────────────────────────────────────────────────────────────────

export interface AppointmentCardProps {
  appointment: AppointmentOut;
  onCancel: (id: string) => void;
  isCancelling: boolean;
  /** Mở kết quả của lịch đã hoàn thành. */
  onViewResult?: (id: string) => void;
  onViewChange?: (id: string) => void;
}

// ── Component ──────────────────────────────────────────────────────────────

export function AppointmentCard({
  appointment: a,
  onCancel,
  isCancelling,
  onViewResult,
  onViewChange,
}: AppointmentCardProps) {
  const sc = getStatusConfig(a.status);
  const time = formatAppointmentTime(a);

  return (
    <Card
      role="article"
      aria-label={`Lịch khám ${time}`}
      className="overflow-hidden"
    >
      <CardContent>
        {/* Desktop: flex ngang. Mobile: flex dọc */}
        <div className="flex flex-col md:flex-row md:items-start gap-4 p-4 md:p-5">
          {/* ── Nội dung chính ── */}
          <div className="flex-1 min-w-0 space-y-2">
            {/* Hàng 1: Giờ + Badge trạng thái */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Clock size={15} className="text-muted-foreground shrink-0" />
                {time}
              </span>
              <Badge variant={sc.variant} dot>
                {sc.label}
              </Badge>
              {patientChangeLabel(a) && <Badge variant={a.latest_change_proposal?.status === 'awaiting_patient' ? 'warning' : 'muted'}>{patientChangeLabel(a)}</Badge>}
            </div>
            <p className="text-sm font-medium">
              Bác sĩ: {a.doctor_name || "Đang phân công"}
            </p>

            {/* Hàng 2: Lý do khám */}
            <p className="flex items-start gap-1.5 text-sm text-foreground">
              <FileText
                size={14}
                className="text-muted-foreground shrink-0 mt-0.5"
              />
              <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
                <span className="text-muted-foreground">Lý do khám:&nbsp;</span>
                {a.reason || (
                  <span className="italic text-muted-foreground">
                    Không có ghi chú
                  </span>
                )}
              </span>
            </p>

            {a.cancel_reason?.trim() && <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">Lý do hủy:&nbsp;</span>{a.cancel_reason}
            </p>}
            <AppointmentAttendance appointment={a} />
          </div>

          {/* ── Hành động ── */}
          {/* Mobile: full-width hàng ngang ở đáy. Desktop: flex-col bên phải */}
          <div className="flex flex-row md:flex-col items-center md:items-end gap-2 shrink-0 flex-wrap">
            {onViewChange && (a.active_change_request || a.latest_change_proposal) && <Button size="sm" variant="outline" className="min-h-11" onClick={() => onViewChange(a.id)}>
              <ClipboardList size={14} /> {a.latest_change_proposal?.status === 'awaiting_patient' ? 'Xem và phản hồi phương án' : 'Xem điều chỉnh lịch'}
            </Button>}
            {/* Tham gia Video Call */}
            {a.status === "confirmed" && !a.can_join && a.join_too_early && (
              <Button size="sm" disabled className="flex-1 md:flex-none min-h-[44px] md:min-h-[36px]">
                <Video size={14} /> Tham gia Video Call
              </Button>
            )}
            {a.status === "confirmed" && a.can_join && (
              <Button
                asChild
                size="sm"
                variant="primary"
                className="flex-1 md:flex-none min-h-[44px] md:min-h-[36px]"
              >
                <Link to={`/call/${a.id}`}>
                  <Video size={14} />
                  Tham gia Video Call
                </Link>
              </Button>
            )}

            {/* Xem kết quả chỉ hiện với lịch đã hoàn thành. */}
            {a.status === "completed" && onViewResult && (
              <Button
                size="sm"
                variant="outline"
                className="flex-1 md:flex-none min-h-[44px]"
                onClick={() => onViewResult?.(a.id)}
              >
                <ClipboardList size={14} />
                Xem kết quả
              </Button>
            )}

            {/* Hủy lịch */}
            {(a.status === "pending" || a.status === "confirmed") && (
              <Button
                size="sm"
                variant="danger"
                className="flex-1 md:flex-none min-h-[44px] md:min-h-[36px]"
                onClick={() => onCancel(a.id)}
                disabled={isCancelling}
                loading={isCancelling}
              >
                <X size={14} />
                Hủy lịch
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
