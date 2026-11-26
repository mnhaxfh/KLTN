import type { LiveScribeClinicalDraft, LiveScribeField } from "@app/api-client";

export const SCRIBE_LABELS: Record<LiveScribeField, string> = {
  trieu_chung: "Triệu chứng", tien_su: "Tiền sử", kham_lam_sang: "Khám lâm sàng",
  chan_doan_so_bo: "Chẩn đoán sơ bộ", huong_dieu_tri: "Hướng điều trị", ket_luan: "Kết luận",
};
const FIELD_ORDER = Object.keys(SCRIBE_LABELS) as LiveScribeField[];

export function liveScribeFieldText(draft: LiveScribeClinicalDraft, field: LiveScribeField): string {
  return draft[field].map(item => item.text).join("\n");
}

export function hasLiveScribeContent(draft: LiveScribeClinicalDraft): boolean {
  return FIELD_ORDER.some(field => draft[field].some(item => item.text.trim()));
}

/** Append only on an explicit click; preserve every character already typed. */
export function appendLiveScribe(existing: string, draft: LiveScribeClinicalDraft, field?: LiveScribeField): string {
  const sections = (field ? [field] : FIELD_ORDER).flatMap(name => {
    const text = draft[name].filter(item => item.text.trim()).map(item => item.text).join("\n").trim();
    const label = name === "chan_doan_so_bo" ? "Chẩn đoán" : SCRIBE_LABELS[name];
    return text ? [`${label}: ${text}`] : [];
  });
  if (!sections.length) return existing;
  return existing + (existing.length ? "\n\n" : "") + sections.join("\n\n");
}
