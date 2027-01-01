import { describe, expect, it } from "vitest";
import {
  classifyPointerGesture,
  computeDragOffset,
  exceedsTapSlop,
  getSwipeTransform,
  isHorizontalDrag,
} from "./swipeGesture.js";

describe("isHorizontalDrag", () => {
  it("starts dragging only for mostly horizontal movement past the tap slop", () => {
    expect(isHorizontalDrag(5, 0)).toBe(false);
    expect(isHorizontalDrag(20, 5)).toBe(true);
    expect(isHorizontalDrag(-20, 5)).toBe(true);
    expect(isHorizontalDrag(10, 30)).toBe(false);
  });
});

describe("computeDragOffset", () => {
  it("follows the finger when the target slide exists", () => {
    expect(computeDragOffset(100, true)).toBe(100);
    expect(computeDragOffset(-100, false)).toBe(-100);
  });

  it("rubber-bands backward drags when there is no previous slide", () => {
    expect(computeDragOffset(100, false)).toBeCloseTo(35);
  });

  it("rubber-bands forward drags when there is no next slide while allowing backward drags", () => {
    expect(computeDragOffset(-100, true, false)).toBeCloseTo(-35);
    expect(computeDragOffset(100, true, false)).toBe(100);
  });
});

describe("getSwipeTransform", () => {
  it("returns no transform at rest and a tilted translation while dragging", () => {
    expect(getSwipeTransform(0)).toBe("");
    expect(getSwipeTransform(-100)).toBe("translateX(-100px) rotate(-2deg)");
    expect(getSwipeTransform(50)).toBe("translateX(50px) rotate(1deg)");
  });
});

describe("classifyPointerGesture", () => {
  it("treats a left swipe as next and a right swipe as previous", () => {
    expect(classifyPointerGesture(-80, 5)).toBe("swipe-next");
    expect(classifyPointerGesture(80, -5)).toBe("swipe-prev");
  });

  it("treats tiny movements as taps", () => {
    expect(classifyPointerGesture(0, 0)).toBe("tap");
    expect(classifyPointerGesture(4, -3)).toBe("tap");
  });

  it("ignores short or mostly vertical drags", () => {
    expect(classifyPointerGesture(30, 0)).toBe("drag");
    expect(classifyPointerGesture(60, 60)).toBe("drag");
    expect(classifyPointerGesture(0, -120)).toBe("drag");
  });
});

describe("exceedsTapSlop", () => {
  it("detects movement beyond the tap slop", () => {
    expect(exceedsTapSlop(3, 3)).toBe(false);
    expect(exceedsTapSlop(12, 0)).toBe(true);
    expect(exceedsTapSlop(0, 11)).toBe(true);
  });
});
