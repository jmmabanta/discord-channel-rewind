import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { CategoryResult } from "@rewind/core";
import {
  buildCategorySlides,
  getCategoryDisplayMeta,
  getFirstPlayableCategoryIndex,
  getNextPlayableCategoryIndex,
  getPrevPlayableCategoryIndex,
  isVideoCategory,
  MISSING_MEDIA_DURATION_MS,
  type StorySlide,
} from "../story/storyEngine";
import { computeAdaptiveDeltaMs, preloadSlideAssets } from "../story/slidePreloader";
import {
  classifyPointerGesture,
  computeDragOffset,
  exceedsTapSlop,
  getSwipeTransform,
  isHorizontalDrag,
} from "../story/swipeGesture";
import { CategoryEndScreen } from "./CategoryEndScreen";
import { StorySlideView } from "./StorySlideView";
import { VolumeControl } from "./VolumeControl";

interface StoryViewerProps {
  year: number;
  categories: readonly CategoryResult[];
  mode: "single" | "play-all";
  initialCategoryId?: string;
  onSelectCategory: (categoryId: string) => void;
  onClose: () => void;
}

const HOLD_THRESHOLD_MS = 180;
const SWIPE_EXIT_MS = 200;
const SWIPE_ENTER_MS = 260;
const SWIPE_SNAP_BACK_MS = 220;
const SWIPE_EASING = "cubic-bezier(0.2, 0.7, 0.3, 1)";

type SwipeDirection = "next" | "prev";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return Boolean(target.closest("[data-story-interactive], a, button, video, iframe, input"));
}

/** Targets whose own horizontal drag behavior must win over slide swiping. */
function isSwipeBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  if (target.closest("input, textarea, select, iframe")) {
    return true;
  }
  const codeBlock = target.closest(".discord-code-block");
  return codeBlock !== null && codeBlock.scrollWidth > codeBlock.clientWidth;
}

export function StoryViewer({
  year,
  categories,
  mode,
  initialCategoryId,
  onSelectCategory,
  onClose,
}: StoryViewerProps) {
  const initialIndex = useMemo(() => {
    if (mode === "single" && initialCategoryId) {
      const idx = categories.findIndex((c) => c.id === initialCategoryId);
      if (idx >= 0) return idx;
    }
    const first = getFirstPlayableCategoryIndex(categories);
    return first >= 0 ? first : 0;
  }, [categories, initialCategoryId, mode]);

  const [categoryIndex, setCategoryIndex] = useState(initialIndex);
  const [slideIndex, setSlideIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const lastNonZeroVolumeRef = useRef(1);
  const [videoFallbackActive, setVideoFallbackActive] = useState(false);
  const [allMediaUnavailable, setAllMediaUnavailable] = useState(false);
  const [showEndScreen, setShowEndScreen] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(() =>
    typeof document !== "undefined" ? document.hidden : false,
  );

  // Reset when route switches to a different category or mode
  useEffect(() => {
    setCategoryIndex(initialIndex);
    setSlideIndex(0);
    setProgress(0);
    setShowEndScreen(false);
    setVideoFallbackActive(false);
    setAllMediaUnavailable(false);
    setIsPaused(false);
  }, [initialIndex, mode]);

  const activeCategory = categories[categoryIndex];
  const showVolumeControl = isVideoCategory(activeCategory);
  const effectiveVolume = isMuted ? 0 : volume;
  const slides = useMemo(
    () => (activeCategory ? buildCategorySlides(activeCategory) : []),
    [activeCategory],
  );
  const currentSlide = slides[slideIndex];

  const toggleMute = useCallback(() => {
    if (isMuted || volume === 0) {
      const restored = lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 1;
      setVolume(restored);
      setIsMuted(false);
    } else {
      lastNonZeroVolumeRef.current = volume;
      setIsMuted(true);
    }
  }, [isMuted, volume]);

  const handleVolumeChange = useCallback((nextVolume: number) => {
    const clamped = Math.max(0, Math.min(1, nextVolume));
    if (clamped <= 0) {
      setVolume(0);
      setIsMuted(true);
    } else {
      lastNonZeroVolumeRef.current = clamped;
      setVolume(clamped);
      setIsMuted(false);
    }
  }, []);

  const isVideoControlled =
    Boolean(currentSlide?.kind === "ranked-message" && currentSlide.hasPlayableVideo) &&
    !videoFallbackActive &&
    !allMediaUnavailable;

  const effectivelyPaused = isPaused || isHolding || isDragging || isTabHidden || showEndScreen;

  const goNext = useCallback(() => {
    setVideoFallbackActive(false);
    setAllMediaUnavailable(false);
    if (showEndScreen) {
      return;
    }

    if (slideIndex + 1 < slides.length) {
      setSlideIndex((i) => i + 1);
      setProgress(0);
      return;
    }

    if (mode === "play-all") {
      const nextCatIdx = getNextPlayableCategoryIndex(categories, categoryIndex);
      if (nextCatIdx >= 0) {
        setCategoryIndex(nextCatIdx);
        setSlideIndex(0);
        setProgress(0);
        return;
      }
    }

    setProgress(1);
    setShowEndScreen(true);
  }, [categories, categoryIndex, mode, showEndScreen, slideIndex, slides.length]);

  const goPrev = useCallback(() => {
    setVideoFallbackActive(false);
    setAllMediaUnavailable(false);
    if (showEndScreen) {
      setShowEndScreen(false);
      setProgress(0);
      return;
    }

    if (slideIndex > 0) {
      setSlideIndex((i) => i - 1);
      setProgress(0);
      return;
    }

    if (mode === "play-all") {
      const prevCatIdx = getPrevPlayableCategoryIndex(categories, categoryIndex);
      if (prevCatIdx >= 0) {
        const prevCat = categories[prevCatIdx];
        const prevSlides = prevCat ? buildCategorySlides(prevCat) : [];
        setCategoryIndex(prevCatIdx);
        setSlideIndex(Math.max(0, prevSlides.length - 1));
        setProgress(0);
        return;
      }
    }

    setProgress(0);
  }, [categories, categoryIndex, mode, showEndScreen, slideIndex]);

  const jumpToSlide = useCallback((targetIndex: number) => {
    setShowEndScreen(false);
    setVideoFallbackActive(false);
    setAllMediaUnavailable(false);
    setSlideIndex(targetIndex);
    setProgress(0);
  }, []);

  const handleReplay = useCallback(() => {
    setShowEndScreen(false);
    setVideoFallbackActive(false);
    setAllMediaUnavailable(false);
    setIsPaused(false);
    if (mode === "play-all") {
      const firstIdx = getFirstPlayableCategoryIndex(categories);
      setCategoryIndex(firstIdx >= 0 ? firstIdx : 0);
    }
    setSlideIndex(0);
    setProgress(0);
  }, [categories, mode]);

  // Tab visibility listener
  useEffect(() => {
    function handleVisibilityChange() {
      setIsTabHidden(document.hidden);
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  // Pause slideshow when the user clicks inside a non-synced embedded video iframe
  useEffect(() => {
    function handleWindowBlur() {
      if (!isVideoControlled && document.activeElement instanceof HTMLIFrameElement) {
        setIsPaused(true);
      }
    }
    window.addEventListener("blur", handleWindowBlur);
    return () => window.removeEventListener("blur", handleWindowBlur);
  }, [isVideoControlled]);

  // Keyboard navigation (arrow keys use the animated slide transition)
  const animateToSlideRef = useRef<(direction: SwipeDirection) => void>(() => {});
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const isRangeFocused =
        event.target instanceof HTMLInputElement && event.target.type === "range";

      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight") {
        if (isRangeFocused) return;
        event.preventDefault();
        animateToSlideRef.current("next");
      } else if (event.key === "ArrowLeft") {
        if (isRangeFocused) return;
        event.preventDefault();
        animateToSlideRef.current("prev");
      } else if (event.key === " " || event.code === "Space") {
        event.preventDefault();
        setIsPaused((p) => !p);
      } else if ((event.key === "m" || event.key === "M") && showVolumeControl) {
        event.preventDefault();
        toggleMute();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, showVolumeControl, toggleMute]);

  // Timed auto-advance via requestAnimationFrame & next-slide asset preloading
  const elapsedRef = useRef(0);
  const goNextRef = useRef(goNext);
  const nextSlideReadyRef = useRef(true);
  const pendingVideoAdvanceRef = useRef(false);

  useEffect(() => {
    goNextRef.current = goNext;
  }, [goNext]);

  useEffect(() => {
    pendingVideoAdvanceRef.current = false;

    const nextSlidesToPreload: StorySlide[] = [];
    if (slideIndex + 1 < slides.length) {
      const nextSlide = slides[slideIndex + 1];
      if (nextSlide) {
        nextSlidesToPreload.push(nextSlide);
      }
    } else if (mode === "play-all") {
      const nextCatIdx = getNextPlayableCategoryIndex(categories, categoryIndex);
      const nextCat = nextCatIdx >= 0 ? categories[nextCatIdx] : undefined;
      if (nextCat) {
        const nextCatSlides = buildCategorySlides(nextCat);
        if (nextCatSlides[0]) {
          nextSlidesToPreload.push(nextCatSlides[0]);
        }
        if (nextCatSlides[1]) {
          nextSlidesToPreload.push(nextCatSlides[1]);
        }
      }
    }

    const handle = preloadSlideAssets(nextSlidesToPreload);
    nextSlideReadyRef.current = handle.isInitiallyReady;
    let cancelled = false;

    void handle.promise.then(() => {
      if (cancelled) {
        return;
      }
      nextSlideReadyRef.current = true;
      if (pendingVideoAdvanceRef.current) {
        pendingVideoAdvanceRef.current = false;
        goNextRef.current();
      }
    });

    return () => {
      cancelled = true;
      handle.cancel();
    };
  }, [categories, categoryIndex, mode, slideIndex, slides]);

  useEffect(() => {
    elapsedRef.current = 0;
  }, [categoryIndex, slideIndex, videoFallbackActive, allMediaUnavailable]);

  useEffect(() => {
    if (!currentSlide || effectivelyPaused || isVideoControlled) {
      return;
    }

    const durationMs = allMediaUnavailable
      ? MISSING_MEDIA_DURATION_MS
      : Math.max(1000, currentSlide.durationMs);
    let rafId = 0;
    let lastTime = performance.now();

    function tick(now: number) {
      const dt = Math.min(now - lastTime, 100);
      lastTime = now;
      const currentRatio = Math.min(1, elapsedRef.current / durationMs);
      const effectiveDt = computeAdaptiveDeltaMs(dt, currentRatio, nextSlideReadyRef.current);
      elapsedRef.current += effectiveDt;
      const ratio = Math.min(1, elapsedRef.current / durationMs);
      setProgress(ratio);

      if (ratio >= 1 && nextSlideReadyRef.current) {
        goNext();
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    }

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [allMediaUnavailable, currentSlide, effectivelyPaused, goNext, isVideoControlled]);

  // Pointer hold-to-pause, left/right tap zones, and horizontal swipe navigation
  const holdTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef(false);
  const didHoldRef = useRef(false);
  const pointerStartRef = useRef({ x: 0, y: 0 });
  // Gestures starting on interactive content (video cells, sender cards, links) may still
  // swipe, but taps and holds there belong to that content, not the slideshow.
  const pointerOnInteractiveRef = useRef(false);
  const suppressClickRef = useRef(false);
  const suppressClickTimerRef = useRef<number | null>(null);

  // Swipe card animation: the track follows the finger, flies off-screen on a
  // committed swipe, and the next slide slides in from the opposite side.
  const trackRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const swipeAnimatingRef = useRef(false);
  const swipeTimerRef = useRef<number | null>(null);
  const pendingEnterRef = useRef<SwipeDirection | null>(null);
  const goPrevRef = useRef(goPrev);

  useEffect(() => {
    goPrevRef.current = goPrev;
  }, [goPrev]);

  const canGoPrev =
    showEndScreen ||
    slideIndex > 0 ||
    (mode === "play-all" && getPrevPlayableCategoryIndex(categories, categoryIndex) >= 0);

  const setTrackStyle = useCallback((transform: string, opacity: string, transitionMs: number) => {
    const el = trackRef.current;
    if (!el) {
      return;
    }
    el.style.transition =
      transitionMs > 0
        ? `transform ${transitionMs}ms ${SWIPE_EASING}, opacity ${transitionMs}ms ease`
        : "none";
    el.style.transform = transform;
    el.style.opacity = opacity;
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const clearSuppressClick = useCallback(() => {
    suppressClickRef.current = false;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
  }, []);

  const suppressNextClick = useCallback(() => {
    // Swallow the click some browsers fire after a drag so the swiped-over
    // element (e.g. a video cell or link) doesn't also react to it.
    clearSuppressClick();
    suppressClickRef.current = true;
    suppressClickTimerRef.current = window.setTimeout(clearSuppressClick, 500);
  }, [clearSuppressClick]);

  useEffect(() => clearHoldTimer, [clearHoldTimer]);
  useEffect(() => clearSuppressClick, [clearSuppressClick]);
  useEffect(
    () => () => {
      if (swipeTimerRef.current !== null) {
        window.clearTimeout(swipeTimerRef.current);
      }
    },
    [],
  );

  // Slide the newly shown slide in from the side opposite the swipe.
  useLayoutEffect(() => {
    const direction = pendingEnterRef.current;
    if (!direction) {
      return;
    }
    pendingEnterRef.current = null;
    const el = trackRef.current;
    if (!el) {
      return;
    }
    setTrackStyle(`translateX(${direction === "next" ? 35 : -35}%)`, "0", 0);
    void el.offsetWidth; // Commit the start position before transitioning.
    setTrackStyle("", "", SWIPE_ENTER_MS);
  }, [categoryIndex, currentSlide?.id, setTrackStyle, showEndScreen]);

  function endDrag() {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      setIsDragging(false);
    }
  }

  function snapBack() {
    setTrackStyle("", "", SWIPE_SNAP_BACK_MS);
    endDrag();
  }

  /**
   * Navigates with the card fly-out/slide-in animation. Used by swipes (starting
   * from the dragged offset) as well as the side buttons and arrow keys.
   */
  function animateToSlide(direction: SwipeDirection, offsetPx = 0) {
    if (swipeAnimatingRef.current) {
      return;
    }
    const navigate = () => (direction === "next" ? goNextRef.current() : goPrevRef.current());
    const el = trackRef.current;

    if (direction === "prev" && !canGoPrev) {
      snapBack();
      navigate(); // Restarts the current slide, matching tap/keyboard behavior.
      return;
    }

    if (!el || prefersReducedMotion()) {
      setTrackStyle("", "", 0);
      endDrag();
      navigate();
      return;
    }

    swipeAnimatingRef.current = true;
    // Pause auto-advance for the duration of the animation.
    isDraggingRef.current = true;
    setIsDragging(true);
    const exitOffset =
      (direction === "next" ? -1 : 1) * Math.max(el.offsetWidth, Math.abs(offsetPx)) * 1.1;
    setTrackStyle(getSwipeTransform(exitOffset), "0", SWIPE_EXIT_MS);

    swipeTimerRef.current = window.setTimeout(() => {
      swipeTimerRef.current = null;
      swipeAnimatingRef.current = false;
      pendingEnterRef.current = direction;
      flushSync(() => {
        navigate();
        endDrag();
      });
      // If navigation didn't change the visible slide, don't leave it off-screen.
      if (pendingEnterRef.current) {
        pendingEnterRef.current = null;
        setTrackStyle("", "", SWIPE_ENTER_MS);
      }
    }, SWIPE_EXIT_MS);
  }

  // Keep the keyboard handler pointed at the latest render's animateToSlide.
  useEffect(() => {
    animateToSlideRef.current = (direction) => animateToSlide(direction);
  });

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (
      event.button !== 0 ||
      showEndScreen ||
      swipeAnimatingRef.current ||
      isSwipeBlockedTarget(event.target)
    ) {
      return;
    }
    clearSuppressClick();
    pointerDownRef.current = true;
    didHoldRef.current = false;
    pointerStartRef.current = { x: event.clientX, y: event.clientY };
    pointerOnInteractiveRef.current = isInteractiveTarget(event.target);
    clearHoldTimer();
    if (pointerOnInteractiveRef.current) {
      return;
    }
    holdTimerRef.current = window.setTimeout(() => {
      didHoldRef.current = true;
      setIsHolding(true);
    }, HOLD_THRESHOLD_MS);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!pointerDownRef.current || swipeAnimatingRef.current) {
      return;
    }
    const dx = event.clientX - pointerStartRef.current.x;
    const dy = event.clientY - pointerStartRef.current.y;
    // A moving finger is a swipe/drag in progress, not a hold-to-pause.
    if (exceedsTapSlop(dx, dy)) {
      clearHoldTimer();
    }
    if (!isDraggingRef.current) {
      if (!isHorizontalDrag(dx, dy)) {
        return;
      }
      isDraggingRef.current = true;
      setIsDragging(true);
    }
    setTrackStyle(getSwipeTransform(computeDragOffset(dx, canGoPrev)), "", 0);
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    if (!pointerDownRef.current) {
      return;
    }
    pointerDownRef.current = false;
    clearHoldTimer();

    const dx = event.clientX - pointerStartRef.current.x;
    const gesture = classifyPointerGesture(dx, event.clientY - pointerStartRef.current.y);
    const wasDragging = isDraggingRef.current;

    const wasHolding = didHoldRef.current;
    if (wasHolding) {
      didHoldRef.current = false;
      setIsHolding(false);
    }

    if (gesture === "swipe-next" || gesture === "swipe-prev") {
      suppressNextClick();
      animateToSlide(gesture === "swipe-next" ? "next" : "prev", computeDragOffset(dx, canGoPrev));
      return;
    }
    if (wasDragging) {
      suppressNextClick();
      snapBack();
      return;
    }
    if (gesture === "drag" || wasHolding || pointerOnInteractiveRef.current) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const clickX = event.clientX - rect.left;
    if (clickX < rect.width * 0.3) {
      goPrev();
    } else {
      goNext();
    }
  }

  function handleClickCapture(event: React.MouseEvent<HTMLDivElement>) {
    if (suppressClickRef.current) {
      event.preventDefault();
      event.stopPropagation();
      clearSuppressClick();
    }
  }

  function handlePointerCancel() {
    pointerDownRef.current = false;
    clearHoldTimer();
    if (didHoldRef.current) {
      didHoldRef.current = false;
      setIsHolding(false);
    }
    if (isDraggingRef.current) {
      snapBack();
    }
  }

  const handleAutoplayMutedFallback = useCallback(() => {
    setIsMuted(true);
  }, []);

  const handleVideoProgress = useCallback((ratio: number) => {
    setProgress(ratio);
  }, []);

  const handleVideoError = useCallback(() => {
    setVideoFallbackActive(true);
  }, []);

  const handleAllMediaUnavailable = useCallback(() => {
    setAllMediaUnavailable(true);
    setProgress(0);
  }, []);

  const handleVideoEnded = useCallback(() => {
    if (nextSlideReadyRef.current) {
      goNext();
    } else {
      pendingVideoAdvanceRef.current = true;
      setProgress(0.98);
    }
  }, [goNext]);

  const handleVideoSelect = useCallback(() => {
    pendingVideoAdvanceRef.current = false;
    setIsPaused(false);
  }, []);

  const handleTogglePause = useCallback(() => {
    setIsPaused((p) => !p);
  }, []);

  const handleExternalVideoPlay = useCallback(() => {
    setIsPaused(true);
  }, []);

  if (!activeCategory || !currentSlide) {
    return null;
  }

  const meta = getCategoryDisplayMeta(activeCategory);
  const nextCatIdx = getNextPlayableCategoryIndex(categories, categoryIndex);
  const nextCategory = nextCatIdx >= 0 ? categories[nextCatIdx] : undefined;

  const slideLabel =
    currentSlide.kind === "ranked-message" ||
    currentSlide.kind === "sender-spotlight" ||
    currentSlide.kind === "emote-spotlight"
      ? `#${currentSlide.item.rank} of ${currentSlide.totalItems}`
      : currentSlide.kind === "category-intro"
        ? "Intro"
        : "Empty";

  return (
    <div
      className={`story-viewport ${meta.themeClass}`}
      role="region"
      aria-label={`${meta.shortTitle} story slideshow`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onClickCapture={handleClickCapture}
    >
      {/* Top HUD */}
      <header className="story-hud-top">
        <div className="story-progress-bars" role="tablist" aria-label="Story slides">
          {slides.map((slide, idx) => {
            const fillPct =
              showEndScreen || idx < slideIndex
                ? 100
                : idx === slideIndex
                  ? Math.round(progress * 1000) / 10
                  : 0;

            return (
              <button
                key={slide.id}
                type="button"
                className="story-progress-segment"
                onClick={() => jumpToSlide(idx)}
                aria-label={`Jump to slide ${idx + 1} of ${slides.length}`}
                aria-current={idx === slideIndex && !showEndScreen ? "step" : undefined}
                data-story-interactive="true"
              >
                <span className="story-progress-fill" style={{ width: `${fillPct}%` }} />
              </button>
            );
          })}
        </div>

        <div className="story-header-bar">
          <div className="story-header-left">
            <span className="story-header-icon" aria-hidden="true">
              {meta.icon}
            </span>
            <span className="story-header-title">{meta.shortTitle}</span>
            {mode === "play-all" && <span className="story-mode-badge">Play All</span>}
            <span className="story-header-step">{slideLabel}</span>
            {isHolding && <span className="story-paused-pill">Paused</span>}
          </div>

          <div className="story-header-controls">
            <button
              type="button"
              className="story-hud-btn"
              onClick={() => setIsPaused((p) => !p)}
              aria-label={isPaused ? "Resume slideshow" : "Pause slideshow"}
              title={isPaused ? "Resume (Space)" : "Pause (Space)"}
              data-story-interactive="true"
            >
              {isPaused ? "▶" : "⏸"}
            </button>
            {showVolumeControl && (
              <VolumeControl
                effectiveVolume={effectiveVolume}
                onToggleMute={toggleMute}
                onVolumeChange={handleVolumeChange}
              />
            )}
            <button
              type="button"
              className="story-hud-btn story-hud-close"
              onClick={onClose}
              aria-label="Close slideshow and return to categories"
              title="Close (Esc)"
              data-story-interactive="true"
            >
              ✕
            </button>
          </div>
        </div>
      </header>

      {/* Active Slide or End Screen */}
      {showEndScreen ? (
        <CategoryEndScreen
          year={year}
          category={activeCategory}
          mode={mode}
          nextCategory={nextCategory}
          onReplay={handleReplay}
          onNextCategory={nextCategory ? () => onSelectCategory(nextCategory.id) : undefined}
          onBackToPicker={onClose}
        />
      ) : (
        <>
          <div ref={trackRef} className="story-swipe-track">
            <StorySlideView
              key={currentSlide.id}
              slide={currentSlide}
              isPaused={effectivelyPaused}
              isMuted={isMuted}
              volume={volume}
              onAutoplayMutedFallback={handleAutoplayMutedFallback}
              onVideoProgress={handleVideoProgress}
              onVideoEnded={handleVideoEnded}
              onVideoError={handleVideoError}
              onAllMediaUnavailable={handleAllMediaUnavailable}
              onVideoSelect={handleVideoSelect}
              onTogglePause={handleTogglePause}
              onExternalVideoPlay={handleExternalVideoPlay}
            />
          </div>

          <button
            type="button"
            className="story-edge-nav story-edge-prev"
            onClick={() => animateToSlide("prev")}
            aria-label="Previous slide"
            data-story-interactive="true"
          >
            ‹
          </button>
          <button
            type="button"
            className="story-edge-nav story-edge-next"
            onClick={() => animateToSlide("next")}
            aria-label="Next slide"
            data-story-interactive="true"
          >
            ›
          </button>
        </>
      )}
    </div>
  );
}
