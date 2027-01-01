import { describe, expect, it } from "vitest";
import { classifyPointerGesture, exceedsTapSlop } from "./swipeGesture.js";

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
