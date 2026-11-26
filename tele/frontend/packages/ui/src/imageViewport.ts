export interface ImageViewport { scale: number; x: number; y: number }
export interface ViewportPoint { x: number; y: number }
export interface ViewportBounds { width: number; height: number }
export const initialImageViewport: ImageViewport = { scale: 1, x: 0, y: 0 };

export function limitImageViewport(view: ImageViewport, bounds: ViewportBounds): ImageViewport {
  const scale = Math.max(1, Math.min(6, view.scale));
  const maxX = Math.max(0, bounds.width * (scale - 1) / 2);
  const maxY = Math.max(0, bounds.height * (scale - 1) / 2);
  return { scale, x: maxX === 0 ? 0 : Math.max(-maxX, Math.min(maxX, view.x)), y: maxY === 0 ? 0 : Math.max(-maxY, Math.min(maxY, view.y)) };
}

/** Keep the image point underneath the wheel/pinch anchor stationary. */
export function zoomImageViewport(view: ImageViewport, factor: number, anchor: ViewportPoint, bounds: ViewportBounds): ImageViewport {
  const scale = Math.max(1, Math.min(6, view.scale * factor));
  const ratio = scale / view.scale;
  return limitImageViewport({ scale, x: anchor.x - (anchor.x - view.x) * ratio, y: anchor.y - (anchor.y - view.y) * ratio }, bounds);
}

export function pinchImageViewport(view: ImageViewport, factor: number, start: ViewportPoint, current: ViewportPoint, bounds: ViewportBounds): ImageViewport {
  const zoomed = zoomImageViewport(view, factor, start, bounds);
  return limitImageViewport({ ...zoomed, x: zoomed.x + current.x - start.x, y: zoomed.y + current.y - start.y }, bounds);
}
