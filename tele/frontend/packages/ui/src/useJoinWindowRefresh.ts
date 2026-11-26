import { useEffect, useRef } from 'react';
import type { JoinWindowInfo } from './RoomJoinNotice';

/** Ghi mốc nhận GET; đồng hồ đơn điệu chỉ hẹn tải lại, không cấp quyền vào phòng. */
export async function observeJoinWindow<T>(fetcher: () => Promise<T>) {
  const value = await fetcher();
  return { value, receivedAt: performance.now() };
}

export function useJoinWindowRefresh(
  snapshot: { value: JoinWindowInfo | JoinWindowInfo[]; receivedAt: number } | undefined,
  refresh: () => unknown,
  enabled = true,
) {
  const refreshed = useRef(new Set<number>());
  const entries = snapshot ? (Array.isArray(snapshot.value) ? snapshot.value : [snapshot.value]) : [];
  // Chỉ hẹn mốc mở sớm nhất; polling vẫn dự phòng nếu cần tải lại lần nữa.
  const next = entries.filter(entry => entry.join_too_early && !entry.can_join && entry.join_opens_at && entry.server_time)
    .map(entry => ({ opens: Date.parse(entry.join_opens_at!), server: Date.parse(entry.server_time!) }))
    .filter(entry => Number.isFinite(entry.opens) && Number.isFinite(entry.server))
    .sort((a, b) => (a.opens - a.server) - (b.opens - b.server))[0];
  const opens = next?.opens, server = next?.server, observed = snapshot?.receivedAt;
  useEffect(() => {
    if (!enabled || opens === undefined || server === undefined || observed === undefined || refreshed.current.has(opens)) return;
    const remaining = opens - server - Math.max(0, performance.now() - observed);
    // Đệm 50ms cho sai số định dạng mili giây; GET mới vẫn quyết định quyền vào.
    const timer = window.setTimeout(() => {
      refreshed.current.add(opens);
      void refresh();
    }, Math.min(Math.max(remaining + 50, 100), 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [opens, server, observed, refresh, enabled]);
}
