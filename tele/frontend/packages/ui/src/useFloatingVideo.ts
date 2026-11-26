import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { clampPip, nearestPipCorner, pipCornerPoint, pipCorners, type PipBounds, type PipCorner } from "./pipPosition";

/** Presentation only: update CSS coordinates on the existing video frame. */
export function useFloatingVideo(frame: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [corner, setCorner] = useState<PipCorner>("top-right");
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; startX: number; startY: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const bounds = useCallback((): PipBounds => {
    const node = frame.current;
    const viewport = window.visualViewport;
    const width = viewport?.width ?? innerWidth, height = viewport?.height ?? innerHeight;
    const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
    const style = node ? getComputedStyle(node) : null;
    const safe = (property: string) => parseFloat(style?.getPropertyValue(property) ?? "0") || 0;
    const controlsBottom = node?.closest(".call-stage-consultation")?.querySelector(".call-controls")?.getBoundingClientRect().bottom ?? top + 56;
    const conclusionTop = document.querySelector(".doctor-call-notes .conclusion-panel")?.getBoundingClientRect().top ?? top + height;
    const minX = left + safe("scroll-margin-left") + 12;
    const safeTop = top + safe("scroll-margin-top") + 12;
    const maxY = Math.max(safeTop, Math.min(top + height - safe("scroll-margin-bottom"), conclusionTop) - 12 - (node?.offsetHeight ?? 77));
    const minY = Math.min(maxY, Math.max(safeTop, controlsBottom + 12));
    return { left: minX, top: minY,
      right: Math.max(minX, left + width - safe("scroll-margin-right") - 12 - (node?.offsetWidth ?? 136)),
      bottom: maxY };
  }, [frame]);
  useLayoutEffect(() => {
    if (!enabled) return;
    const place = () => { if (matchMedia("(max-width: 767px)").matches) setPosition(pipCornerPoint(corner, bounds())); };
    place();
    window.addEventListener("resize", place);
    visualViewport?.addEventListener("resize", place);
    visualViewport?.addEventListener("scroll", place);
    const observer = new ResizeObserver(place);
    const conclusion = document.querySelector(".doctor-call-notes .conclusion-panel");
    if (conclusion) observer.observe(conclusion);
    return () => { window.removeEventListener("resize", place); visualViewport?.removeEventListener("resize", place); visualViewport?.removeEventListener("scroll", place); observer.disconnect(); };
  }, [enabled, corner, bounds]);
  function down(event: PointerEvent<HTMLDivElement>) {
    if (!enabled || !matchMedia("(max-width: 767px)").matches || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: position.x, y: position.y, startX: event.clientX, startY: event.clientY, moved: false };
    suppressClick.current = false;
    setDragging(true);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.startX, dy = event.clientY - start.startY;
    if (Math.hypot(dx, dy) > 4) start.moved = true;
    setPosition(clampPip({ x: start.x + dx, y: start.y + dy }, bounds()));
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const next = clampPip({ x: start.x + event.clientX - start.startX, y: start.y + event.clientY - start.startY }, bounds());
    const snapped = nearestPipCorner(next, bounds());
    suppressClick.current = start.moved;
    setCorner(snapped); setPosition(pipCornerPoint(snapped, bounds())); setDragging(false); drag.current = null;
  }
  return { position, corner, dragging, down, move, up,
    consumeClick: (detail: number) => { const suppressed = detail !== 0 && suppressClick.current; suppressClick.current = false; return suppressed; },
    cycleCorner: () => setCorner(value => pipCorners[(pipCorners.indexOf(value) + 1) % pipCorners.length]!),
  };
}
