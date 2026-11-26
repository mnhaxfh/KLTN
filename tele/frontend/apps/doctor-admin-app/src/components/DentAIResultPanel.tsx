import { useState } from "react";
import {
  AuthenticatedImage,
  Button,
  Badge,
  Card,
  CardContent,
  Dropdown,
  Message,
  SkeletonCard,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  FileText,
  ZoomIn,
  useUI,
} from "@app/ui";

interface Detection {
  tooth_fdi: string;
  mgi_level: number;
  match_score: number | null;
  source: string;
}
interface ImageResult {
  image_index: number;
  status: string;
  annotated_url: string | null;
  caption: string | null;
  detections: Detection[];
}
export interface DentAIMetadata {
  source: "dentai";
  dental_case_id?: number;
  pushed_at: string;
  images: ImageResult[];
}
const MGI_COLORS: Record<number, string> = {
  0: "#9ca3af",
  1: "#22c55e",
  2: "#eab308",
  3: "#f97316",
  4: "#ef4444",
};
const MGI_LABELS: Record<number, string> = {
  0: "Bình thường",
  1: "Viêm nhẹ",
  2: "Viêm vừa",
  3: "Viêm nặng",
  4: "Viêm rất nặng",
};
const FDI_ORDER = [
  "13",
  "12",
  "11",
  "21",
  "22",
  "23",
  "43",
  "42",
  "41",
  "31",
  "32",
  "33",
];
function sanitizeAnnotatedUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith("/media/") || /^https?:\/\//i.test(url) ? url : null;
}
function MgiPill({ level }: { level: number }) {
  return (
    <Badge
      variant={
        level >= 3
          ? "danger"
          : level === 2
            ? "warning"
            : level === 1
              ? "success"
              : "muted"
      }
    >
      MGI = {level}
    </Badge>
  );
}
function ImageFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="space-y-3 p-4">
      <Message
        severity="warn"
        text="Không tải được ảnh chẩn đoán. Kiểm tra kết nối hoặc quyền truy cập rồi thử lại."
      />
      <Button
        type="button"
        variant="outline"
        onClick={onRetry}
        className="min-h-11"
      >
        Thử lại ảnh
      </Button>
    </div>
  );
}
function Panel({ meta }: { meta: DentAIMetadata }) {
  const [selectedImgIdx, setSelectedImgIdx] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [decodeError, setDecodeError] = useState(false);
  const currentImg = meta.images?.[selectedImgIdx] || meta.images?.[0];
  const url = sanitizeAnnotatedUrl(currentImg?.annotated_url);
  const sorted = (currentImg?.detections || []).slice().sort((a, b) => {
    const left = FDI_ORDER.indexOf(String(a.tooth_fdi)),
      right = FDI_ORDER.indexOf(String(b.tooth_fdi));
    if (left !== -1 && right !== -1) return left - right;
    if (left !== -1) return -1;
    if (right !== -1) return 1;
    return String(a.tooth_fdi).localeCompare(String(b.tooth_fdi));
  });
  function retry() {
    setDecodeError(false);
    setReload((value) => value + 1);
  }
  const fallback = <ImageFailure onRetry={retry} />;
  const pushedAt = meta.pushed_at
    ? new Date(meta.pushed_at).toLocaleString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  return (
    <>
      <Dialog
        open={Boolean(lightboxUrl)}
        onOpenChange={(open) => {
          if (!open) setLightboxUrl(null);
        }}
      >
        <DialogContent className="max-w-5xl max-h-[92dvh] overflow-y-auto [&_button]:min-h-11">
          <DialogHeader>
            <DialogTitle>Ảnh chẩn đoán phóng to</DialogTitle>
            <DialogDescription>
              Ảnh kết quả phân tích được tải theo quyền của tài khoản. Màu MGI
              giữ theo kết quả lâm sàng.
            </DialogDescription>
          </DialogHeader>
          {lightboxUrl && (
            <AuthenticatedImage
              key={`lightbox:${reload}`}
              apiBaseUrl={import.meta.env.VITE_API_BASE_URL || "/api/v1"}
              src={lightboxUrl}
              alt="Ảnh chẩn đoán phóng to"
              loadingFallback={
                <div aria-busy aria-label="Đang tải ảnh phóng to">
                  <SkeletonCard />
                </div>
              }
              errorFallback={fallback}
              className="max-h-[70dvh] w-full rounded-lg bg-foreground object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
      <Card>
        <CardContent className="space-y-4 p-4 [&_button]:min-h-11">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">Phân tích hình ảnh AI</h3>
              <p className="text-sm text-muted-foreground">
                dentAI
                {meta.dental_case_id ? ` · Ca #${meta.dental_case_id}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">Chuẩn MGI</Badge>
              {pushedAt && (
                <span className="text-xs text-muted-foreground">
                  {pushedAt}
                </span>
              )}
            </div>
          </div>
          {meta.images?.length > 1 && (
            <div className="space-y-2">
              <label
                htmlFor="clinical-image"
                className="block text-sm font-medium"
              >
                Ảnh đang xem
              </label>
              <Dropdown
                inputId="clinical-image"
                aria-label="Ảnh đang xem"
                value={selectedImgIdx}
                options={meta.images.map((image, index) => ({
                  value: index,
                  label: `Ảnh ${image.image_index + 1}`,
                }))}
                optionLabel="label"
                optionValue="value"
                className="w-full"
                onChange={(event) => {
                  setSelectedImgIdx(event.value);
                  setDecodeError(false);
                  setLightboxUrl(null);
                  setReload(0);
                }}
              />
            </div>
          )}
          {!currentImg ? (
            <Message
              severity="info"
              text="Không có dữ liệu ảnh trong hồ sơ này."
            />
          ) : (
            <>
              {url ? (
                <>
                  {decodeError ? (
                    fallback
                  ) : (
                    <AuthenticatedImage
                      key={`${url}:${reload}`}
                      apiBaseUrl={
                        import.meta.env.VITE_API_BASE_URL || "/api/v1"
                      }
                      src={url}
                      alt={`Ảnh chẩn đoán ${currentImg.image_index + 1}`}
                      loadingFallback={
                        <div aria-busy aria-label="Đang tải ảnh chẩn đoán">
                          <SkeletonCard />
                        </div>
                      }
                      errorFallback={fallback}
                      className="max-h-80 w-full rounded-lg bg-foreground object-contain"
                      onError={() => setDecodeError(true)}
                    />
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setLightboxUrl(url)}
                  >
                    <ZoomIn size={16} /> Phóng to ảnh
                  </Button>
                </>
              ) : (
                <Message
                  severity="info"
                  text="Chưa có ảnh phân tích để hiển thị."
                />
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {sorted.map((detection, index) => (
                  <Card key={`${detection.tooth_fdi}-${index}`}>
                    <CardContent className="space-y-2 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-sm font-semibold">
                          <span
                            aria-hidden
                            className="size-3 rounded-full"
                            style={{
                              backgroundColor:
                                MGI_COLORS[detection.mgi_level] ||
                                MGI_COLORS[0],
                            }}
                          />
                          Răng {detection.tooth_fdi}
                        </span>
                        <MgiPill level={detection.mgi_level} />
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {MGI_LABELS[detection.mgi_level] ||
                          `MGI ${detection.mgi_level}`}
                        {detection.match_score != null
                          ? ` · Khớp ${Math.round(detection.match_score * 100)}%`
                          : ""}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>
              {!sorted.length && (
                <Message
                  severity="info"
                  text="Chưa có dữ liệu phát hiện theo răng để hiển thị."
                />
              )}
              <Card>
                <CardContent className="space-y-2 p-4">
                  <h4 className="flex items-center gap-2 text-sm font-semibold">
                    <FileText size={16} /> Tóm tắt phân tích AI
                  </h4>
                  <p className="whitespace-pre-wrap break-words text-sm">
                    {currentImg.caption || "Chưa có mô tả lâm sàng cho ca này."}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Nội dung do AI tạo; bác sĩ kiểm tra lại.
                  </p>
                </CardContent>
              </Card>
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
export default function DentAIResultPanel({ meta }: { meta: DentAIMetadata }) {
  const { identity } = useUI();
  // Đổi nguồn ảnh/ca hoặc danh tính đóng cửa sổ và bỏ lỗi/lựa chọn của ca cũ.
  const sourceKey = JSON.stringify([
    meta.dental_case_id,
    meta.images?.map((image) => [image.image_index, image.annotated_url]),
  ]);
  return <Panel key={`${identity}:${sourceKey}`} meta={meta} />;
}
