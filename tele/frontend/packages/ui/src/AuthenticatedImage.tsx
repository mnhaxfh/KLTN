import {
  useEffect,
  useState,
  type ImgHTMLAttributes,
  type ReactNode,
} from "react";
import { captureTeleSessionOwner, fetchTeleAsset, useAuthStore } from "@app/api-client";

type Props = ImgHTMLAttributes<HTMLImageElement> & {
  apiBaseUrl: string;
  src: string;
  loadingFallback?: ReactNode;
  errorFallback?: ReactNode;
};

function joinApiUrl(apiBaseUrl: string, path: string): string {
  return `${apiBaseUrl.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}

export function AuthenticatedImage({
  apiBaseUrl,
  src,
  onError,
  loadingFallback = null,
  errorFallback = null,
  ...props
}: Props) {
  const auth = useAuthStore();
  const owner = auth.isAuthenticated ? captureTeleSessionOwner() : null;
  const [loaded, setLoaded] = useState<{
    src: string;
    owner: ReturnType<typeof captureTeleSessionOwner>;
    url?: string;
    failed?: boolean;
  } | null>(null);
  const current =
    loaded?.src === src && loaded.owner === owner ? loaded : null;
  const objectUrl = current?.url;

  useEffect(() => {
    if (
      /^https?:\/\//i.test(src) ||
      src.startsWith("data:") ||
      src.startsWith("blob:")
    ) {
      setLoaded({ src, owner, url: src });
      return;
    }
    if (owner === null) return;

    const controller = new AbortController();
    let localObjectUrl: string | null = null;

    async function load() {
      const { status, blob } = await fetchTeleAsset(joinApiUrl(apiBaseUrl, src), owner, {
        signal: controller.signal,
      });
      if (!blob) throw new Error(`Image request failed: ${status}`);
      if (controller.signal.aborted || captureTeleSessionOwner() !== owner) return;
      localObjectUrl = URL.createObjectURL(blob);
      setLoaded({ src, owner, url: localObjectUrl });
    }

    setLoaded(null);
    load().catch(() => {
      if (!controller.signal.aborted) setLoaded({ src, owner, failed: true });
    });

    return () => {
      controller.abort();
      if (localObjectUrl) URL.revokeObjectURL(localObjectUrl);
    };
  }, [apiBaseUrl, src, owner]);

  if (current?.failed) return errorFallback;
  if (!objectUrl) return loadingFallback;
  return (
    <img
      {...props}
      src={objectUrl}
      onError={(event) => {
        setLoaded({ src, owner, failed: true });
        onError?.(event);
      }}
    />
  );
}
