import type { TranscriptSegmentOut, TranscriptGapOut } from "@app/api-client";

export const UNKNOWN_TRANSCRIPT_TIME = "--:--";

const vietnamTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export interface TranscriptTime {
  iso: string;
  dayKey: string;
  date: string;
  time: string;
  full: string;
}

/** Agent gửi thời điểm Unix tính bằng giây, không phải số giây từ đầu cuộc gọi. */
export function formatTranscriptTime(seconds: unknown): TranscriptTime | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return null;
  const date = new Date(seconds * 1000);
  // Chỉ nhận ngày ISO có năm bốn chữ số; không đoán/chuyển timestamp mili giây.
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() > 9999) return null;
  const parts = Object.fromEntries(vietnamTime.formatToParts(date).map(part => [part.type, part.value]));
  const day = `${parts.day}/${parts.month}/${parts.year}`;
  const time = `${parts.hour}:${parts.minute}:${parts.second}`;
  return { iso: date.toISOString(), dayKey: `${parts.year}-${parts.month}-${parts.day}`, date: day, time, full: `${day} ${time}` };
}

export function buildTranscriptCopyText(
  segments: readonly Pick<TranscriptSegmentOut, "start_ts" | "speaker" | "text">[],
  patientName: string,
  appointmentTime: string,
  gaps: readonly TranscriptGapOut[] = [],
): string {
  const header = `Transcript cuộc hẹn\nBệnh nhân: ${patientName}\nThời gian: ${appointmentTime}\nMốc thời gian đoạn thoại: giờ Việt Nam (UTC+7)\n${"─".repeat(40)}\n`;
  const warnings = gaps.length ? gaps.map(transcriptGapText).join("\n") + "\n" : "";
  return header + warnings + segments.map(segment => {
    const timestamp = formatTranscriptTime(segment.start_ts);
    return `[${timestamp?.full ?? UNKNOWN_TRANSCRIPT_TIME}] ${segment.speaker === "doctor" ? "Bác sĩ" : "Bệnh nhân"}: ${segment.text}`;
  }).join("\n");
}

export function transcriptGapText(gap: TranscriptGapOut): string {
  const first = formatTranscriptTime(gap.start_ts), last = formatTranscriptTime(gap.end_ts);
  const range = first && last ? ` từ ${first.full} đến ${last.full} (giờ Việt Nam)` : " tại thời điểm chưa xác định";
  return `${gap.speaker === "doctor" ? "Bác sĩ" : "Bệnh nhân"}: transcript có thể thiếu âm thanh do ${gap.gap_count} đợt quá tải${range}. ${gap.recovered ? "Đã tiếp tục nhận âm thanh." : "Chưa xác nhận đã tiếp tục nhận âm thanh."} Vui lòng đối chiếu và bổ sung nếu cần.`;
}
