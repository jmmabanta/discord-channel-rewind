/** Minimum horizontal travel (px) for a gesture to count as a swipe. */
export const SWIPE_MIN_DISTANCE_PX = 50;

/** Horizontal travel must exceed vertical travel by this factor to count as a swipe. */
export const SWIPE_DIRECTION_RATIO = 1.5;

/** Movement (px) beyond which a pointer gesture is no longer treated as a tap or hold. */
export const TAP_SLOP_PX = 10;

export type PointerGesture = "swipe-next" | "swipe-prev" | "drag" | "tap";

/**
 * Classifies a completed pointer gesture from its total displacement.
 *
 * Swiping left (negative dx) advances to the next slide; swiping right
 * (positive dx) goes back, matching common story/carousel conventions.
 */
export function classifyPointerGesture(dx: number, dy: number): PointerGesture {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (absX >= SWIPE_MIN_DISTANCE_PX && absX > absY * SWIPE_DIRECTION_RATIO) {
    return dx < 0 ? "swipe-next" : "swipe-prev";
  }

  if (exceedsTapSlop(dx, dy)) {
    return "drag";
  }

  return "tap";
}

export function exceedsTapSlop(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > TAP_SLOP_PX;
}

/** Resistance applied when dragging toward a slide that doesn't exist. */
export const SWIPE_RUBBER_BAND_FACTOR = 0.35;

/** Card tilt (degrees) per pixel of horizontal drag, for a "flicked card" feel. */
export const SWIPE_ROTATION_DEG_PER_PX = 0.02;

/** Whether an in-progress gesture should start visually dragging the slide. */
export function isHorizontalDrag(dx: number, dy: number): boolean {
  return exceedsTapSlop(dx, dy) && Math.abs(dx) > Math.abs(dy);
}

/**
 * Maps raw finger travel to the slide's visual offset, rubber-banding drags
 * when there is no slide in that direction.
 */
export function computeDragOffset(dx: number, canGoPrev: boolean, canGoNext = true): number {
  if ((dx > 0 && !canGoPrev) || (dx < 0 && !canGoNext)) {
    return dx * SWIPE_RUBBER_BAND_FACTOR;
  }
  return dx;
}

/** CSS transform for a slide dragged horizontally by `offsetPx`. */
export function getSwipeTransform(offsetPx: number): string {
  if (offsetPx === 0) {
    return "";
  }
  const rotation = Math.round(offsetPx * SWIPE_ROTATION_DEG_PER_PX * 100) / 100;
  return `translateX(${Math.round(offsetPx)}px) rotate(${rotation}deg)`;
}
