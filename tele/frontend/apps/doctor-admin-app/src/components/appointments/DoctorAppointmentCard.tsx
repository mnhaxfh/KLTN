import { Link } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  BrainCircuit,
  CalendarClock,
  ChevronRight,
  Phone,
  Video,
  FileText,
  Scroll,
  formatVietnamTime,
  AppointmentAttendance,
} from "@app/ui";
import type { BadgeVariant } from "@app/ui";
import type { AppointmentOut } from "@app/api-client";

const STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  pending: { label: "Chờ xác nhận", variant: "warning" },
  confirmed: { label: "Đã xác nhận", variant: "success" },
  rescheduled: { label: "Đã đổi lịch", variant: "info" },
  completed: { label: "Hoàn thành", variant: "muted" },
  cancelled: { label: "Đã hủy", variant: "danger" },
  no_show: { label: "Vắng mặt", variant: "outline" },
};
export interface DoctorAppointmentCardProps {
  appointment: AppointmentOut;
  onViewDetail: (id: string) => void;
  onViewRecord?: (id: string) => void;
  onViewTranscript?: (id: string) => void;
  onMarkNoShow?: () => void;
  onChangeRequest?: () => void;
}
export function DoctorAppointmentCard({
  appointment: a,
  onViewDetail,
  onViewRecord,
  onViewTranscript,
  onMarkNoShow,
  onChangeRequest,
}: DoctorAppointmentCardProps) {
  const name = a.patient_name || `Bệnh nhân ${a.patient_id.slice(0, 8)}`;
  const status = STATUS[a.status] ?? {
    label: a.status,
    variant: "muted" as BadgeVariant,
  };
  return (
    <Card>
      <CardContent className="p-4">
        <article
          aria-label={`Lịch hẹn ${name}`}
          className="flex flex-col gap-4 xl:flex-row xl:items-start"
        >
          <div className="flex min-w-0 flex-1 gap-3">
            <Avatar
              aria-hidden
              label={name.charAt(0).toUpperCase()}
              shape="circle"
              className="size-10 shrink-0 bg-primary-soft text-primary"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="break-words text-sm font-semibold">{name}</h3>
                <Badge variant={status.variant} dot>
                  {status.label}
                </Badge>
                {a.has_ai_context && (
                  <Badge variant="primary">
                    <BrainCircuit size={12} />
                    Có kết quả AI
                  </Badge>
                )}
                {a.active_change_request && <Badge variant="warning">Đang có yêu cầu điều chỉnh</Badge>}
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-sm font-medium">
                <CalendarClock size={15} className="shrink-0 text-primary" />
                {formatVietnamTime(a.scheduled_at)} ·{" "}
                {new Date(a.scheduled_at).toLocaleDateString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                })}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                BS. {a.doctor_name || "Đang phân công"}
              </p>
              {a.patient_phone && (
                <a
                  href={`tel:${a.patient_phone}`}
                  className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-primary"
                >
                  <Phone size={14} />
                  {a.patient_phone}
                </a>
              )}
              {a.reason && (
                <p className="mt-1 break-words text-sm text-muted-foreground line-clamp-2">
                  {a.reason}
                </p>
              )}
              <AppointmentAttendance appointment={a} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 xl:max-w-[24rem] xl:justify-end [&_button]:min-h-11 [&_a]:min-h-11">
            {onChangeRequest && (a.can_request_change || a.active_change_request) && <Button size="sm" variant="outline" onClick={onChangeRequest}>
              <CalendarClock size={15} />{a.active_change_request ? 'Theo dõi yêu cầu' : 'Yêu cầu thay đổi'}
            </Button>}
            {a.status === "confirmed" && !a.can_join && a.join_too_early && (
              <Button size="sm" disabled><Video size={15} /> Vào phòng khám</Button>
            )}
            {a.status === "confirmed" && a.can_join && (
              <Button asChild size="sm">
                <Link to={`/call/${a.id}`}>
                  <Video size={15} />
                  Vào phòng khám
                </Link>
              </Button>
            )}
            {a.can_mark_no_show && onMarkNoShow && <Button size="sm" variant="outline" onClick={onMarkNoShow}>Ghi nhận vắng mặt</Button>}
            {a.status === "completed" && (
              <>
                {onViewRecord && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onViewRecord(a.id)}
                  >
                    <FileText size={15} />
                    Bệnh án
                  </Button>
                )}
                {onViewTranscript && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onViewTranscript(a.id)}
                  >
                    <Scroll size={15} />
                    Transcript
                  </Button>
                )}
              </>
            )}
            {["confirmed", "completed"].includes(a.status) && (
              <Button asChild size="sm" variant="outline">
                <Link to={`/doctor/patients/${a.patient_id}?appointment_id=${encodeURIComponent(a.id)}`}>
                  Hồ sơ bệnh nhân
                </Link>
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => onViewDetail(a.id)}
            >
              <ChevronRight size={15} />
              Chi tiết
            </Button>
          </div>
        </article>
      </CardContent>
    </Card>
  );
}
