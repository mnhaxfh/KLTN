// apps/patient-app/src/components/HomeImage.tsx
// DESIGN.md §7, §7b — ảnh trang chủ với fallback khi thiếu/lỗi.
// Không tải ảnh từ internet; chỉ dùng file local trong src/assets/.
import { useState } from "react";
import { ImageIcon } from "@app/ui";

interface HomeImageProps {
  src: string;
  alt: string;
  /** Ưu tiên tải ngay (hero). Các ảnh còn lại dùng lazy. */
  priority?: boolean;
  className?: string;
  /** width/height tránh layout shift */
  width?: number;
  height?: number;
}

export function HomeImage({
  src,
  alt,
  priority = false,
  className = "",
  width,
  height,
}: HomeImageProps) {
  const [error, setError] = useState(false);

  if (error) {
    return (
      <div
        className={
          "flex flex-col items-center justify-center gap-2 rounded-[var(--radius)] bg-[hsl(var(--primary-soft))] text-[hsl(var(--primary))] " +
          className
        }
        style={{ width, height: height ?? undefined, minHeight: height ? undefined : "12rem" }}
        aria-label={alt}
        role="img"
      >
        <ImageIcon size={32} strokeWidth={1.5} aria-hidden="true" />
        <span className="text-xs text-muted-foreground sr-only">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      onError={() => setError(true)}
      className={"object-cover rounded-[var(--radius)] w-full h-full " + className}
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore — fetchpriority là thuộc tính hợp lệ trên img nhưng TypeScript cũ chưa khai báo
      fetchpriority={priority ? "high" : undefined}
      loading={priority ? undefined : "lazy"}
    />
  );
}
