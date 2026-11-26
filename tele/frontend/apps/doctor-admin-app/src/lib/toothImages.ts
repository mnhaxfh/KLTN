import type { ClinicalContextResponse } from "./clinicalContext.ts";

/** Existing meanings from DentAIResultPanel; no new clinical interpretation. */
export const mgiMeanings: Readonly<Record<number, string>> = { 0: "Bình thường", 1: "Viêm nhẹ", 2: "Viêm vừa", 3: "Viêm nặng", 4: "Viêm rất nặng" };

export interface ToothDetection {
  tooth_fdi?: string | number | null;
  mgi_level?: number | null;
  match_score?: number | null;
  source?: string | null;
}
export interface ToothImage {
  image_index?: number;
  status?: string | null;
  annotated_url: string;
  caption?: string | null;
  detections: ToothDetection[];
}

/** Same URL policy as DentAIResultPanel; no token handling or data requests here. */
export function toothImageUrl(value: unknown): string | undefined {
  return typeof value === "string" && (value.startsWith("/media/") || /^https?:\/\//iu.test(value)) ? value : undefined;
}

export function availableToothImages(metadata: unknown): ToothImage[] {
  if (!metadata || typeof metadata !== "object") return [];
  const entries: unknown[] = "images" in metadata && Array.isArray(metadata.images) ? metadata.images : [];
  const images: ToothImage[] = entries.flatMap((image: unknown) => {
    if (!image || typeof image !== "object" || !("annotated_url" in image)) return [];
    const url = toothImageUrl(image.annotated_url);
    if (!url) return [];
    const item = image as Record<string, unknown>;
    return [{
      annotated_url: url,
      image_index: typeof item.image_index === "number" ? item.image_index : undefined,
      status: typeof item.status === "string" ? item.status : undefined,
      caption: typeof item.caption === "string" ? item.caption : undefined,
      detections: Array.isArray(item.detections) ? item.detections.filter((entry): entry is ToothDetection => !!entry && typeof entry === "object") : [],
    }];
  });
  // Ảnh MinIO cũ đã được backend đổi sang API có xác thực; không tự dựng URL.
  if ("analyzed_images" in metadata && Array.isArray(metadata.analyzed_images)) {
    for (const reference of metadata.analyzed_images) {
      const url = toothImageUrl(reference);
      if (url && !images.some(image => image.annotated_url === url)) images.push({ annotated_url: url, detections: [] });
    }
  }
  return images;
}

export function formatAnalysisTime(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value;
  return `${part("day")}/${part("month")}/${part("year")} ${part("hour")}:${part("minute")}`;
}

export function overallImageConfidence(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
}

/** Context is the current-case image list; reuse matching annotations without inferring image links. */
export function currentToothImages(metadata: unknown, context: ClinicalContextResponse | null | undefined): ToothImage[] {
  const stored = availableToothImages(metadata);
  const assets = availableToothImages({ images: (context?.ai_result?.assets ?? []).map(asset => ({
    annotated_url: asset.download_url, caption: context?.ai_result?.summary, status: "done", detections: [],
  })) });
  return assets.length ? assets.map(image => stored.find(annotation => annotation.annotated_url === image.annotated_url) ?? image) : stored;
}
