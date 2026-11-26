import { Message } from 'primereact/message';

export interface JoinWindowInfo {
  can_join?: boolean;
  join_opens_at?: string | null;
  join_too_early?: boolean;
  server_time?: string | null;
}

export function roomJoinWindowMessage(room: JoinWindowInfo): string | undefined {
  if (!room.join_too_early || room.can_join || !room.join_opens_at) return;
  const opensAt = new Date(room.join_opens_at);
  if (!Number.isFinite(opensAt.getTime())) return;
  const formatted = opensAt.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
  return `Bạn có thể vào từ ${formatted} (GMT+7), 10 phút trước giờ khám, hoặc sớm hơn khi bác sĩ đã vào mở phòng.`;
}

export function RoomJoinNotice({ room }: { room: JoinWindowInfo }) {
  const message = roomJoinWindowMessage(room);
  return message ? <Message severity="info" text={message} className="w-full" /> : null;
}
