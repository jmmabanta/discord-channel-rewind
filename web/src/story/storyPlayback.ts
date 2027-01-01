import type { CategoryResult } from "@rewind/core";
import {
  buildCategorySlides,
  getFirstPlayableCategoryIndex,
  getNextPlayableCategoryIndex,
  getPrevPlayableCategoryIndex,
} from "./storyEngine";

export type StoryPlaybackMode = "single" | "play-all";

export interface StoryPlaybackState {
  categoryIndex: number;
  slideIndex: number;
  showEndScreen: boolean;
  /**
   * Increments on every slide navigation or explicit restart (including returning
   * from the end card, Prev on slide 0, clicking the active progress segment,
   * and replay). Drives timer reset and StorySlideView remounting.
   */
  slideVisitId: number;
  progress: number;
  isPaused: boolean;
  videoFallbackActive: boolean;
  allMediaUnavailable: boolean;
}

export interface StoryNavigationContext {
  categories: readonly CategoryResult[];
  mode: StoryPlaybackMode;
  currentSlideCount: number;
}

export type StoryPlaybackAction =
  | { type: "reset"; initialIndex: number }
  | { type: "next"; context: StoryNavigationContext }
  | { type: "prev"; context: StoryNavigationContext }
  | { type: "jump"; targetIndex: number; currentSlideCount: number }
  | { type: "replay"; categories: readonly CategoryResult[]; mode: StoryPlaybackMode }
  | { type: "toggle-pause" }
  | { type: "set-paused"; paused: boolean }
  | { type: "set-progress"; progress: number }
  | { type: "video-error" }
  | { type: "all-media-unavailable" };

export function createInitialStoryPlaybackState(initialIndex: number): StoryPlaybackState {
  return {
    categoryIndex: initialIndex,
    slideIndex: 0,
    showEndScreen: false,
    slideVisitId: 0,
    progress: 0,
    isPaused: false,
    videoFallbackActive: false,
    allMediaUnavailable: false,
  };
}

export function storyPlaybackReducer(
  state: StoryPlaybackState,
  action: StoryPlaybackAction,
): StoryPlaybackState {
  switch (action.type) {
    case "reset":
      return {
        ...state,
        categoryIndex: action.initialIndex,
        slideIndex: 0,
        showEndScreen: false,
        slideVisitId: state.slideVisitId + 1,
        progress: 0,
        isPaused: false,
        videoFallbackActive: false,
        allMediaUnavailable: false,
      };

    case "next": {
      if (state.showEndScreen) {
        return state;
      }

      const { categories, mode, currentSlideCount } = action.context;
      if (state.slideIndex + 1 < currentSlideCount) {
        return {
          ...state,
          slideIndex: state.slideIndex + 1,
          slideVisitId: state.slideVisitId + 1,
          progress: 0,
          videoFallbackActive: false,
          allMediaUnavailable: false,
        };
      }

      if (mode === "play-all") {
        const nextCatIdx = getNextPlayableCategoryIndex(categories, state.categoryIndex);
        if (nextCatIdx >= 0) {
          return {
            ...state,
            categoryIndex: nextCatIdx,
            slideIndex: 0,
            slideVisitId: state.slideVisitId + 1,
            progress: 0,
            videoFallbackActive: false,
            allMediaUnavailable: false,
          };
        }
      }

      return {
        ...state,
        showEndScreen: true,
        progress: 1,
        videoFallbackActive: false,
        allMediaUnavailable: false,
      };
    }

    case "prev": {
      if (state.showEndScreen) {
        return {
          ...state,
          showEndScreen: false,
          slideVisitId: state.slideVisitId + 1,
          progress: 0,
          isPaused: false,
          videoFallbackActive: false,
          allMediaUnavailable: false,
        };
      }

      if (state.slideIndex > 0) {
        return {
          ...state,
          slideIndex: state.slideIndex - 1,
          slideVisitId: state.slideVisitId + 1,
          progress: 0,
          videoFallbackActive: false,
          allMediaUnavailable: false,
        };
      }

      const { categories, mode } = action.context;
      if (mode === "play-all") {
        const prevCatIdx = getPrevPlayableCategoryIndex(categories, state.categoryIndex);
        if (prevCatIdx >= 0) {
          const prevCat = categories[prevCatIdx];
          const prevSlides = prevCat ? buildCategorySlides(prevCat) : [];
          return {
            ...state,
            categoryIndex: prevCatIdx,
            slideIndex: Math.max(0, prevSlides.length - 1),
            slideVisitId: state.slideVisitId + 1,
            progress: 0,
            videoFallbackActive: false,
            allMediaUnavailable: false,
          };
        }
      }

      return {
        ...state,
        slideVisitId: state.slideVisitId + 1,
        progress: 0,
        videoFallbackActive: false,
        allMediaUnavailable: false,
      };
    }

    case "jump": {
      const maxIndex = Math.max(0, action.currentSlideCount - 1);
      const clamped = Math.max(0, Math.min(maxIndex, action.targetIndex));
      return {
        ...state,
        slideIndex: clamped,
        showEndScreen: false,
        slideVisitId: state.slideVisitId + 1,
        progress: 0,
        isPaused: state.showEndScreen ? false : state.isPaused,
        videoFallbackActive: false,
        allMediaUnavailable: false,
      };
    }

    case "replay": {
      const categoryIndex =
        action.mode === "play-all"
          ? Math.max(0, getFirstPlayableCategoryIndex(action.categories))
          : state.categoryIndex;
      return {
        ...state,
        categoryIndex,
        slideIndex: 0,
        showEndScreen: false,
        slideVisitId: state.slideVisitId + 1,
        progress: 0,
        isPaused: false,
        videoFallbackActive: false,
        allMediaUnavailable: false,
      };
    }

    case "toggle-pause":
      if (state.showEndScreen) {
        return state;
      }
      return {
        ...state,
        isPaused: !state.isPaused,
      };

    case "set-paused":
      if (state.isPaused === action.paused) {
        return state;
      }
      return {
        ...state,
        isPaused: action.paused,
      };

    case "set-progress":
      if (state.progress === action.progress) {
        return state;
      }
      return {
        ...state,
        progress: action.progress,
      };

    case "video-error":
      if (state.videoFallbackActive) {
        return state;
      }
      return {
        ...state,
        videoFallbackActive: true,
      };

    case "all-media-unavailable":
      if (state.allMediaUnavailable && state.progress === 0) {
        return state;
      }
      return {
        ...state,
        allMediaUnavailable: true,
        progress: 0,
      };
  }
}
