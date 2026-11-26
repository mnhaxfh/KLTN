import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmCallEnded } from '../src/lib/finishConsultation.ts';
import type { RoomStatus } from '@app/api-client';
const room = (call_state: RoomStatus['call_state']) => ({ call_state } as RoomStatus);
test('Không gọi end khi phòng chưa bắt đầu hoặc đã kết thúc', async () => {
  for (const state of ['not_started', 'ended'] as const) {
    await confirmCallEnded({ getRoomStatus: async () => room(state), end: async () => { assert.fail('Không cần end'); } }, 'a');
  }
});
test('Phản hồi end có thời điểm đóng xác nhận phòng mà không chờ lượt đọc tiếp theo', async () => {
  let reads = 0;
  const closed = await confirmCallEnded({
    getRoomStatus: async () => {
      assert.equal(++reads, 1);
      return { ...room('ongoing'), room_name: 'closed-room' };
    },
    end: async () => ({ room_name: 'closed-room', ended_at: '2026-11-11T08:30:00Z' }),
  }, 'a');
  assert.equal(closed, 'closed-room');
});
test('Mất phản hồi end phải đọc lại, không báo kết thúc khi máy chủ còn ongoing', async () => {
  let reads = 0;
  await confirmCallEnded({ getRoomStatus: async () => room(++reads === 1 ? 'ongoing' : 'ended'), end: async () => { throw new Error('Mất phản hồi'); } }, 'a');
  await assert.rejects(confirmCallEnded({ getRoomStatus: async () => room('ongoing'), end: async () => ({}) }, 'a'), /chưa xác nhận/);
  await assert.rejects(confirmCallEnded({ getRoomStatus: async () => { throw new Error('Không tải được'); }, end: async () => ({}) }, 'a'), /Không tải được/);
});
test('Đổi phiên trong khi chờ không được kết thúc phòng của phiên cũ', async () => {
  let current = true;
  await assert.rejects(confirmCallEnded({ getRoomStatus: async () => { current = false; return room('ongoing'); }, end: async () => { assert.fail('Không gọi end'); } }, 'a', () => current), /Phiên/);
});
