import { useEffect, useRef, useState, type IframeHTMLAttributes } from "react";
import { captureTeleSessionOwner, fetchTeleAsset, useAuthStore } from "@app/api-client";

type Props = Omit<IframeHTMLAttributes<HTMLIFrameElement>, "src"> & { src: string; onLoadError?: (message: string, code?: string) => void };
type LoadedPdf = { src: string; owner: number | string; url?: string; error?: string };

/** Load protected PDFs with a Bearer token; the iframe receives only a Blob URL. */
export function AuthenticatedPdf({ src, onLoadError, ...props }: Props) {
  const auth = useAuthStore();
  const owner = auth.isAuthenticated ? captureTeleSessionOwner() : null;
  const [loaded, setLoaded] = useState<LoadedPdf | null>(null);
  const current = loaded?.src === src && loaded.owner === owner ? loaded : null;
  const reportError = useRef(onLoadError);
  reportError.current = onLoadError;

  useEffect(() => {
    if (owner === null) return;
    const requestOwner = owner;
    const controller = new AbortController();
    let objectUrl: string | null = null;

    async function load() {
      const { status, blob, errorCode } = await fetchTeleAsset(src, requestOwner, {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        readErrorCode: true,
      });
      if (controller.signal.aborted || captureTeleSessionOwner() !== requestOwner) return;
      if (!blob) {
        const message = status === 401 ? "Không xác minh được phiên đăng nhập. Vui lòng thử lại."
          : status === 403 ? "Bạn không có quyền xem PDF này."
          : status === 409 ? "Phiếu đã thay đổi hoặc cần tạo lại. Vui lòng tải lại bệnh án."
          : errorCode === "pdf_object_missing" ? "Tệp PDF đã mất khỏi kho lưu trữ."
          : errorCode === "pdf_storage_unavailable" ? "Kho PDF tạm thời không phản hồi. Vui lòng thử lại."
          : "Không tải được PDF. Vui lòng thử lại.";
        setLoaded({ src, owner: requestOwner, error: message });
        reportError.current?.(message, errorCode);
        return;
      }
      objectUrl = URL.createObjectURL(blob);
      setLoaded({ src, owner: requestOwner, url: objectUrl });
    }
    load().catch((error: unknown) => {
      if (!controller.signal.aborted && captureTeleSessionOwner() === requestOwner) {
        const message = error instanceof Error ? error.message : "Không tải được PDF.";
        setLoaded({ src, owner: requestOwner, error: message });
        reportError.current?.(message);
      }
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, owner]);

  if (owner === null) return <p role="alert">Vui lòng đăng nhập để xem PDF.</p>;
  if (current?.error) return <p role="alert">{current.error}</p>;
  if (!current?.url) return <p role="status">Đang tải PDF...</p>;
  return <iframe {...props} src={current.url} />;
}
