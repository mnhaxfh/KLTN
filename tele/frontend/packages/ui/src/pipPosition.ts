export type PipCorner = "top-right" | "bottom-right" | "bottom-left" | "top-left";
export interface PipPoint { x: number; y: number }
export interface PipBounds { left: number; top: number; right: number; bottom: number }
export const pipCorners: readonly PipCorner[] = ["top-right", "bottom-right", "bottom-left", "top-left"];
export function pipCornerPoint(corner: PipCorner, bounds: PipBounds): PipPoint {
  return { x: corner.endsWith("right") ? bounds.right : bounds.left, y: corner.startsWith("top") ? bounds.top : bounds.bottom };
}
export function clampPip(point: PipPoint, bounds: PipBounds): PipPoint {
  return { x: Math.max(bounds.left, Math.min(bounds.right, point.x)), y: Math.max(bounds.top, Math.min(bounds.bottom, point.y)) };
}
export function nearestPipCorner(point: PipPoint, bounds: PipBounds): PipCorner {
  return pipCorners.reduce((closest, corner) => {
    const a = pipCornerPoint(closest, bounds), b = pipCornerPoint(corner, bounds);
    return Math.hypot(point.x - b.x, point.y - b.y) < Math.hypot(point.x - a.x, point.y - a.y) ? corner : closest;
  });
}
