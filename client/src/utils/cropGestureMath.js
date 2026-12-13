/**
 * Pure math helpers for multi-touch pinch-to-zoom, drag-to-pan, and wheel zoom in crop editor.
 */

export function clampCropValue(value, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(Math.max(num, min), max);
}

export function getPointerDistance(p1, p2) {
  if (!p1 || !p2) return 0;
  const dx = (Number(p2.x) || 0) - (Number(p1.x) || 0);
  const dy = (Number(p2.y) || 0) - (Number(p1.y) || 0);
  return Math.hypot(dx, dy);
}

export function computePinchZoom(initialZoom, initialDistance, currentDistance, minZoom = 1, maxZoom = 2.5) {
  const safeInitialDist = Number(initialDistance) || 0;
  const safeCurrentDist = Number(currentDistance) || 0;
  const safeInitialZoom = clampCropValue(initialZoom ?? 1, minZoom, maxZoom);
  if (safeInitialDist <= 0 || safeCurrentDist <= 0) {
    return safeInitialZoom;
  }
  const ratio = safeCurrentDist / safeInitialDist;
  return clampCropValue(Number((safeInitialZoom * ratio).toFixed(3)), minZoom, maxZoom);
}

export function computePanOffsets(startOffsetX, startOffsetY, deltaClientX, deltaClientY, sensitivityPx = 56) {
  const scale = Math.max(10, Number(sensitivityPx) || 56);
  const nextX = clampCropValue((Number(startOffsetX) || 0) - (Number(deltaClientX) || 0) / scale, -1, 1);
  const nextY = clampCropValue((Number(startOffsetY) || 0) - (Number(deltaClientY) || 0) / scale, -1, 1);
  return { offsetX: nextX, offsetY: nextY };
}
