const LOAD_ERROR = 'Chưa tải được thư viện xuất PDF. Kiểm tra kết nối rồi bấm lưu để thử lại.';

/** Trình duyệt có thể nhớ import thất bại. Chỉ thử URL mới của đúng chunk PDF
 * cùng origin sau khi người dùng bấm lưu lại, không reload trang/cuộc gọi. */
function retryableLibrary<T>(load: () => Promise<T>, filePattern: RegExp) {
  let loaded: T | undefined;
  let pending: Promise<T> | undefined;
  let failedUrl: URL | undefined;
  let attempt = 0;
  return async (): Promise<T> => {
    if (loaded) return loaded;
    if (pending) return pending;
    const retryUrl = failedUrl ? new URL(failedUrl) : undefined;
    if (retryUrl) retryUrl.searchParams.set('pdf-retry', String(++attempt));
    pending = (async () => {
      try {
        const library: T = retryUrl ? await import(/* @vite-ignore */ retryUrl.href) : await load();
        loaded = library;
        return library;
      } catch (error) {
        const rawUrl = error instanceof Error ? error.message.match(/https?:\/\/[^\s"'<>]+\.js(?:\?[^\s"'<>]*)?/)?.[0] : undefined;
        if (rawUrl) {
          const url = new URL(rawUrl);
          const assets = new URL(`${import.meta.env.BASE_URL}assets/`, window.location.origin);
          if (url.origin === assets.origin && !url.username && !url.password &&
            url.pathname.startsWith(assets.pathname) && filePattern.test(url.pathname.slice(assets.pathname.length))) {
            failedUrl = url;
          }
        }
        throw new Error(LOAD_ERROR);
      } finally { pending = undefined; }
    })();
    return pending;
  };
}

const loadCanvas = retryableLibrary(() => import('html2canvas-pro'), /^html2canvas-pro[^/]*\.js$/);
const loadPdf = retryableLibrary(() => import('jspdf'), /^jspdf[^/]*\.js$/);

export async function loadPdfLibraries() {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([loadCanvas(), loadPdf()]);
  return { html2canvas, jsPDF };
}
