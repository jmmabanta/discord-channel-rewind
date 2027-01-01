import { describe, expect, it } from "vitest";
import {
  INITIAL_SPOILER_STATE,
  isSpoilerShown,
  onSpoilerClick,
  onSpoilerClickCapture,
  onSpoilerPointerEnter,
  onSpoilerPointerLeave,
} from "./spoilerBehavior.js";

describe("spoilerBehavior", () => {
  it("reveals on desktop mouse hover and hides on leave when not pinned", () => {
    let state = INITIAL_SPOILER_STATE;
    expect(isSpoilerShown(state)).toBe(false);

    state = onSpoilerPointerEnter(state, "mouse");
    expect(isSpoilerShown(state)).toBe(true);
    expect(state.revealed).toBe(false);

    state = onSpoilerPointerLeave(state, "mouse");
    expect(isSpoilerShown(state)).toBe(false);
  });

  it("pins revealed on desktop click while hovered and allows link clicks without blocking", () => {
    let state = onSpoilerPointerEnter(INITIAL_SPOILER_STATE, "mouse");

    const capture = onSpoilerClickCapture(state);
    expect(capture.blockNavigation).toBe(false);

    state = onSpoilerClick(capture.nextState, true);
    expect(state.revealed).toBe(true);

    // Stays revealed after mouse leaves
    state = onSpoilerPointerLeave(state, "mouse");
    expect(isSpoilerShown(state)).toBe(true);
  });

  it("pins revealed when clicking non-link text while hovered", () => {
    let state = onSpoilerPointerEnter(INITIAL_SPOILER_STATE, "mouse");
    const capture = onSpoilerClickCapture(state);
    expect(capture.blockNavigation).toBe(false);

    state = onSpoilerClick(capture.nextState, false);
    expect(state.revealed).toBe(true);

    state = onSpoilerPointerLeave(state, "mouse");
    expect(isSpoilerShown(state)).toBe(true);
  });

  it("ignores touch pointerenter/pointerleave and blocks link navigation on first mobile tap", () => {
    let state = INITIAL_SPOILER_STATE;

    // Mobile browsers fire pointerenter with pointerType "touch" before click
    state = onSpoilerPointerEnter(state, "touch");
    expect(isSpoilerShown(state)).toBe(false);

    // First tap reveals the spoiler and blocks any link navigation
    const firstTap = onSpoilerClickCapture(state);
    expect(firstTap.blockNavigation).toBe(true);
    state = firstTap.nextState;
    expect(state.revealed).toBe(true);
    expect(isSpoilerShown(state)).toBe(true);

    // Second tap on a link inside the now-revealed spoiler allows navigation and stays revealed
    const secondTapCapture = onSpoilerClickCapture(state);
    expect(secondTapCapture.blockNavigation).toBe(false);
    state = onSpoilerClick(secondTapCapture.nextState, true);
    expect(state.revealed).toBe(true);

    // Touch pointerleave does not affect state
    state = onSpoilerPointerLeave(state, "touch");
    expect(isSpoilerShown(state)).toBe(true);
  });

  it("toggles revealed off on second mobile tap of non-link text", () => {
    const firstTap = onSpoilerClickCapture(INITIAL_SPOILER_STATE);
    expect(firstTap.blockNavigation).toBe(true);

    const secondTapCapture = onSpoilerClickCapture(firstTap.nextState);
    expect(secondTapCapture.blockNavigation).toBe(false);

    const afterToggle = onSpoilerClick(secondTapCapture.nextState, false);
    expect(afterToggle.revealed).toBe(false);
    expect(isSpoilerShown(afterToggle)).toBe(false);
  });
});
