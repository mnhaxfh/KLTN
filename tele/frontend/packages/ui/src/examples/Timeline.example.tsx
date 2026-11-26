import { useState } from "react";
import { Timeline } from "../Timeline";

/** Fixture data only. Render inside the app UIProvider. */
export function TimelineExample() {
  const [expandedId, setExpandedId] = useState<string | null>("latest");
  return <div className="mx-auto max-w-xl space-y-4">
    <Timeline expandedId={expandedId} onExpandedChange={setExpandedId} items={[
      { id: "latest", date: "20/09/2026 15:00", dateTime: "2026-09-20T08:00:00Z", summary: "Chẩn đoán minh họa ở lần khám gần nhất.", tags: [{ label: "Bác sĩ" }, { label: "Có 2 ảnh" }],
        content: <><div><h4 className="text-xs font-medium text-muted-foreground">Chẩn đoán</h4><p className="whitespace-pre-wrap">Chẩn đoán minh họa ở lần khám gần nhất.</p></div><div><h4 className="text-xs font-medium text-muted-foreground">Đơn thuốc / điều trị</h4><p className="whitespace-pre-wrap">Nội dung hướng dẫn minh họa.</p></div></> },
      { id: "earlier", date: "10/08/2026 09:00", tags: [{ label: "AI", variant: "primary" }], content: <p>Nội dung minh họa của lần khám trước.</p> },
    ]} />
    <Timeline items={[]} expandedId={null} onExpandedChange={() => {}} emptyState={{ title: "Bệnh nhân khám lần đầu", description: "Chưa có hồ sơ của các lần khám trước." }} />
    <Timeline items={[]} expandedId={null} onExpandedChange={() => {}} loading />
    <Timeline items={[]} expandedId={null} onExpandedChange={() => {}} error="Không tải được danh sách bệnh án." onRetry={() => {}} />
  </div>;
}
