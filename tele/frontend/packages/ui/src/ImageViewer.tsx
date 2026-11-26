import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button } from "./Button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./Dialog";
import { initialImageViewport, limitImageViewport, pinchImageViewport, zoomImageViewport, type ImageViewport, type ViewportPoint } from "./imageViewport";
import "./ImageViewer.css";

export interface ImageViewerImage {
  id: string;
  label: string;
  caption?: string | null;
  details?: ReactNode;
  renderImage: (props: { className: string }) => ReactNode;
  /** Reserved for future source-backed overlays. No overlay toggle is rendered. */
  overlay?: ReactNode;
}
export interface ImageViewerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  image: ImageViewerImage | null;
  comparison?: ImageViewerImage | null;
  controls?: ReactNode;
  headerExtra?: ReactNode;
  restoreFocusFallback?: () => HTMLElement | null;
}

function ImagePane({ image, comparison }: { image: ImageViewerImage; comparison?: boolean }) {
  const [view, setView] = useState<ImageViewport>(initialImageViewport);
  const current = useRef(view);
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, ViewportPoint>());
  const gesture = useRef<{ view: ImageViewport; center: ViewportPoint; distance: number } | null>(null);
  function update(next: ImageViewport) { current.current = next; setView(next); }
  function bounds() { const rect = stage.current?.getBoundingClientRect(); return { width: rect?.width ?? 0, height: rect?.height ?? 0 }; }
  function zoom(factor: number, anchor = { x: 0, y: 0 }) { update(zoomImageViewport(current.current, factor, anchor, bounds())); }
  function reset() { update(initialImageViewport); }
  function localPoint(x: number, y: number) {
    const rect = stage.current!.getBoundingClientRect();
    return { x: x - rect.left - rect.width / 2, y: y - rect.top - rect.height / 2 };
  }
  function measureGesture() {
    const points = [...pointers.current.values()];
    if (!points.length) { gesture.current = null; return; }
    const a = points[0]!;
    const b = points[1];
    gesture.current = { view: current.current,
      center: b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a,
      distance: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 };
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as Element).closest("button,a")) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, localPoint(event.clientX, event.clientY));
    measureGesture();
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return;
    pointers.current.set(event.pointerId, localPoint(event.clientX, event.clientY));
    const points = [...pointers.current.values()];
    const a = points[0]!;
    const b = points[1];
    const start = gesture.current;
    const center = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
    if (b && start.distance > 0) update(pinchImageViewport(start.view, Math.hypot(a.x - b.x, a.y - b.y) / start.distance, start.center, center, bounds()));
    else update(limitImageViewport({ ...start.view, x: start.view.x + center.x - start.center.x, y: start.view.y + center.y - start.center.y }, bounds()));
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    measureGesture();
  }
  function key(event: KeyboardEvent<HTMLElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (["+", "="].includes(event.key)) { event.preventDefault(); zoom(1.25); }
    else if (event.key === "-") { event.preventDefault(); zoom(0.8); }
    else if (event.key === "Home") { event.preventDefault(); reset(); }
    else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      update(limitImageViewport({ ...current.current, x: current.current.x + (event.key === "ArrowLeft" ? 32 : event.key === "ArrowRight" ? -32 : 0), y: current.current.y + (event.key === "ArrowUp" ? 32 : event.key === "ArrowDown" ? -32 : 0) }, bounds()));
    }
  }
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom(Math.exp(-Math.max(-200, Math.min(200, event.deltaY)) * 0.004), localPoint(event.clientX, event.clientY));
    };
    node.addEventListener("wheel", wheel, { passive: false });
    const observer = new ResizeObserver(() => update(limitImageViewport(current.current, bounds())));
    observer.observe(node);
    return () => { node.removeEventListener("wheel", wheel); observer.disconnect(); };
  }, []);

  return <section className="image-viewer-pane" aria-label={image.label} onKeyDown={key}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">{image.label}</h3>
      <div className="flex items-center gap-1" aria-label={`Điều khiển ${image.label}`}>
        <Button type="button" variant="outline" onClick={() => zoom(0.8)} disabled={view.scale <= 1} aria-label={`Thu nhỏ ${image.label}`} className="min-h-11 min-w-11 p-2 text-base">−</Button>
        <output aria-label={`Mức phóng ${image.label}`} className="px-2 text-xs">{Math.round(view.scale * 100)}%</output>
        <Button type="button" variant="outline" onClick={() => zoom(1.25)} disabled={view.scale >= 6} aria-label={`Phóng to ${image.label}`} className="min-h-11 min-w-11 p-2 text-base">+</Button>
        <Button type="button" variant="ghost" onClick={reset} aria-label={`Đặt lại ${image.label}`} className="min-h-11 min-w-11 px-2 text-xs">Đặt lại</Button>
      </div>
    </div>
    <div ref={stage} tabIndex={0} role="region" aria-label={`Ảnh ${image.label}: kéo để di chuyển, + hoặc - để thu phóng`}
      data-image-viewport={image.id} data-scale={view.scale} data-pan-x={view.x} data-pan-y={view.y}
      className="image-viewer-viewport touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
      <div className="absolute inset-0 select-none" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: "center" }}>
        {image.renderImage({ className: "pointer-events-none h-full w-full object-contain" })}{image.overlay}
      </div>
    </div>
    {(image.caption || image.details || comparison) && <div className="image-viewer-details space-y-3 text-sm">
      {image.caption && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{image.caption}</p>}
      {image.details}
    </div>}
  </section>;
}

/** Rendering/authentication is supplied by the caller. Dialog manages the modal focus trap. */
export function ImageViewer({ open, onOpenChange, image, comparison, controls, headerExtra, restoreFocusFallback }: ImageViewerProps) {
  const wasOpen = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const fallback = useRef(restoreFocusFallback);
  fallback.current = restoreFocusFallback;
  if (open && !wasOpen.current) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  wasOpen.current = open;
  useEffect(() => {
    if (open || !returnFocus.current) return;
    const frame = requestAnimationFrame(() => {
      const trigger = returnFocus.current;
      const canRestoreTrigger = trigger && trigger !== document.body && trigger.isConnected
        && trigger.checkVisibility() && !trigger.matches(':disabled,[aria-disabled="true"]');
      const target = canRestoreTrigger ? trigger : fallback.current?.();
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="image-viewer max-w-6xl [&_button]:min-h-11 [&_button]:min-w-11" dismissableMask={false}>
      <DialogHeader>
        <div className="flex flex-wrap items-center justify-between gap-2"><DialogTitle>{comparison ? "So sánh ảnh răng" : "Ảnh răng"}</DialogTitle>{headerExtra}</div>
        <DialogDescription>Cuộn hoặc chụm hai ngón để thu phóng; kéo để di chuyển. Phím + / −, Home để đặt lại, Esc để đóng.</DialogDescription>
      </DialogHeader>
      {controls && <div className="shrink-0 pb-3">{controls}</div>}
      <div className={`image-viewer-body ${comparison ? "image-viewer-comparison" : ""}`}>
        {image && <ImagePane key={image.id} image={image} comparison={!!comparison} />}
        {comparison && <ImagePane key={comparison.id} image={comparison} comparison />}
      </div>
    </DialogContent>
  </Dialog>;
}
