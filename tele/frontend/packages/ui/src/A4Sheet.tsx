import { useEffect, useId, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Dialog } from "primereact/dialog";
import { Button } from "./Button";
import { X, Printer } from "./DentAiIcons";
import { cn } from "./utils";
import { useUI } from "./UIProvider";

export interface A4SheetProps {
  open: boolean;
  onClose: () => void;
  toolbarTitle?: string;
  children: ReactNode;
  className?: string;
  printDisabled?: boolean;
  toolbarActions?: ReactNode;
  hidePrint?: boolean;
  busy?: boolean;
  paper?: boolean;
}
/** Giấy bệnh án giữ vùng cuộn riêng; Dialog quản lý portal, focus và Escape. */
export function A4Sheet({
  open,
  onClose,
  toolbarTitle = "Tờ A4",
  children,
  className,
  printDisabled = false,
  toolbarActions,
  hidePrint = false,
  busy = false,
  paper = true,
}: A4SheetProps) {
  const scroll = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const wasBusy = useRef(false);
  const titleId = useId();
  const { identity } = useUI();
  const printing = useRef(false);
  const generation = useRef(0);
  const blockPrint = printDisabled || busy;
  const latest = useRef({ open, blockPrint, identity });
  latest.current = { open, blockPrint, identity };
  useLayoutEffect(() => {
    if (open && wasBusy.current && !busy) closeButton.current?.focus({ preventScroll: true });
    wasBusy.current = open && busy;
  }, [open, busy]);
  useEffect(() => {
    generation.current++;
    return () => { generation.current++; };
  }, [open, identity]);
  async function print() {
    const paper = scroll.current;
    if (printing.current || !paper || !open || blockPrint) return;
    printing.current = true;
    const started = generation.current;
    try {
      await document.fonts.ready;
      if (started === generation.current && latest.current.open && !latest.current.blockPrint
        && latest.current.identity === identity && paper.isConnected && scroll.current === paper) window.print();
    } finally {
      printing.current = false;
    }
  }
  return (
    <Dialog
      visible={open}
      onHide={() => { if (!busy) onClose(); }}
      modal
      blockScroll
      draggable={false}
      resizable={false}
      dismissableMask={!busy}
      closeOnEscape={!busy}
      aria-label={toolbarTitle}
      aria-labelledby={titleId}
      showCloseIcon={false}
      onShow={() => scroll.current?.focus({ preventScroll: true })}
      header={
        <div className="a4-sheet-no-print flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-base font-semibold">
            {toolbarTitle}
          </h2>
          <div className="flex gap-2">
            {toolbarActions}
            {!hidePrint && <Button
              variant="outline"
              size="sm"
              onClick={() => void print()}
              disabled={printDisabled || busy}
              aria-label="In tờ A4"
              className="min-h-11"
            >
              <Printer size={16} />
              In
            </Button>}
            <Button
              ref={closeButton}
              variant="outline"
              size="icon"
              onClick={onClose}
              disabled={busy}
              aria-label="Đóng"
              className="size-11"
            >
              <X size={18} />
            </Button>
          </div>
        </div>
      }
      className={cn(
        "a4-sheet-dialog m-0 h-dvh max-h-dvh w-full max-w-full rounded-none md:h-[92dvh] md:max-h-[92dvh] md:w-[min(52rem,calc(100vw_-_2rem))] md:rounded-xl",
        className,
      )}
      headerClassName="a4-sheet-no-print shrink-0 border-b border-border p-4"
      contentClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
    >
      {/* Ngoại lệ in: chỉ giấy A4, không in mask, toolbar hoặc giao diện bên dưới. */}
      <style>{`
      .app-ui .a4-sheet-dialog { font-family: var(--font-sans); }
      .app-ui .a4-sheet-dialog :where(h1, h2, h3, h4) { font-family: inherit; }
      @page { size: A4 portrait; margin: 12mm 14mm 14mm; }
      @media print {
        html, body { height: auto !important; overflow: visible !important; background: white !important; }
        body > * { display: none !important; }
        body > .p-dialog-mask:has(.a4-sheet-dialog) { display: block !important; position: static !important; background: none !important; }
        .a4-sheet-dialog, .a4-sheet-dialog .p-dialog-content, .a4-sheet-scroll-area {
          display: block !important; position: static !important; transform: none !important;
          width: 100% !important; max-width: none !important; height: auto !important;
          max-height: none !important; overflow: visible !important; padding: 0 !important;
          margin: 0 !important; border: none !important; box-shadow: none !important;
          background: white !important;
        }
        #a4-sheet-print-area { background: white !important; padding: 0 !important; border: none !important; box-shadow: none !important; min-height: 0 !important; }
        .a4-sheet-no-print { display: none !important; }
        #a4-sheet-print-area[data-print-blocked] { display: none !important; }
      }
    `}</style>
      <div
        ref={scroll}
        tabIndex={0}
        role="region"
        aria-label={`Nội dung ${toolbarTitle}`}
        className="a4-sheet-scroll-area min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain bg-muted p-3 md:p-6"
      >
        <div
          id="a4-sheet-print-area"
          data-print-blocked={!hidePrint && blockPrint ? "" : undefined}
          className={paper ? "min-h-[50rem] w-full break-words rounded-sm border border-border bg-card px-4 py-6 text-card-foreground shadow-sm sm:px-10 sm:py-10" : "w-full min-w-0"}
        >
          {children}
        </div>
      </div>
    </Dialog>
  );
}
