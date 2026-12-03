export type ScreenEdge = "top" | "right" | "bottom" | "left";

export interface ScreenEdgeMarker {
  edge: ScreenEdge;
  x: number;
  y: number;
}

export function getScreenEdgeMarker(x: number, y: number, depth: number): ScreenEdgeMarker | null {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(depth)) return null;
  const behindCamera = depth > 1;
  if (!behindCamera && depth >= -1 && Math.abs(x) <= 1 && Math.abs(y) <= 1) return null;

  const directionX = behindCamera ? -x : x;
  let directionY = behindCamera ? -y : y;
  const dominant = Math.max(Math.abs(directionX), Math.abs(directionY));
  if (dominant < 0.001) directionY = 1;

  const scale = 0.94 / Math.max(Math.abs(directionX), Math.abs(directionY), 0.001);
  const markerX = directionX * scale;
  const markerY = directionY * scale;
  const edge = Math.abs(markerX) > Math.abs(markerY)
    ? markerX > 0 ? "right" : "left"
    : markerY > 0 ? "top" : "bottom";
  return { edge, x: markerX, y: markerY };
}
