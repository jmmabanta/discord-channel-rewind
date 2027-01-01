import { describe, expect, it } from "vitest";
import type { CategoryResult, RewindMessage } from "@rewind/core";
import { buildCategorySlides } from "./storyEngine.js";
import {
  createInitialStoryPlaybackState,
  storyPlaybackReducer,
  type StoryPlaybackMode,
  type StoryPlaybackState,
} from "./storyPlayback.js";

function makeMessage(id: string): RewindMessage {
  return {
    id,
    authorId: "u1",
    authorName: "Alice",
    authorIsBot: false,
    content: `Message ${id}`,
    timestamp: "2026-06-01T12:00:00.000Z",
    reactionCount: 10,
    mediaType: "text",
    mediaItems: [],
    jumpUrl: `https://discord.com/channels/1/2/${id}`,
  };
}

function makeRankedCategory(id: string, itemCount: number): CategoryResult {
  return {
    id,
    title: id,
    description: id,
    kind: "ranked-messages",
    items: Array.from({ length: itemCount }, (_, idx) => ({
      rank: idx + 1,
      message: makeMessage(`${id}-${idx + 1}`),
    })),
  };
}

function makeContext(
  categories: readonly CategoryResult[],
  mode: StoryPlaybackMode,
  index: number,
) {
  const category = categories[index];
  return {
    categories,
    mode,
    currentSlideCount: category ? buildCategorySlides(category).length : 0,
  };
}

function advanceToEndScreen(
  initial: StoryPlaybackState,
  categories: readonly CategoryResult[],
  mode: StoryPlaybackMode,
): StoryPlaybackState {
  let state = initial;
  for (let i = 0; i < 50 && !state.showEndScreen; i += 1) {
    state = storyPlaybackReducer(state, {
      type: "next",
      context: makeContext(categories, mode, state.categoryIndex),
    });
  }
  return state;
}

describe("storyPlaybackReducer", () => {
  it("exits the end screen on prev, increments slideVisitId, resets progress, and unpauses", () => {
    const categories = [makeRankedCategory("top-messages", 2)]; // 3 slides: intro, #2, #1
    let state = createInitialStoryPlaybackState(0);
    state = { ...state, slideIndex: 2, progress: 0.75, isPaused: true, videoFallbackActive: true };

    state = storyPlaybackReducer(state, {
      type: "next",
      context: makeContext(categories, "single", 0),
    });
    expect(state.showEndScreen).toBe(true);
    expect(state.progress).toBe(1);
    expect(state.videoFallbackActive).toBe(false);

    const endVisitId = state.slideVisitId;
    state = storyPlaybackReducer(state, {
      type: "prev",
      context: makeContext(categories, "single", 0),
    });
    expect(state.showEndScreen).toBe(false);
    expect(state.slideIndex).toBe(2);
    expect(state.slideVisitId).toBe(endVisitId + 1);
    expect(state.progress).toBe(0);
    expect(state.isPaused).toBe(false);
  });

  it("exits the end screen on jump, increments slideVisitId, resets progress, and unpauses", () => {
    const categories = [makeRankedCategory("top-messages", 2)];
    let state = createInitialStoryPlaybackState(0);
    state = { ...state, slideIndex: 2, isPaused: true };
    state = storyPlaybackReducer(state, {
      type: "next",
      context: makeContext(categories, "single", 0),
    });
    expect(state.showEndScreen).toBe(true);

    const endVisitId = state.slideVisitId;
    state = storyPlaybackReducer(state, {
      type: "jump",
      targetIndex: 2,
      currentSlideCount: 3,
    });
    expect(state.showEndScreen).toBe(false);
    expect(state.slideIndex).toBe(2);
    expect(state.slideVisitId).toBe(endVisitId + 1);
    expect(state.progress).toBe(0);
    expect(state.isPaused).toBe(false);
  });

  it("restarts the current slide on jump to the active segment while preserving pause state", () => {
    const state = {
      ...createInitialStoryPlaybackState(0),
      slideIndex: 1,
      slideVisitId: 3,
      progress: 0.6,
      isPaused: true,
      videoFallbackActive: true,
    };

    const next = storyPlaybackReducer(state, {
      type: "jump",
      targetIndex: 1,
      currentSlideCount: 3,
    });
    expect(next.slideIndex).toBe(1);
    expect(next.slideVisitId).toBe(4);
    expect(next.progress).toBe(0);
    expect(next.isPaused).toBe(true);
    expect(next.videoFallbackActive).toBe(false);
  });

  it("clamps jump targets to the valid slide range", () => {
    const state = createInitialStoryPlaybackState(0);
    expect(
      storyPlaybackReducer(state, { type: "jump", targetIndex: 99, currentSlideCount: 3 })
        .slideIndex,
    ).toBe(2);
    expect(
      storyPlaybackReducer(state, { type: "jump", targetIndex: -5, currentSlideCount: 3 })
        .slideIndex,
    ).toBe(0);
  });

  it("restarts slide 0 on prev when there is no previous slide or category", () => {
    const categories = [makeRankedCategory("top-messages", 2)];
    const state = {
      ...createInitialStoryPlaybackState(0),
      slideIndex: 0,
      slideVisitId: 2,
      progress: 0.5,
      isPaused: true,
      allMediaUnavailable: true,
    };

    const next = storyPlaybackReducer(state, {
      type: "prev",
      context: makeContext(categories, "single", 0),
    });
    expect(next.slideIndex).toBe(0);
    expect(next.slideVisitId).toBe(3);
    expect(next.progress).toBe(0);
    expect(next.isPaused).toBe(true);
    expect(next.allMediaUnavailable).toBe(false);
  });

  it("replays cleanly in single and play-all modes, including when already at index 0", () => {
    const categories = [
      makeRankedCategory("empty", 0),
      makeRankedCategory("first", 1),
      makeRankedCategory("second", 2),
    ];

    const atStartSingle = {
      ...createInitialStoryPlaybackState(2),
      slideIndex: 0,
      slideVisitId: 4,
      progress: 0.4,
      isPaused: true,
    };
    const replayedSingle = storyPlaybackReducer(atStartSingle, {
      type: "replay",
      categories,
      mode: "single",
    });
    expect(replayedSingle.categoryIndex).toBe(2);
    expect(replayedSingle.slideIndex).toBe(0);
    expect(replayedSingle.showEndScreen).toBe(false);
    expect(replayedSingle.slideVisitId).toBe(5);
    expect(replayedSingle.progress).toBe(0);
    expect(replayedSingle.isPaused).toBe(false);

    const endPlayAll = {
      ...advanceToEndScreen(createInitialStoryPlaybackState(1), categories, "play-all"),
      isPaused: true,
    };
    expect(endPlayAll.showEndScreen).toBe(true);
    const replayedAll = storyPlaybackReducer(endPlayAll, {
      type: "replay",
      categories,
      mode: "play-all",
    });
    expect(replayedAll.categoryIndex).toBe(1);
    expect(replayedAll.slideIndex).toBe(0);
    expect(replayedAll.showEndScreen).toBe(false);
    expect(replayedAll.slideVisitId).toBe(endPlayAll.slideVisitId + 1);
    expect(replayedAll.progress).toBe(0);
    expect(replayedAll.isPaused).toBe(false);
  });

  it("treats next and toggle-pause as no-ops while on the end screen", () => {
    const categories = [makeRankedCategory("top-messages", 1)];
    const endState = advanceToEndScreen(createInitialStoryPlaybackState(0), categories, "single");
    expect(endState.showEndScreen).toBe(true);

    expect(
      storyPlaybackReducer(endState, {
        type: "next",
        context: makeContext(categories, "single", 0),
      }),
    ).toBe(endState);
    expect(storyPlaybackReducer(endState, { type: "toggle-pause" })).toBe(endState);
  });

  it("traverses multiple playable categories in play-all mode and steps back from the final end screen", () => {
    const categories = [
      makeRankedCategory("cat-a", 1), // 2 slides (index 0, 1)
      makeRankedCategory("cat-empty", 0), // skipped
      makeRankedCategory("cat-b", 2), // 3 slides (index 0, 1, 2)
    ];

    let state = createInitialStoryPlaybackState(0);
    state = advanceToEndScreen(state, categories, "play-all");
    expect(state.showEndScreen).toBe(true);
    expect(state.categoryIndex).toBe(2);
    expect(state.slideIndex).toBe(2);

    // Back from end screen -> last slide of final playable category
    state = storyPlaybackReducer(state, {
      type: "prev",
      context: makeContext(categories, "play-all", state.categoryIndex),
    });
    expect(state.showEndScreen).toBe(false);
    expect(state.categoryIndex).toBe(2);
    expect(state.slideIndex).toBe(2);
    expect(state.progress).toBe(0);

    // Step back to slide 0 of cat-b, then across skipped empty category to cat-a's last slide
    state = { ...state, slideIndex: 0 };
    state = storyPlaybackReducer(state, {
      type: "prev",
      context: makeContext(categories, "play-all", state.categoryIndex),
    });
    expect(state.categoryIndex).toBe(0);
    expect(state.slideIndex).toBe(1);
    expect(state.progress).toBe(0);
  });

  it("preserves pause state during normal slide switching while resetting progress and bumping slideVisitId", () => {
    const categories = [makeRankedCategory("top-messages", 3)];
    let state = {
      ...createInitialStoryPlaybackState(0),
      slideIndex: 2,
      progress: 0.3,
      isPaused: true,
    };

    const visit0 = state.slideVisitId;
    state = storyPlaybackReducer(state, {
      type: "prev",
      context: makeContext(categories, "single", 0),
    });
    expect(state.slideIndex).toBe(1);
    expect(state.slideVisitId).toBe(visit0 + 1);
    expect(state.progress).toBe(0);
    expect(state.isPaused).toBe(true);

    state = storyPlaybackReducer(state, {
      type: "next",
      context: makeContext(categories, "single", 0),
    });
    expect(state.slideIndex).toBe(2);
    expect(state.slideVisitId).toBe(visit0 + 2);
    expect(state.progress).toBe(0);
    expect(state.isPaused).toBe(true);
  });

  it("resets state on route change and bumps slideVisitId", () => {
    const state = {
      ...createInitialStoryPlaybackState(0),
      slideIndex: 2,
      slideVisitId: 5,
      progress: 0.9,
      showEndScreen: true,
      isPaused: true,
      videoFallbackActive: true,
      allMediaUnavailable: true,
    };

    const reset = storyPlaybackReducer(state, { type: "reset", initialIndex: 3 });
    expect(reset).toEqual({
      categoryIndex: 3,
      slideIndex: 0,
      showEndScreen: false,
      slideVisitId: 6,
      progress: 0,
      isPaused: false,
      videoFallbackActive: false,
      allMediaUnavailable: false,
    });
  });

  it("handles toggle-pause, set-paused, set-progress, video-error, and all-media-unavailable", () => {
    let state = createInitialStoryPlaybackState(0);

    state = storyPlaybackReducer(state, { type: "toggle-pause" });
    expect(state.isPaused).toBe(true);

    expect(storyPlaybackReducer(state, { type: "set-paused", paused: true })).toBe(state);
    state = storyPlaybackReducer(state, { type: "set-paused", paused: false });
    expect(state.isPaused).toBe(false);

    state = storyPlaybackReducer(state, { type: "set-progress", progress: 0.42 });
    expect(state.progress).toBe(0.42);
    expect(storyPlaybackReducer(state, { type: "set-progress", progress: 0.42 })).toBe(state);

    state = storyPlaybackReducer(state, { type: "video-error" });
    expect(state.videoFallbackActive).toBe(true);
    expect(storyPlaybackReducer(state, { type: "video-error" })).toBe(state);

    state = storyPlaybackReducer(state, { type: "all-media-unavailable" });
    expect(state.allMediaUnavailable).toBe(true);
    expect(state.progress).toBe(0);
    expect(storyPlaybackReducer(state, { type: "all-media-unavailable" })).toBe(state);
  });
});
