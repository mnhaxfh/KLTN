import { Message } from 'primereact/message';
import { formatVietnamDateTime } from './dateTime';
import { RoomJoinNotice, type JoinWindowInfo } from './RoomJoinNotice';

export interface AttendanceInfo extends JoinWindowInfo {
  status: string;
  is_overdue?: boolean;
  overdue_unconfirmed?: boolean;
  can_join?: boolean;
  attendance_verification_pending?: boolean;
  join_block_reason?: string | null;
  no_show_history?: { at: string; scheduled_at: string; actor_role: string; reason: string }[];
}

/** Trạng thái giờ hẹn do backend tính; không suy đoán bệnh nhân vắng từ đồng hồ trình duyệt. */
export function AppointmentAttendance({ appointment: a }: { appointment: AttendanceInfo }) {
  return <div className="space-y-2">
    {a.status === 'confirmed' && <RoomJoinNotice room={a} />}
    {a.attendance_verification_pending && <Message severity="warn" text="Chưa đủ dữ liệu xác minh lịch sử tham gia cuộc gọi. Tạm khóa ghi nhận vắng mặt; vui lòng thử lại sau hoặc liên hệ lễ tân để đối soát." />}
    {a.overdue_unconfirmed && <Message severity="warn" text="Quá giờ chưa xác nhận. Vui lòng liên hệ lễ tân để đổi lịch." />}
    {a.is_overdue && <Message severity={a.can_join ? 'info' : 'warn'} text={a.can_join
      ? 'Đã quá giờ lịch hẹn; phiên tư vấn đã bắt đầu vẫn được tiếp tục.'
      : 'Quá giờ — cần xử lý. Vui lòng liên hệ lễ tân nếu chưa tham gia được.'} />}
    {a.status === 'no_show' && <p className="text-sm text-muted-foreground">Lịch này đã được ghi nhận vắng mặt. Bạn có thể liên hệ lễ tân hoặc đặt lịch mới nếu cần khám lại.</p>}
    {!!a.no_show_history?.length && <section aria-label="Lịch sử vắng mặt" className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <h4 className="font-semibold">Lịch sử vắng mặt</h4>
      <ul className="space-y-2">{a.no_show_history.map((entry, index) => <li key={`${entry.at}:${index}`} className="break-words">
        <p>{entry.reason}</p>
        <p className="text-xs text-muted-foreground">{formatVietnamDateTime(entry.at)} · {entry.actor_role === 'doctor' ? 'Bác sĩ' : 'Lễ tân'} xác nhận · Lịch {formatVietnamDateTime(entry.scheduled_at)}</p>
      </li>)}</ul>
    </section>}
  </div>;
}
