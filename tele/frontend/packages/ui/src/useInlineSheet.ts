import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";

/** In-place modal behavior: no portal, no replacement of the editor or video tree. */
export function useInlineSheet(root: RefObject<HTMLElement | null>, open: boolean, close: () => void, initialFocus: RefObject<HTMLElement | null>) {
  const opener = useRef<HTMLElement | null>(null);
  const latestClose = useRef(close);
  latestClose.current = close;
  useLayoutEffect(() => {
    if (!open || !root.current) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const changed: Array<{ node: HTMLElement; inert: boolean }> = [];
    let child: HTMLElement = root.current;
    while (child.parentElement && child !== document.body) {
      for (const sibling of child.parentElement.children) {
        if (sibling !== child && sibling instanceof HTMLElement) { changed.push({ node: sibling, inert: sibling.inert }); sibling.inert = true; }
      }
      child = child.parentElement;
    }
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => initialFocus.current?.focus({ preventScroll: true }));
    return () => {
      cancelAnimationFrame(frame);
      for (const entry of changed) entry.node.inert = entry.inert;
      document.body.style.overflow = overflow;
      requestAnimationFrame(() => { if (opener.current?.isConnected && opener.current.checkVisibility()) opener.current.focus({ preventScroll: true }); });
    };
  }, [open, root, initialFocus]);
  return (event: KeyboardEvent<HTMLElement>) => {
    if (!open) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); latestClose.current(); return; }
    if (event.key !== "Tab" || !root.current) return;
    const elements = [...root.current.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],textarea:not(:disabled),input:not(:disabled),[tabindex="0"]')].filter(node => node.tabIndex >= 0 && node.checkVisibility());
    const first = elements[0], last = elements[elements.length - 1];
    if (!first) { event.preventDefault(); return; }
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last!.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
}
