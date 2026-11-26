import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "./Button";
import { Textarea } from "./Input";
import { Card } from "./Card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./Dialog";
import { CircleCheck, Eye, FileText, Stethoscope } from "./DentAiIcons";
import { useUI } from "./UIProvider";
import { cn } from "./utils";
import { useInlineSheet } from "./useInlineSheet";
import { SkeletonText } from "./Skeleton";
import "./ConclusionPanel.css";

export interface ConclusionPanelProps {
  value: string;
  onChange: (value: string) => void;
  onSave: () => void | Promise<void>;
  onSaveConfirmingChange?: (confirming: boolean) => void;
  onPreview: () => void;
  disabled?: boolean;
  saveDisabled?: boolean;
  saving?: boolean;
  saved?: boolean;
  finishAndReturn?: boolean;
  saveError?: string | null;
  validationError?: string;
  isAiDraft?: boolean;
  draftSavedAt?: number | null;
  draftError?: string | null;
  onRetryDraft?: () => void;
  recovery?: { timestamp: number; onRestore: () => void; onDiscard: () => void };
  onSummarize?: (mode: "replace" | "append") => void;
  summarizing?: boolean;
  hasTranscript?: boolean;
  summarizeError?: string | null;
  onInsertAllSuggestions?: () => void;
  insertAllSuggestionsDisabled?: boolean;
  saveHint?: string;
  className?: string;
  mobileSheet?: boolean;
  loading?: boolean;
  loadError?: string | null;
  onRetryLoad?: () => void;
}

function draftTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString("vi-VN", {
    hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh",
  });
}

/** Controlled editor: persistence and completion remain in the calling app. */
export function ConclusionPanel(props: ConclusionPanelProps) {
  const { value, onChange, disabled, saving, saved, saveError, isAiDraft, draftSavedAt,
    draftError, onRetryDraft, recovery, onSummarize, summarizing, hasTranscript, summarizeError } = props;
  const { confirm } = useUI();
  const id = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const saveLock = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [summaryConfirmation, setSummaryConfirmation] = useState(false);
  const [mobile, setMobile] = useState(() => !!props.mobileSheet && matchMedia("(max-width: 767px)").matches);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [viewport, setViewport] = useState({ height: innerHeight, bottom: 0 });
  const sheet = useRef<HTMLElement>(null);
  const sheetDrag = useRef<number | null>(null);
  const sheetExpanded = !!props.mobileSheet && mobile && sheetOpen;
  const closeSheet = () => { if (!confirming && !summaryConfirmation) setSheetOpen(false); };
  const sheetKey = useInlineSheet(sheet, sheetExpanded, closeSheet, textarea);
  const editorDisabled = disabled || summarizing;
  useLayoutEffect(() => {
    if (!sheetExpanded) return;
    if (props.loading || props.loadError) sheet.current?.querySelector<HTMLElement>('[aria-label="Đóng kết luận"]')?.focus({ preventScroll: true });
    else textarea.current?.focus({ preventScroll: true });
  }, [sheetExpanded, props.loading, props.loadError]);

  useLayoutEffect(() => {
    if (!props.mobileSheet) return;
    const media = matchMedia("(max-width: 767px)");
    const update = () => {
      setMobile(media.matches);
      const visible = visualViewport;
      setViewport({ height: visible?.height ?? innerHeight, bottom: Math.max(0, innerHeight - (visible?.height ?? innerHeight) - (visible?.offsetTop ?? 0)) });
      if (document.activeElement === textarea.current) requestAnimationFrame(() => textarea.current?.scrollIntoView({ block: "nearest" }));
    };
    update(); media.addEventListener("change", update); window.addEventListener("resize", update);
    visualViewport?.addEventListener("resize", update); visualViewport?.addEventListener("scroll", update);
    return () => { media.removeEventListener("change", update); window.removeEventListener("resize", update); visualViewport?.removeEventListener("resize", update); visualViewport?.removeEventListener("scroll", update); };
  }, [props.mobileSheet]);

  useLayoutEffect(() => {
    const element = textarea.current;
    if (!element) return;
    const resize = () => {
      const style = getComputedStyle(element);
      const line = parseFloat(style.lineHeight) || 24;
      const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const border = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      element.style.height = "auto";
      element.style.height = `${Math.min(line * 8 + padding + border, Math.max(line * 2 + padding + border, element.scrollHeight + border))}px`;
    };
    resize();
    // Observe width only: changing the textarea height must not cause a resize loop.
    let width = element.getBoundingClientRect().width;
    const observer = new ResizeObserver(entries => {
      const next = entries[0]?.contentRect.width;
      if (next !== undefined && next !== width) { width = next; resize(); }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [value]);

  function requestSummary() {
    if (value.trim()) setSummaryConfirmation(true);
    else onSummarize?.("replace");
  }

  async function requestSave() {
    if (saveLock.current || props.saveDisabled || saving || !value.trim()) return;
    saveLock.current = true;
    setConfirming(true);
    props.onSaveConfirmingChange?.(true);
    try {
      const accepted = await confirm({
        header: "Lưu kết luận và hoàn tất ca khám?",
        message: props.finishAndReturn
          ? "Lưu kết luận, hoàn tất lịch hẹn và kết thúc phòng tư vấn nếu đang gọi. Sau khi máy chủ xác nhận, bạn sẽ trở về lịch hẹn."
          : "Lịch hẹn sẽ chuyển sang trạng thái hoàn tất. Lưu kết luận không kết thúc cuộc gọi video.",
        acceptLabel: "Lưu & hoàn tất ca", rejectLabel: "Kiểm tra lại",
      });
      if (accepted && !latest.current.saveDisabled && !latest.current.saving && latest.current.value.trim()) {
        await latest.current.onSave();
      }
    } finally {
      saveLock.current = false;
      setConfirming(false);
      props.onSaveConfirmingChange?.(false);
    }
  }

  return <Card data-mobile-sheet={!!props.mobileSheet} data-sheet-open={sheetExpanded} className={cn("conclusion-panel shrink-0 border-t border-border bg-card text-foreground [&_button]:min-h-11 [&_button]:min-w-11 [&_button]:whitespace-normal", props.className)}
    style={{ "--sheet-viewport-height": `${viewport.height}px`, "--sheet-viewport-bottom": `${viewport.bottom}px` } as CSSProperties}>
    {sheetExpanded && <div className="conclusion-sheet-mask" aria-hidden="true" />}
    <section ref={sheet} role={sheetExpanded ? "dialog" : undefined} aria-modal={sheetExpanded || undefined} aria-labelledby={`${id}-title`}
      aria-describedby={sheetExpanded ? `${id}-status` : undefined} onKeyDown={sheetKey}
      className="conclusion-section space-y-1 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {props.mobileSheet && <Button type="button" variant="ghost" className="conclusion-drag-handle h-auto min-h-11 w-full touch-none p-0" aria-label="Thu gọn kết luận"
        onClick={closeSheet} onPointerDown={event => { sheetDrag.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerUp={event => { if (sheetDrag.current !== null && event.clientY - sheetDrag.current > 48) closeSheet(); sheetDrag.current = null; }}><span aria-hidden="true" className="h-1 w-8 rounded-full bg-muted-foreground" /></Button>}
      <div className="conclusion-header flex flex-wrap items-center justify-between gap-x-2">
        <div className="conclusion-title-status flex min-h-11 max-w-full shrink-0 flex-col justify-center">
          <h2 id={`${id}-title`} className="flex items-center gap-2 text-sm font-semibold leading-5">
            <Stethoscope className="size-4 shrink-0 text-primary" aria-hidden="true" />Kết luận của bác sĩ
          </h2>
          <div data-conclusion-announcer id={`${id}-status`} className="text-xs leading-4 text-muted-foreground" aria-live="polite" aria-atomic="true">
            {props.loading ? "Đang tải kết luận…" : props.loadError ? "Chưa tải được kết luận. Vui lòng thử lại." : saveError ? (saved ? "Đã lưu kết luận; chưa hoàn tất cuộc gọi." : "Chưa xác nhận lưu kết luận. Kiểm tra thông báo và thử lại.") : recovery ? `Có bản nháp lúc ${draftTime(recovery.timestamp)} cần khôi phục` : draftError ? <div className="flex flex-wrap items-center gap-2"><span>{draftError}</span><Button type="button" variant="ghost" size="sm" onClick={onRetryDraft}>Thử lại lưu nháp</Button></div>
              : saved ? <span className="text-success">Đã lưu kết luận vào hồ sơ bệnh án</span>
                : draftSavedAt ? `Đã lưu nháp ${draftTime(draftSavedAt)}` : "Nội dung sẽ lưu vào hồ sơ và tờ A4."}
          </div>
        </div>
        {props.mobileSheet && <Button type="button" variant="ghost" className="conclusion-expand min-h-11 min-w-11 px-2 text-xs" aria-expanded={sheetExpanded} aria-controls={`${id}-editor`}
          onClick={() => sheetExpanded ? closeSheet() : setSheetOpen(true)} aria-label={sheetExpanded ? "Đóng kết luận" : "Mở kết luận"}>{sheetExpanded ? "Đóng" : "Mở"}</Button>}
        {onSummarize && <Button type="button" variant="ghost" size="sm" disabled={editorDisabled || !hasTranscript}
          loading={summarizing} onClick={requestSummary} className="conclusion-summary h-auto p-2 text-xs" aria-label="Tóm tắt từ transcript" title="Tóm tắt từ transcript">
          <FileText className="size-4 shrink-0" aria-hidden="true" /><span className="sr-only xl:not-sr-only">{summarizing ? "Đang tóm tắt…" : "Tóm tắt từ transcript"}</span>
        </Button>}
        {props.onInsertAllSuggestions && <Button type="button" variant="soft" size="sm"
          disabled={editorDisabled || props.insertAllSuggestionsDisabled} onClick={() => props.onInsertAllSuggestions?.()}
          className="conclusion-insert-suggestions h-auto px-2 text-xs">Dùng toàn bộ gợi ý</Button>}
      </div>
      {recovery && <div className="conclusion-recovery flex flex-wrap items-center gap-2 rounded-[var(--radius)] bg-primary-soft p-2 text-xs">
        <Button type="button" variant="ghost" size="sm" disabled={editorDisabled} onClick={() => { if (mobile) setSheetOpen(true); recovery.onRestore(); }} className="h-auto p-2 text-left text-primary">
          Khôi phục bản nháp lúc {draftTime(recovery.timestamp)}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={recovery.onDiscard} className="h-auto p-2">Bỏ bản nháp</Button>
      </div>}
      {props.loadError && <div className="conclusion-recovery flex flex-wrap items-center gap-2 text-xs text-danger"><span>{props.loadError}</span><Button type="button" variant="outline" onClick={props.onRetryLoad} className="min-h-11 text-xs">Thử lại kết luận</Button></div>}
      <div id={`${id}-editor`} aria-busy={props.loading || undefined} className="conclusion-editor space-y-1">
      {props.loading && <div aria-label="Đang tải nội dung kết luận" className="space-y-2 py-3"><div aria-hidden="true"><SkeletonText lines={3} /></div></div>}
      {isAiDraft && <p className="text-xs text-warning">Bản nháp do AI gợi ý — bác sĩ kiểm tra lại</p>}
      <label className="sr-only" htmlFor={`${id}-text`}>Kết luận của bác sĩ</label>
      <Textarea ref={textarea} id={`${id}-text`} rows={2} value={value} disabled={disabled} error={props.validationError}
        onChange={event => onChange(event.target.value)} placeholder="Nhập kết luận và hướng điều trị…"
        className={cn("conclusion-panel-textarea min-h-0 resize-none overflow-y-auto px-2 py-1 text-base leading-5", props.loading && "hidden")}
        aria-describedby={`${id}-status`} />
      {summarizeError && <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-danger">
        <span className="min-w-0 flex-1 break-words">Lỗi tóm tắt: {summarizeError}</span>
        <Button type="button" variant="outline" size="sm" disabled={editorDisabled || !hasTranscript} onClick={requestSummary}>Thử lại</Button>
      </div>}
      {saveError && <p role="alert" className="text-sm text-danger">{saveError}</p>}
      {!props.finishAndReturn && !value.trim() && !props.loading && !props.loadError && <p className="text-xs text-muted-foreground">Nhập kết luận hoặc chèn gợi ý, rồi kiểm tra trước khi lưu.</p>}
      {props.saveHint && <p className="text-xs text-muted-foreground">{props.saveHint}</p>}
      </div>
      <div className="conclusion-actions flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={props.onPreview} className="conclusion-preview h-auto gap-2 px-3 text-xs">
          <Eye className="size-4 shrink-0" aria-hidden="true" />{props.finishAndReturn ? "Lưu phiếu tư vấn" : "Xem trước A4"}
        </Button>
        <Button type="button" onClick={() => void requestSave()} loading={saving} disabled={props.saveDisabled || saving || confirming || !value.trim()}
          aria-label={saving ? "Đang lưu…" : props.finishAndReturn ? "Hoàn tất ca" : "Lưu kết luận & hoàn tất ca"}
          title={props.finishAndReturn ? "Lưu kết luận, kết thúc phòng tư vấn và về lịch hẹn" : undefined}
          className="conclusion-save h-auto min-w-0 flex-1 gap-2 px-3 text-xs font-semibold">
          <CircleCheck className="size-4 shrink-0" aria-hidden="true" />{saving ? "Đang xử lý…" : props.finishAndReturn
            ? <span>Hoàn tất ca</span>
            : <><span className="whitespace-nowrap md:hidden">Lưu &amp; hoàn tất</span><span className="hidden whitespace-nowrap md:inline">Lưu kết luận &amp; hoàn tất ca</span></>}
        </Button>
      </div>
    </section>
    <Dialog open={summaryConfirmation} onOpenChange={setSummaryConfirmation}>
      <DialogContent className="[&_button]:min-h-11">
        <DialogHeader><DialogTitle>Tóm tắt vào chẩn đoán</DialogTitle><DialogDescription>Ô kết luận đã có nội dung. Chọn cách đưa bản nháp AI vào trước khi bác sĩ kiểm tra lại.</DialogDescription></DialogHeader>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setSummaryConfirmation(false)}>Hủy</Button>
          <Button type="button" variant="outline" disabled={editorDisabled} onClick={() => { setSummaryConfirmation(false); onSummarize?.("append"); }}>Chèn vào cuối</Button>
          <Button type="button" disabled={editorDisabled} onClick={() => { setSummaryConfirmation(false); onSummarize?.("replace"); }}>Thay thế</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </Card>;
}
