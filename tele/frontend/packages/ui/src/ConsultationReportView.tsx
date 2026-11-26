import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useAuthStore } from "@app/api-client";
import { A4Sheet } from "./A4Sheet";
import { AuthenticatedImage } from "./AuthenticatedImage";
import { AuthenticatedPdf } from "./AuthenticatedPdf";
import { Button } from "./Button";
import { Message } from "primereact/message";
import { SkeletonCard } from "./Skeleton";
import { useUI } from "./UIProvider";
import { ConsultationReportDocument, reportImageUrl } from "./ConsultationReportDocument";
import type { ReportSnapshot, ReportSource } from "./consultationReport";

const VERIFY_RECORD_TIMEOUT_MS = 15_000;

export interface ConsultationReportViewProps {
  open: boolean;
  onClose: () => void;
  source?: ReportSource | null;
  preview?: ReportSnapshot;
  hideUnsavedPreviewNotice?: boolean;
  pdfUrl?: string;
  legacyPdf?: boolean;
  apiBaseUrl: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onRefreshRecord?: (signal: AbortSignal) => Promise<ReportSource | null | undefined>;
  onSave?: () => Promise<void>;
  saving?: boolean;
}

export function ConsultationReportView({ open, onClose, source, preview, hideUnsavedPreviewNotice, pdfUrl, legacyPdf, apiBaseUrl,
  loading, error, onRetry, onRefreshRecord, onSave, saving = false }: ConsultationReportViewProps) {
  const { identity } = useUI();
  const revision = useAuthStore(state => state.revision);
  const savedTextHeading = useId();
  const [loadedImage, setLoadedImage] = useState("");
  const [reload, setReload] = useState(0);
  const [pdfFailure, setPdfFailure] = useState<{
    attempt: string;
    message: string;
    code?: string;
    refreshing?: boolean;
    source?: ReportSource | null;
    recordError?: string;
  } | null>(null);
  const refresh = useRef<AbortController | null>(null);
  const recordKey = source?.snapshot.recordId ?? pdfUrl;
  const attempt = JSON.stringify([identity, revision, recordKey, pdfUrl, reload]);
  const failedPdf = open && pdfFailure?.attempt === attempt ? pdfFailure : null;
  const verifiedSource = failedPdf ? failedPdf.source : source;
  const attachmentError = verifiedSource?.ready === false
    ? verifiedSource.error || "Chưa đồng bộ được ảnh AI đính kèm."
    : null;
  const inlineError = failedPdf?.message || attachmentError;
  const recordError = failedPdf?.recordError || error;
  const snapshot = inlineError && verifiedSource
    ? { ...verifiedSource.snapshot, aiRecord: null }
    : failedPdf ? undefined : preview ?? source?.snapshot;
  const currentPdfUrl = !loading && !recordError && !inlineError ? pdfUrl : undefined;
  const savedReport = preview ? undefined : source?.snapshot;
  const conclusion = savedReport?.doctorConclusion;
  const prescription = savedReport?.prescription;
  const imageUrl = snapshot ? reportImageUrl(snapshot) : "";

  useLayoutEffect(() => {
    setPdfFailure(null);
    return () => refresh.current?.abort();
  }, [open, attempt]);

  async function recoverSavedText(message: string, code?: string) {
    if (!open || !onRefreshRecord) return;
    refresh.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    refresh.current = controller;
    // Invalidate before a previous session can publish a result into the query cache.
    const unsubscribe = useAuthStore.subscribe(state => {
      if (state.revision !== revision) controller.abort();
    });
    const timeout = new DOMException("Quá thời gian xác minh quyền xem bệnh án.", "TimeoutError");
    const timer = setTimeout(() => controller.abort(timeout), VERIFY_RECORD_TIMEOUT_MS);
    // Bound the whole operation, including any time spent restoring the session.
    const cancelled = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    const failureState = { attempt, message, code };
    setPdfFailure({ ...failureState, refreshing: true });
    try {
      const fresh = await Promise.race([cancelled, onRefreshRecord(signal)]);
      signal.throwIfAborted();
      if (refresh.current !== controller || useAuthStore.getState().revision !== revision) return;
      if (!fresh || (source && fresh.snapshot.recordId !== source.snapshot.recordId)) {
        throw new Error("Không xác minh được bệnh án.");
      }
      setPdfFailure({ ...failureState, source: fresh });
    } catch (failure) {
      if (refresh.current !== controller || useAuthStore.getState().revision !== revision
        || (signal.aborted && signal.reason !== timeout)) return;
      const status = (failure as { response?: { status?: number } }).response?.status;
      const recordError = signal.reason === timeout ? "Quá thời gian xác minh quyền xem bệnh án. Vui lòng thử lại."
        : status === 401 ? "Không xác minh được phiên đăng nhập. Vui lòng thử lại."
        : status === 403 ? "Bạn không có quyền xem bệnh án này."
        : status === 404 ? "Không tìm thấy bệnh án."
        : "Không tải được bệnh án. Vui lòng thử lại.";
      setPdfFailure({ ...failureState, recordError });
    } finally {
      clearTimeout(timer);
      unsubscribe();
      if (refresh.current === controller) refresh.current = null;
    }
  }

  function retryPdf() {
    refresh.current?.abort();
    setPdfFailure(null);
    setReload(value => value + 1);
  }
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const latest = useRef(0);
  useEffect(() => { latest.current++; setSaveError(null); setLoadedImage(""); return () => { latest.current++; }; }, [open, source?.version, preview]);
  const busy = saving || pending;
  const imageReady = !imageUrl || loadedImage === imageUrl;
  const sourceError = recordError || inlineError;
  const full = !!snapshot?.patientInfo.fullName.trim() && !!snapshot?.doctorConclusion.trim();
  const missingPdf = failedPdf?.code === "pdf_object_missing" && !!verifiedSource;
  const replacePdf = missingPdf || (legacyPdf && !!currentPdfUrl);
  const showSave = !!onSave && !preview && (replacePdf || (!currentPdfUrl && !failedPdf));
  async function save() {
    if (!onSave || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true); setSaveError(null);
    const revision = latest.current;
    try {
      await onSave();
      if (missingPdf && latest.current === revision) retryPdf();
    }
    catch (failure) { if (latest.current === revision) setSaveError(failure instanceof Error ? failure.message : "PDF chưa được lưu. Vui lòng thử lại."); }
    finally { pendingRef.current = false; setPending(false); }
  }
  useEffect(() => { if (!open) setPending(false); }, [open]);
  return <A4Sheet open={open} onClose={onClose} toolbarTitle="Phiếu tư vấn A4" paper={false} busy={busy}
    hidePrint={!!currentPdfUrl} printDisabled={!!loading || !!sourceError || !full || !!preview || !imageReady}
    toolbarActions={<>
      {(currentPdfUrl || (failedPdf?.source && !recordError)) && <Button variant="outline" onClick={() => {
        if (!pdfUrl) onRetry?.();
        retryPdf();
      }}>Tải lại PDF</Button>}
      {showSave && <Button onClick={() => void save()} loading={busy}
        disabled={busy || !!loading || !!recordError || !!attachmentError || !full || (!replacePdf && !imageReady)}
        aria-label="Tạo và lưu PDF">{busy ? "Đang lưu PDF…" : legacyPdf && currentPdfUrl ? "Tạo PDF theo mẫu mới" : "Tạo lại PDF"}</Button>}
    </>}>
    {saveError && <Message severity="error" text={saveError} />}
    {loading ? <div aria-busy aria-label="Đang tải phiếu tư vấn"><SkeletonCard /></div>
      : recordError ? <div className="space-y-3"><Message severity="error" text={recordError} />{(failedPdf ? onRefreshRecord : onRetry) && <Button variant="outline" onClick={failedPdf ? () => void recoverSavedText(failedPdf.message, failedPdf.code) : onRetry}>{failedPdf ? "Thử lại xác minh" : "Thử lại phiếu tư vấn"}</Button>}</div>
      : currentPdfUrl ? <>
        {legacyPdf && <Message severity="info" text="Phiếu đã lưu — mẫu cũ. Xem lời dặn hiện tại trong bệnh án." />}
        {(conclusion?.trim() || prescription?.trim()) && <section aria-labelledby={savedTextHeading}
          className="a4-sheet-no-print mb-4 space-y-3 rounded-lg border border-border bg-card p-4 text-card-foreground">
          <h2 id={savedTextHeading} className="text-base font-semibold">Kết quả khám đã lưu</h2>
          {conclusion?.trim() && <div className="space-y-1">
            <h3 className="text-sm font-semibold">Kết luận của bác sĩ</h3>
            <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{conclusion}</p>
          </div>}
          {prescription?.trim() && <div className="space-y-1">
            <h3 className="text-sm font-semibold">Đơn thuốc / Lời dặn</h3>
            <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{prescription}</p>
          </div>}
        </section>}
        <AuthenticatedPdf key={`${currentPdfUrl}:${reload}`} src={currentPdfUrl} onLoadError={(message, code) => void recoverSavedText(message, code)}
          title="Phiếu tư vấn A4" className="h-[70dvh] w-full border-0" />
      </>
      : snapshot || inlineError ? <>
        {inlineError ? <div className="a4-sheet-no-print mb-4 space-y-3">
          <Message severity="error" text={inlineError} />
          {failedPdf?.refreshing && <p role="status">Đang kiểm tra quyền xem bệnh án…</p>}
          {!failedPdf && onRetry && <Button variant="outline" onClick={onRetry}>Thử lại phiếu tư vấn</Button>}
        </div> : (!preview || !hideUnsavedPreviewNotice) && <div className="a4-sheet-no-print mb-4"><Message severity={preview ? "warn" : "info"} text={preview ? "Bản xem trước chưa lưu. Hãy lưu kết luận để tạo phiếu chính thức." : "Chưa có PDF hợp lệ cho nội dung hiện tại. Bản xem trước lấy từ bệnh án đã lưu."} /></div>}
        {snapshot && <ReportPreview snapshot={snapshot} image={imageUrl ? <AuthenticatedImage key={`${source?.version}:${imageUrl}:${reload}`}
          apiBaseUrl={apiBaseUrl} src={imageUrl} alt="Ảnh phân tích AI đính kèm lịch hẹn"
          style={{ width: "100%", maxHeight: "70mm", objectFit: "contain" }}
          onLoad={() => setLoadedImage(imageUrl)} onError={() => setLoadedImage("")}
          loadingFallback={<p role="status">Đang tải ảnh AI…</p>}
          errorFallback={<div className="a4-sheet-no-print space-y-2"><p role="alert">Không tải được ảnh AI. Chưa thể in hoặc lưu PDF.</p><Button variant="outline" onClick={() => { setLoadedImage(""); setReload(value => value + 1); }}>Tải lại ảnh AI</Button></div>} /> : undefined} />}
      </> : <Message severity="info" text="Chưa có kết quả tư vấn cho lịch hẹn này." />}
  </A4Sheet>;
}

function ReportPreview({ snapshot, image }: { snapshot: ReportSnapshot; image?: React.ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ scale: 1, height: 1123 });
  const measure = useCallback(() => {
    if (!frame.current || !paper.current?.offsetWidth) return;
    const scale = Math.min(1, frame.current.clientWidth / paper.current.offsetWidth);
    setSize({ scale, height: paper.current.offsetHeight * scale });
  }, []);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    if (frame.current) observer.observe(frame.current);
    if (paper.current) observer.observe(paper.current);
    measure(); return () => observer.disconnect();
  }, [measure]);
  return <div ref={frame} className="report-preview-frame" style={{ position: "relative", width: "100%", height: size.height }}>
    <style>{`@media print {
      .report-preview-frame {height:auto!important;width:100%!important}
      .report-preview-scaled {position:static!important;transform:none!important}
      .consultation-report-document {width:100%!important;min-height:0!important;padding:0!important}
      .consultation-report-document > :not([data-report-text]) {break-inside:avoid}
      .consultation-report-document [data-report-heading] {break-after:avoid}
      .consultation-report-document [data-report-text] {orphans:3;widows:3}
    }`}</style>
    <div className="report-preview-scaled" style={{ position: "absolute", left: 0, top: 0, transform: `scale(${size.scale})`, transformOrigin: "top left" }}>
      <ConsultationReportDocument ref={paper} snapshot={snapshot} image={image} />
    </div>
  </div>;
}
