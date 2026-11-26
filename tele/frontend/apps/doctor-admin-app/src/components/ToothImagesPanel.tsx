import { useEffect, useState, type ReactNode } from "react";
import { AuthenticatedImage, Badge, Button, Card, Dropdown, ImageViewer, Skeleton, type ImageViewerImage } from "@app/ui";
import { availableToothImages, currentToothImages, formatAnalysisTime, mgiMeanings, overallImageConfidence, type ToothImage } from "../lib/toothImages";
import type { PatientMedicalRecord } from "../lib/medicalRecordTimeline";
import type { ClinicalContextResponse } from "../lib/clinicalContext";

function ToothPhoto({ image, className, label }: { image: ToothImage; className: string; label: string }) {
  const [revision, setRevision] = useState(0);
  return <AuthenticatedImage key={image.annotated_url + revision} apiBaseUrl={import.meta.env.VITE_API_BASE_URL || "/api/v1"}
    src={image.annotated_url} alt={label} draggable={false} className={className}
    loadingFallback={<div role="status" aria-label="Đang tải ảnh răng" aria-busy="true" className="h-full min-h-11 w-full"><Skeleton aria-hidden="true" className="h-full min-h-11 w-full" /></div>}
    errorFallback={<div role="alert" className="relative z-10 flex h-full flex-col items-center justify-center gap-1 bg-muted p-1 text-center text-xs">
      <p>Không tải được ảnh</p><Button type="button" variant="outline" onClick={() => setRevision(value => value + 1)} className="min-h-11 min-w-11 px-2 text-xs" aria-label={`Thử lại ${label}`}>Thử lại</Button>
    </div>} />;
}

function Detections({ image }: { image: ToothImage }) {
  if (!image.detections.length) return null;
  return <section aria-label="Kết quả phân tích AI" className="space-y-2">
    <h4 className="text-xs font-semibold text-muted-foreground">Kết quả phân tích AI</h4>
    <ul className="space-y-2">{image.detections.map((item, index) => <li key={index} className="flex flex-wrap gap-2 rounded-[var(--radius)] border border-border p-2 text-xs">
      {item.tooth_fdi != null && <span>Răng FDI {item.tooth_fdi}</span>}
      {typeof item.mgi_level === "number" && <Badge variant="muted" title={mgiMeanings[item.mgi_level]}><span>MGI {item.mgi_level}</span>{mgiMeanings[item.mgi_level] && <span className="sr-only"> — {mgiMeanings[item.mgi_level]}</span>}</Badge>}
      {typeof item.match_score === "number" && Number.isFinite(item.match_score) && <span>Khớp {Math.round(item.match_score * 100)}%</span>}
    </li>)}</ul>
  </section>;
}

export default function ToothImagesPanel({ currentMeta, context, previousRecords, loading, error, onRetry, viewerHeaderExtra }: {
  currentMeta?: Record<string, any>;
  context?: ClinicalContextResponse | null;
  previousRecords: readonly PatientMedicalRecord[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  viewerHeaderExtra?: ReactNode;
}) {
  const images = currentToothImages(currentMeta, context);
  const history = previousRecords.flatMap(record => {
    const images = availableToothImages(record.ai_result_metadata);
    return images.length ? [{ record, images, date: formatAnalysisTime(record.created_at)?.split(" ")[0] }] : [];
  });
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [recordId, setRecordId] = useState<string | null>(null);
  const [oldIndex, setOldIndex] = useState(0);
  const [mode, setMode] = useState<"current" | "compare" | "history" | null>(null);
  const old = recordId ? history.find(item => item.record.id === recordId) : history[0];
  const current = images[selectedIndex] ?? images[0];
  const previous = old?.images[oldIndex] ?? old?.images[0];
  const analyzedAt = formatAnalysisTime(context?.ai_result?.analyzed_at ?? currentMeta?.pushed_at);
  const confidence = overallImageConfidence(context?.ai_result?.confidence_percent);
  const historySelectionAllowed = !recordId || history.some(item => item.record.id === recordId);
  const visibleMode = (mode === "compare" || mode === "history") && !historySelectionAllowed ? null : mode;
  useEffect(() => {
    if (!historySelectionAllowed) { setMode(null); setRecordId(null); setOldIndex(0); }
  }, [historySelectionAllowed]);

  function viewerImage(image: ToothImage | undefined, id: string, label: string): ImageViewerImage | null {
    return image ? { id, label, caption: image.caption, details: image.detections.length ? <Detections image={image} /> : undefined,
      renderImage: props => <ToothPhoto image={image} label={label} className={props.className} /> } : null;
  }
  function openPrevious(mode: "compare" | "history") {
    setRecordId(old?.record.id ?? null);
    setOldIndex(0);
    setMode(mode);
  }
  const recordLabel = old?.date ? `Hồ sơ ${old.date}` : "Hồ sơ trước";
  const oldImageControl = <div className="min-w-0 space-y-1">
    <label htmlFor="compare-image" className="text-xs font-medium">Ảnh trong hồ sơ</label>
    <Dropdown inputId="compare-image" ariaLabel="Chọn ảnh hồ sơ trước" value={oldIndex}
      options={old?.images.map((_, index) => ({ value: index, label: `Ảnh ${index + 1}` })) ?? []}
      onChange={event => setOldIndex(event.value)} className="min-h-11 w-full [&_.p-dropdown-label]:text-base" />
  </div>;
  const compareControls = <div className="grid min-w-0 grid-cols-1 gap-2 md:grid-cols-2">
    <div className="min-w-0 space-y-1"><label htmlFor="compare-record" className="text-xs font-medium">Hồ sơ trước</label>
      <Dropdown inputId="compare-record" ariaLabel={mode === "history" ? "Chọn hồ sơ trước" : "Chọn hồ sơ so sánh"} value={old?.record.id}
        options={history.map((item, index) => ({ value: item.record.id, label: item.date ? `Hồ sơ ${item.date}` : `Hồ sơ trước ${index + 1}` }))}
        onChange={event => { setRecordId(event.value); setOldIndex(0); }} className="min-h-11 w-full [&_.p-dropdown-label]:text-base" />
    </div>
    {oldImageControl}
  </div>;
  return <div className="space-y-3" data-tooth-images-panel>
    {loading ? <div aria-label="Đang tải ảnh răng" role="status" aria-busy="true" className="grid grid-cols-2 gap-3 xl:grid-cols-3">
      {[0, 1, 2, 3].map(index => <Card key={index} className="space-y-2 border border-border p-2"><Skeleton className="aspect-[4/3] w-full" /><Skeleton className="h-4 w-full" /></Card>)}
    </div> : error ? <Card role="alert" className="space-y-2 border border-border p-3">
      <p className="text-sm text-danger">Không tải được ảnh răng của ca này.</p><Button type="button" variant="outline" onClick={onRetry} className="min-h-11 whitespace-normal">Thử lại ảnh răng</Button>
    </Card> : <>
      {confidence !== undefined && <p className="text-xs text-muted-foreground">Độ tin cậy tổng thể: {confidence}%</p>}
      {images.length ? <div className="grid grid-cols-2 gap-3 xl:grid-cols-3" aria-label="Ảnh răng của ca hiện tại">
        {images.map((image, index) => <Card key={image.annotated_url + index} className="min-w-0 overflow-hidden border border-border" data-tooth-thumbnail>
          <div className="relative aspect-[4/3] overflow-hidden bg-muted">
            <ToothPhoto image={image} label={`Ảnh răng hiện tại ${index + 1}`} className="h-full w-full object-cover" />
            <Button type="button" variant="ghost" className="absolute inset-0 h-full w-full rounded-none p-0" aria-label={`Mở ảnh răng ${index + 1}`}
              onClick={() => { setSelectedIndex(index); setMode("current"); }}><span className="sr-only">Mở ảnh răng {index + 1}</span></Button>
          </div>
          <div className="space-y-2 p-2">
            {analyzedAt && <p className="text-xs text-muted-foreground">Phân tích lúc {analyzedAt}</p>}
            {image.detections.length > 0 && <Badge variant="primary" className="text-xs">{image.detections.length} phát hiện</Badge>}
          </div>
        </Card>)}
      </div> : <Card className="space-y-2 border border-border p-3" role="status"><p className="text-sm font-semibold">Chưa có ảnh răng cho ca này</p><p className="text-sm text-muted-foreground">Ảnh sẽ xuất hiện khi có kết quả phân tích cho lịch hẹn hiện tại.</p></Card>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={!current || !previous} onClick={() => openPrevious("compare")} className="min-h-11 whitespace-normal">So sánh với lần trước</Button>
        {previous && <Button type="button" variant="outline" onClick={() => openPrevious("history")}
          className="min-h-11 whitespace-normal">Xem ảnh lần trước</Button>}
      </div>
      {!history.length && <p className="text-xs text-muted-foreground">Chưa có ảnh trong hồ sơ trước để so sánh.</p>}
    </>}
    <ImageViewer open={visibleMode !== null} onOpenChange={open => { if (!open) setMode(null); }} headerExtra={viewerHeaderExtra}
      restoreFocusFallback={() => document.querySelector<HTMLElement>('.doctor-call-tabs [role="tab"][aria-selected="true"]')}
      image={visibleMode === "history" ? viewerImage(previous, `old:${old?.record.id}:${oldIndex}`, recordLabel)
        : visibleMode ? viewerImage(current, `current:${selectedIndex}`, "Hiện tại") : null}
      comparison={visibleMode === "compare" ? viewerImage(previous, `old:${old?.record.id}:${oldIndex}`, recordLabel) : undefined}
      controls={visibleMode === "compare" || visibleMode === "history" ? compareControls
        : current && history.length ? <Button type="button" variant="outline" onClick={() => openPrevious("compare")}
          className="min-h-11 whitespace-normal">So sánh với lần trước</Button> : undefined} />
  </div>;
}
