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
