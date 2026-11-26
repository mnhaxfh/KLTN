// apps/doctor-admin-app/src/components/appointments/AppointmentDetailDrawer.tsx
// DESIGN.md §7, §7b — bottom-sheet trên mobile, side drawer trên desktop.
// Giữ nguyên DetailDialog logic từ AppointmentRequestsPage nhưng theo token.
import { Link } from "react-router-dom";
import {
  BrainCircuit,
  CalendarClock,
  Clock3,
  Phone,
  Stethoscope,
  Video,
} from "@app/ui";
import { Badge, Button, AppointmentAttendance } from "@app/ui";
import { AppointmentPanel } from "./AppointmentPanel";
import type { BadgeVariant } from "@app/ui";
import type { AppointmentOut } from "@app/api-client";

const STATUS_CONFIG: Record<string, { label: string; variant: BadgeVariant }> =
  {
    pending: { label: "Chờ xác nhận", variant: "warning" },
    confirmed: { label: "Đã xác nhận", variant: "success" },
    rescheduled: { label: "Đã đổi lịch", variant: "info" },
    completed: { label: "Hoàn thành", variant: "muted" },
    cancelled: { label: "Đã huỷ", variant: "danger" },
    no_show: { label: "Vắng mặt", variant: "outline" },
  };

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-[var(--radius)] border border-border p-3">
      <div className="flex items-center gap-2 text-muted-foreground [&>svg]:size-4 text-xs font-semibold mb-1">
        {icon}
        <span>{label}</span>
      </div>
      <p className="text-sm font-semibold text-foreground">{value}</p>
    </div>
  );
}

interface AppointmentDetailDrawerProps {
  appointment: AppointmentOut;
  onClose: () => void;
  onChangeRequest?: () => void;
}

export function AppointmentDetailDrawer({
  appointment: a,
  onClose,
  onChangeRequest,
}: AppointmentDetailDrawerProps) {
  const statusCfg = STATUS_CONFIG[a.status] ?? {
    label: a.status,
    variant: "muted" as BadgeVariant,
  };
  const patientName = a.patient_name || `Bệnh nhân ${a.patient_id.slice(0, 8)}`;

  const formattedTime = new Date(a.scheduled_at).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "long",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <AppointmentPanel title="Chi tiết lịch hẹn" onClose={onClose}>
      <div className="space-y-4 break-words">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-primary">
              Chi tiết cuộc hẹn
            </p>
            <h2 className="mt-0.5 text-lg font-semibold text-foreground">
              {patientName}
            </h2>
          </div>
        </div>

        <Badge variant={statusCfg.variant} dot>
          {statusCfg.label}
        </Badge>
        <AppointmentAttendance appointment={a} />

        {/* Info grid */}
        <div className="grid gap-2 sm:grid-cols-2">
          <InfoRow
            icon={<CalendarClock />}
            label="Thời gian"
            value={formattedTime}
          />
          <InfoRow
            icon={<Clock3 />}
            label="Thời lượng"
            value={`${a.duration_minutes} phút`}
          />
          <InfoRow
            icon={<Stethoscope />}
            label="Bác sĩ phụ trách"
            value={a.doctor_name || "Chưa phân công"}
          />
          <InfoRow
            icon={<Phone />}
            label="Điện thoại"
            value={a.patient_phone || "Chưa cập nhật"}
          />
        </div>

        {/* Reason */}
        <section className="rounded-[var(--radius)] border border-border bg-muted p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
            Lý do khám
          </p>
          <p className="text-sm text-foreground">
            {a.reason || "Không có ghi chú."}
          </p>
        </section>

        {/* AI context */}
        {a.has_ai_context && (
          <section
            className="rounded-[var(--radius)] border p-4"
            style={{
              borderColor: "hsl(var(--primary) / 0.3)",
              backgroundColor: "hsl(var(--primary-soft))",
            }}
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-primary mb-2">
              <BrainCircuit size={16} />
              Kết quả chẩn đoán AI đính kèm
            </div>
            <p className="text-sm text-primary/80">
              {a.ai_summary ||
                `Ca dentAI #${a.dental_case_id ?? "đã liên kết"}`}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Kết quả AI chỉ hỗ trợ bác sĩ đánh giá, không thay thế chẩn đoán
              lâm sàng.
            </p>
          </section>
        )}

        {/* Cancel reason */}
        {a.cancel_reason && (
          <section className="rounded-[var(--radius)] border border-danger/30 bg-danger/10 p-4">
            <p className="text-xs font-bold uppercase text-danger mb-1">
              Lý do huỷ
            </p>
            <p className="text-sm text-danger/80">{a.cancel_reason}</p>
          </section>
        )}

        {/* Footer actions */}
        {onChangeRequest && <Button variant="outline" className="w-full" onClick={onChangeRequest}>
          <CalendarClock size={15} />{a.active_change_request ? 'Theo dõi yêu cầu điều chỉnh' : 'Yêu cầu thay đổi / Xem tiến độ'}
        </Button>}
        {a.status === "confirmed" && !a.can_join && a.join_too_early && (
          <Button variant="primary" className="w-full" disabled><Video size={15} /> Vào phòng tư vấn</Button>
        )}
        {a.status === "confirmed" && a.can_join && (
          <Button asChild variant="primary" className="w-full">
            <Link to={`/call/${a.id}`}>
              <Video size={15} />
              Vào phòng tư vấn
            </Link>
          </Button>
        )}

        <p className="text-xs text-muted-foreground">Mã lịch hẹn: {a.id}</p>
      </div>
    </AppointmentPanel>
  );
}
