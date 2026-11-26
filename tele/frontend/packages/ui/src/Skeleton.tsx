// packages/ui/src/Skeleton.tsx
// DESIGN.md §7 rule 4 — loading state dùng skeleton.
// Pulse animation, màu --muted (không dùng bg-gray-* thô).
import * as React from "react";
import { Skeleton as PrimeSkeleton } from "primereact/skeleton";
import { cn } from "./utils";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Bo tròn hoàn toàn — dùng cho avatar */
  circle?: boolean;
}

const Skeleton = React.forwardRef<HTMLDivElement, SkeletonProps>(
  ({ className, circle, ...props }, ref) => {
    const prime = React.useRef<PrimeSkeleton>(null);
    React.useImperativeHandle(ref, () => prime.current!.getElement()!, []);
    return (
    <PrimeSkeleton
      ref={prime}
      width="" height="" shape={circle ? "circle" : "rectangle"}
      role="status"
      aria-label="Đang tải..."
      className={cn(
        "bg-muted",
        circle ? "rounded-full" : "rounded-[var(--radius)]",
        className
      )}
      {...props}
    />
    );
  }
);
Skeleton.displayName = "Skeleton";

// ── Skeleton presets cho các trường hợp phổ biến ──────────────────────────

/** Skeleton dòng văn bản */
const SkeletonText = ({
  lines = 1,
  className,
}: {
  lines?: number;
  className?: string;
}) => (
  <div className={cn("flex flex-col gap-2", className)}>
    {Array.from({ length: lines }).map((_, i) => (
      <Skeleton
        key={i}
        className="h-4"
        style={{ width: i === lines - 1 && lines > 1 ? "70%" : "100%" }}
      />
    ))}
  </div>
);
SkeletonText.displayName = "SkeletonText";

/** Skeleton card chuẩn */
const SkeletonCard = ({ className }: { className?: string }) => (
  <div
    className={cn(
      "rounded-[var(--radius)] border border-border bg-card p-4 md:p-5",
      className
    )}
  >
    <div className="flex items-center gap-3 mb-4">
      <Skeleton circle className="h-10 w-10 shrink-0" />
      <div className="flex-1 flex flex-col gap-2">
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-3 w-1/2" />
      </div>
    </div>
    <SkeletonText lines={3} />
  </div>
);
SkeletonCard.displayName = "SkeletonCard";

export { Skeleton, SkeletonText, SkeletonCard };
