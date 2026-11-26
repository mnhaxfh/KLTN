import type { RoomStatus } from '@app/api-client';

/** Mất phản hồi POST không đồng nghĩa thất bại: kiểm tra trạng thái có thẩm quyền. */
export async function confirmCallEnded(api: {
  getRoomStatus: (id: string) => Promise<RoomStatus>;
  end: (id: string) => Promise<unknown>;
}, id: string, isCurrent: () => boolean = () => true) {
  const requireCurrent = () => { if (!isCurrent()) throw new Error('Phiên làm việc đã thay đổi.'); };
  requireCurrent();
  const before = await api.getRoomStatus(id);
  requireCurrent();
  if (before.call_state !== 'ongoing') return before.call_state === 'ended' ? before.room_name ?? null : null;
  let failure: unknown;
  let ended: unknown;
  try { ended = await api.end(id); } catch (error) { failure = error; }
  requireCurrent();
  // POST /video/end returns the committed end time after closing the room.
  if (ended && typeof ended === 'object' && 'ended_at' in ended && typeof ended.ended_at === 'string' && ended.ended_at) {
    return 'room_name' in ended && typeof ended.room_name === 'string' ? ended.room_name : before.room_name ?? null;
  }
  const after = await api.getRoomStatus(id);
  requireCurrent();
  // Đã từng có phòng thì chỉ chấp nhận trạng thái kết thúc, không coi not_started là thành công.
  if (after.call_state !== 'ended') throw failure || new Error('Máy chủ chưa xác nhận kết thúc cuộc gọi. Vui lòng thử lại.');
  return after.room_name ?? before.room_name ?? null;
}
