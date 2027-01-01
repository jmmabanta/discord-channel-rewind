import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RewindMessage } from "@rewind/core";
import {
  computeBentoLayout,
  estimateHighlightCardHeight,
  evaluatePlanWithHeights,
  getMaxColumnsForViewportWidth,
  shouldAdoptRefinedLayout,
  type BentoLayoutOptions,
  type BentoLayoutPlan,
} from "../story/spotlightBentoLayout";
import { MessageCard } from "./MessageCard";

export interface SpotlightBentoGridProps {
  slideKey: string;
  highlights: readonly RewindMessage[];
  highlightEmoteKey?: string;
  onExternalVideoPlay?: () => void;
}

const MAX_REFINEMENT_PASSES = 2;
const DESKTOP_GAP_PX = 12;
const MOBILE_GAP_PX = 12;

function readViewportSize(): { width: number; height: number } {
  if (typeof window === "undefined") {
    return { width: 1280, height: 800 };
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

function parsePx(value: string): number {
  const num = Number.parseFloat(value);
  return Number.isFinite(num) ? num : 0;
}

function measureNaturalCardHeight(
  slotEl: HTMLElement,
  isHero: boolean,
  mediaCount: number,
): number {
  const cardEl = slotEl.querySelector<HTMLElement>(".message-card");
  if (!cardEl) {
    return Math.round(slotEl.getBoundingClientRect().height);
  }

  const cardStyle = window.getComputedStyle(cardEl);
  const cardRowGap = parsePx(cardStyle.rowGap);
  let total =
    parsePx(cardStyle.paddingTop) +
    parsePx(cardStyle.paddingBottom) +
    parsePx(cardStyle.borderTopWidth) +
    parsePx(cardStyle.borderBottomWidth);

  let visibleCardChildren = 0;
  for (const child of Array.from(cardEl.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (window.getComputedStyle(child).display === "none") continue;
    visibleCardChildren += 1;

    if (child.classList.contains("message-card-main")) {
      const mainStyle = window.getComputedStyle(child);
      const mainRowGap = parsePx(mainStyle.rowGap);
      total +=
        parsePx(mainStyle.paddingTop) +
        parsePx(mainStyle.paddingBottom) +
        parsePx(mainStyle.borderTopWidth) +
        parsePx(mainStyle.borderBottomWidth);

      let visibleMainChildren = 0;
      for (const mainChild of Array.from(child.children)) {
        if (!(mainChild instanceof HTMLElement)) continue;
        const mainChildStyle = window.getComputedStyle(mainChild);
        if (mainChildStyle.display === "none") continue;
        visibleMainChildren += 1;

        const rawHeight = mainChild.getBoundingClientRect().height;
        if (mainChild.classList.contains("message-media-list")) {
          // Cap at-rest media height so flush-stretch expansion inside a shorter
          // column never inflates the card's measured natural height.
          const isPlayingEmbed = Boolean(mainChild.querySelector(".external-video-card-playing"));
          if (isPlayingEmbed) {
            total += rawHeight;
          } else {
            const atRestCap = mediaCount >= 2 ? (isHero ? 155 : 132) : isHero ? 165 : 145;
            total += Math.min(rawHeight, atRestCap);
          }
        } else {
          total += rawHeight;
        }

        // Preserve intentional negative margin on compact reply previews while
        // ignoring flex-resolved `margin-top: auto` space on `.message-reactions`.
        const marginBottom = parsePx(mainChildStyle.marginBottom);
        if (marginBottom < 0) {
          total += marginBottom;
        }
      }

      if (visibleMainChildren > 1) {
        total += (visibleMainChildren - 1) * mainRowGap;
      }
    } else {
      total += child.getBoundingClientRect().height;
    }
  }

  if (visibleCardChildren > 1) {
    total += (visibleCardChildren - 1) * cardRowGap;
  }

  return Math.round(total);
}

function flushFlagsEqual(a: BentoLayoutPlan, b: BentoLayoutPlan): boolean {
  if (a.columns.length !== b.columns.length) return false;
  for (let i = 0; i < a.columns.length; i += 1) {
    if (a.columns[i]?.stretchToFlush !== b.columns[i]?.stretchToFlush) {
      return false;
    }
  }
  return true;
}

export function SpotlightBentoGrid({
  slideKey,
  highlights,
  highlightEmoteKey,
  onExternalVideoPlay,
}: SpotlightBentoGridProps) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [viewport, setViewport] = useState(readViewportSize);
  const [containerWidth, setContainerWidth] = useState(0);
  const [refinedState, setRefinedState] = useState<{
    key: string;
    plan: BentoLayoutPlan;
  } | null>(null);

  const maxColumns = getMaxColumnsForViewportWidth(viewport.width);
  const gapPx = maxColumns === 1 ? MOBILE_GAP_PX : DESKTOP_GAP_PX;
  const targetViewportHeightPx = Math.max(320, Math.round(viewport.height * 0.88 - 96));
  const layoutKey = `${slideKey}::${maxColumns}::${highlights.length}`;

  const layoutOptions = useMemo<BentoLayoutOptions>(
    () => ({
      maxColumns,
      gapPx,
      targetViewportHeightPx,
    }),
    [maxColumns, gapPx, targetViewportHeightPx],
  );

  const initialPlan = useMemo<BentoLayoutPlan>(() => {
    const effectiveCols = Math.min(maxColumns, Math.max(1, highlights.length));
    const fallbackWidth =
      viewport.width <= 720
        ? viewport.width * 0.92 - 24
        : Math.min(viewport.width * 0.88, viewport.width - 152) - 48;
    const availableWidth = containerWidth > 0 ? containerWidth : fallbackWidth;
    const usableWidth = Math.max(220, availableWidth - (effectiveCols - 1) * gapPx);

    const heroWeight = effectiveCols === 3 ? 1.24 : effectiveCols === 2 ? 1.18 : 1;
    const totalWeight = effectiveCols === 3 ? 3.24 : effectiveCols === 2 ? 2.18 : 1;
    const heroColWidth = usableWidth * (heroWeight / totalWeight);
    const secondaryColWidth = usableWidth * (1 / totalWeight);

    const estimatedHeights = highlights.map((msg, idx) =>
      estimateHighlightCardHeight(msg, {
        isHero: idx === 0,
        columnWidthPx: idx === 0 ? heroColWidth : secondaryColWidth,
      }),
    );

    return computeBentoLayout(estimatedHeights, layoutOptions);
  }, [containerWidth, gapPx, highlights, layoutOptions, maxColumns, viewport.width]);

  const activePlan = refinedState?.key === layoutKey ? refinedState.plan : initialPlan;
  const activePlanRef = useRef(activePlan);
  const lockKeyRef = useRef(layoutKey);
  const interactionLockedRef = useRef(false);
  const refinementCountRef = useRef(0);

  if (lockKeyRef.current !== layoutKey) {
    lockKeyRef.current = layoutKey;
    interactionLockedRef.current = false;
    refinementCountRef.current = 0;
  }

  useLayoutEffect(() => {
    activePlanRef.current = activePlan;
  }, [activePlan]);

  useEffect(() => {
    const handleResize = () => {
      setViewport(readViewportSize());
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    const gridEl = gridRef.current;
    if (!gridEl || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.round(entry.contentRect.width);
      if (nextWidth > 0) {
        setContainerWidth((prev) => (Math.abs(prev - nextWidth) >= 8 ? nextWidth : prev));
      }
    });

    observer.observe(gridEl);
    return () => observer.disconnect();
  }, []);

  const measureAndRefine = useCallback(() => {
    if (highlights.length <= 1) return;

    const measuredHeights: number[] = [];
    for (let i = 0; i < highlights.length; i += 1) {
      const slotEl = slotRefs.current.get(i);
      const msg = highlights[i];
      if (!slotEl || !msg) return;
      const height = measureNaturalCardHeight(slotEl, i === 0, msg.mediaItems.length);
      if (!Number.isFinite(height) || height <= 0) return;
      measuredHeights.push(height);
    }

    const current = activePlanRef.current;
    const currentEvaluated = evaluatePlanWithHeights(current, measuredHeights, gapPx);

    if (!interactionLockedRef.current && refinementCountRef.current < MAX_REFINEMENT_PASSES) {
      const candidate = computeBentoLayout(measuredHeights, layoutOptions);
      if (shouldAdoptRefinedLayout(currentEvaluated, candidate)) {
        refinementCountRef.current += 1;
        activePlanRef.current = candidate;
        setRefinedState({ key: layoutKey, plan: candidate });
        return;
      }
    }

    if (!flushFlagsEqual(current, currentEvaluated)) {
      activePlanRef.current = currentEvaluated;
      setRefinedState({ key: layoutKey, plan: currentEvaluated });
    }
  }, [gapPx, highlights.length, layoutKey, layoutOptions]);

  useLayoutEffect(() => {
    measureAndRefine();
  }, [layoutKey, measureAndRefine]);

  useEffect(() => {
    const gridEl = gridRef.current;
    if (!gridEl || typeof ResizeObserver === "undefined" || highlights.length <= 1) {
      return;
    }

    let rafId: number | null = null;
    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measureAndRefine();
      });
    };

    const observer = new ResizeObserver(scheduleMeasure);
    for (const slotEl of slotRefs.current.values()) {
      const cardEl = slotEl.querySelector<HTMLElement>(".message-card");
      if (!cardEl) continue;
      for (const child of Array.from(cardEl.children)) {
        if (!(child instanceof HTMLElement)) continue;
        if (child.classList.contains("message-card-main")) {
          for (const mainChild of Array.from(child.children)) {
            // Skip `.message-media-list` so flush-stretched media never feeds back into RO.
            if (
              mainChild instanceof HTMLElement &&
              !mainChild.classList.contains("message-media-list")
            ) {
              observer.observe(mainChild);
            }
          }
        } else {
          observer.observe(child);
        }
      }
    }

    gridEl.addEventListener("load", scheduleMeasure, true);
    gridEl.addEventListener("loadedmetadata", scheduleMeasure, true);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      observer.disconnect();
      gridEl.removeEventListener("load", scheduleMeasure, true);
      gridEl.removeEventListener("loadedmetadata", scheduleMeasure, true);
    };
  }, [activePlan, highlights.length, measureAndRefine]);

  const setSlotRef = useCallback((idx: number, node: HTMLDivElement | null) => {
    if (node) {
      slotRefs.current.set(idx, node);
    } else {
      slotRefs.current.delete(idx);
    }
  }, []);

  const handlePointerDownCapture = useCallback(() => {
    interactionLockedRef.current = true;
  }, []);

  const handleExternalVideoPlay = useCallback(() => {
    interactionLockedRef.current = true;
    onExternalVideoPlay?.();
  }, [onExternalVideoPlay]);

  if (highlights.length === 0) {
    return null;
  }

  return (
    <div
      ref={gridRef}
      className="story-bento-grid"
      style={{ gridTemplateColumns: activePlan.templateColumns }}
      data-cols={activePlan.columnCount}
      data-item-count={highlights.length}
      onPointerDownCapture={handlePointerDownCapture}
    >
      {activePlan.columns.map((column, colIdx) => (
        <div
          key={`col-${colIdx}`}
          className="story-bento-col"
          data-hero-col={colIdx === 0 ? "true" : undefined}
          data-flush={column.stretchToFlush ? "true" : undefined}
        >
          {column.itemIndices.map((itemIdx) => {
            const msg = highlights[itemIdx];
            if (!msg) return null;
            const isHeroSolo = colIdx === 0 && column.itemIndices.length === 1;
            return (
              <div
                key={msg.id}
                ref={(node) => setSlotRef(itemIdx, node)}
                className="story-bento-slot"
                data-slot-index={itemIdx}
                data-has-media={msg.mediaItems.length > 0 ? "true" : undefined}
                data-hero-solo={isHeroSolo ? "true" : undefined}
              >
                <MessageCard
                  message={msg}
                  compact
                  featured={itemIdx === 0}
                  highlightEmoteKey={highlightEmoteKey}
                  onExternalVideoPlay={handleExternalVideoPlay}
                />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
