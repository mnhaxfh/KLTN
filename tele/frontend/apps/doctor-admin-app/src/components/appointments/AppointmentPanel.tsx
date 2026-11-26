import { useEffect, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Sidebar, X } from "@app/ui";

/** Sidebar dùng portal; bổ sung khóa nền và giữ vòng focus như DentAiShell. */
export function AppointmentPanel({
  title,
  children,
  onClose,
  footer,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
}) {
  const previousFocus = useRef(
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  useEffect(() => {
    const root = document.getElementById("root");
    const trigger = previousFocus.current;
    const wasInert = root?.inert ?? false;
    if (root) root.inert = true;
    return () => {
      if (root) root.inert = wasInert;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  function trapFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const elements = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled),a[href],input:not(:disabled),[tabindex]:not([tabindex="-1"])',
      ),
    ).filter(
      (element) => element.tabIndex >= 0 && element.getClientRects().length > 0,
    );
    const first = elements[0],
      last = elements[elements.length - 1];
    if (!first) {
      event.preventDefault();
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
  return (
    <Sidebar
      visible
      position="right"
      onHide={onClose}
      modal
      blockScroll
      aria-label={title}
      role="dialog"
      aria-modal="true"
      ariaCloseLabel="Đóng"
      onKeyDown={trapFocus}
      header={<h2 className="text-base font-semibold">{title}</h2>}
      closeIcon={<X size={18} />}
      className="w-full max-w-full md:w-[30rem] [&_.p-sidebar-close]:size-11 [&_.p-sidebar-close]:shrink-0 [&_.p-sidebar-content]:flex [&_.p-sidebar-content]:min-h-0 [&_.p-sidebar-content]:flex-1 [&_.p-sidebar-content]:flex-col [&_.p-sidebar-content]:overflow-hidden [&_.p-sidebar-content]:p-0"
    >
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5"
        tabIndex={0}
        role="region"
        aria-label={`Nội dung ${title}`}
      >
        {children}
      </div>
      {footer && (
        <div className="shrink-0 border-t border-border p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {footer}
        </div>
      )}
    </Sidebar>
  );
}
