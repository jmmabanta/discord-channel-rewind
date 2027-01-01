import { describe, expect, it } from "vitest";
import type { RewindMessage } from "@rewind/core";
import {
  computeBentoLayout,
  estimateHighlightCardHeight,
  evaluatePlanWithHeights,
  getMaxColumnsForViewportWidth,
  shouldAdoptRefinedLayout,
  solveFixedColumnBento,
} from "./spotlightBentoLayout";

function makeMessage(overrides: Partial<RewindMessage> = {}): RewindMessage {
  return {
    id: "m1",
    authorId: "u1",
    authorName: "Alice",
    authorIsBot: false,
    content: "Short message",
    timestamp: "2026-06-01T12:00:00.000Z",
    reactionCount: 5,
    reactions: [{ emoji: "🔥", count: 5 }],
    mediaType: "text",
    mediaItems: [],
    jumpUrl: "https://discord.com/channels/1/2/m1",
    ...overrides,
  };
}

describe("spotlightBentoLayout", () => {
  describe("getMaxColumnsForViewportWidth", () => {
    it("maps viewport breakpoints to 1, 2, or 3 columns", () => {
      expect(getMaxColumnsForViewportWidth(390)).toBe(1);
      expect(getMaxColumnsForViewportWidth(720)).toBe(1);
      expect(getMaxColumnsForViewportWidth(721)).toBe(2);
      expect(getMaxColumnsForViewportWidth(1100)).toBe(2);
      expect(getMaxColumnsForViewportWidth(1101)).toBe(3);
      expect(getMaxColumnsForViewportWidth(1440)).toBe(3);
    });
  });

  describe("computeBentoLayout", () => {
    it("handles empty highlights cleanly", () => {
      const plan = computeBentoLayout([], {
        maxColumns: 3,
        gapPx: 16,
        targetViewportHeightPx: 680,
      });
      expect(plan.columnCount).toBe(1);
      expect(plan.columns).toEqual([]);
      expect(plan.maxColumnHeight).toBe(0);
      expect(plan.imbalance).toBe(0);
    });

    it("caps column count for 1 and 2 highlights", () => {
      const one = computeBentoLayout([260], {
        maxColumns: 3,
        gapPx: 16,
        targetViewportHeightPx: 680,
      });
      expect(one.columnCount).toBe(1);
      expect(one.columns[0]?.itemIndices).toEqual([0]);

      const two = computeBentoLayout([260, 220], {
        maxColumns: 3,
        gapPx: 16,
        targetViewportHeightPx: 680,
      });
      expect(two.columnCount).toBe(2);
      expect(two.templateColumns).toBe("minmax(0, 1.18fr) minmax(0, 1fr)");
      expect(two.columns.map((c) => c.itemIndices)).toEqual([[0], [1]]);
    });

    it("always pins #1 at the top of column 0 across desktop, tablet, and mobile", () => {
      const heights = [180, 220, 420, 200, 190];
      for (const maxColumns of [1, 2, 3] as const) {
        const plan = computeBentoLayout(heights, {
          maxColumns,
          gapPx: 16,
          targetViewportHeightPx: 680,
        });
        expect(plan.columns[0]?.itemIndices[0]).toBe(0);
        const flattened = plan.columns.flatMap((c) => c.itemIndices).sort((a, b) => a - b);
        expect(flattened).toEqual([0, 1, 2, 3, 4]);
      }
    });

    it("keeps tall hero solo in col 0 and splits 4 uniform cards 2x2 across cols 1 and 2", () => {
      const plan = computeBentoLayout([420, 200, 200, 200, 200], {
        maxColumns: 3,
        gapPx: 16,
        targetViewportHeightPx: 680,
      });
      expect(plan.columnCount).toBe(3);
      expect(plan.templateColumns).toBe("minmax(0, 1.24fr) minmax(0, 1fr) minmax(0, 1fr)");
      expect(plan.columns[0]?.itemIndices).toEqual([0]);
      expect(plan.columns[1]?.itemIndices.length).toBe(2);
      expect(plan.columns[2]?.itemIndices.length).toBe(2);
      expect(plan.maxColumnHeight).toBe(420);
      expect(plan.imbalance).toBe(4);
    });

    it("tucks shorter cards beneath a short hero when another highlight is tall", () => {
      const plan = computeBentoLayout([180, 180, 180, 180, 450], {
        maxColumns: 3,
        gapPx: 16,
        targetViewportHeightPx: 680,
      });
      expect(plan.columnCount).toBe(3);
      expect(plan.columns[0]?.itemIndices.length).toBeGreaterThan(1);
      expect(plan.columns.some((c) => c.itemIndices.length === 1 && c.itemIndices[0] === 4)).toBe(
        true,
      );
      expect(plan.maxColumnHeight).toBe(450);
    });

    it("auto-selects 2 columns for 4 equal-height cards on desktop (flush 2x2)", () => {
      const plan = computeBentoLayout([220, 220, 220, 220], {
        maxColumns: 3,
        gapPx: 16,
        targetViewportHeightPx: 680,
      });
      expect(plan.columnCount).toBe(2);
      expect(plan.columns.map((c) => c.itemIndices)).toEqual([
        [0, 1],
        [2, 3],
      ]);
      expect(plan.imbalance).toBe(0);
    });

    it("auto-selects 2 columns for 3 cards with 1 tall hero + 2 short", () => {
      const plan = computeBentoLayout([420, 200, 200], {
        maxColumns: 3,
        gapPx: 16,
        targetViewportHeightPx: 680,
      });
      expect(plan.columnCount).toBe(2);
      expect(plan.columns.map((c) => c.itemIndices)).toEqual([[0], [1, 2]]);
    });

    it("auto-selects 3 columns for 3 equal-height cards on desktop", () => {
      const plan = computeBentoLayout([220, 220, 220], {
        maxColumns: 3,
        gapPx: 16,
        targetViewportHeightPx: 680,
      });
      expect(plan.columnCount).toBe(3);
      expect(plan.columns.map((c) => c.itemIndices)).toEqual([[0], [1], [2]]);
    });

    it("supports greedy fallback for more than 9 items while preserving rank order per column", () => {
      const heights = [300, 180, 250, 140, 220, 190, 210, 160, 240, 175, 195];
      const plan = solveFixedColumnBento(heights, 3, { gapPx: 16 });
      expect(plan.columns[0]?.itemIndices[0]).toBe(0);
      for (const col of plan.columns) {
        const sorted = [...col.itemIndices].sort((a, b) => a - b);
        expect(col.itemIndices).toEqual(sorted);
      }
      expect(plan.columns.flatMap((c) => c.itemIndices).sort((a, b) => a - b)).toEqual(
        heights.map((_, i) => i),
      );
    });

    it("sets stretchToFlush only within both pixel and ratio thresholds", () => {
      // max=400: col 0 has 400 (shortfall 0 -> false), col 1 has 320 (shortfall 80, 20% -> true),
      // col 2 has 250 (shortfall 150 > 110 -> false)
      const plan = solveFixedColumnBento([400, 320, 250], 3, {
        gapPx: 16,
        flushThresholdPx: 110,
        flushMaxRatio: 0.25,
      });
      const byFirstItem = new Map(plan.columns.map((c) => [c.itemIndices[0], c.stretchToFlush]));
      expect(byFirstItem.get(0)).toBe(false);
      expect(byFirstItem.get(1)).toBe(true);
      expect(byFirstItem.get(2)).toBe(false);

      // Ratio check: max=300, col 1 has 200 -> shortfall 100 <= 110, but 100/300 = 33% > 25% -> false
      const ratioPlan = solveFixedColumnBento([300, 200], 2, {
        gapPx: 16,
        flushThresholdPx: 110,
        flushMaxRatio: 0.25,
      });
      expect(ratioPlan.columns[1]?.stretchToFlush).toBe(false);
    });
  });

  describe("estimateHighlightCardHeight", () => {
    it("scales with hero flag, text length, reply preview, context strips, and reactions", () => {
      const base = makeMessage({ content: "Hi" });
      const compactH = estimateHighlightCardHeight(base, { isHero: false, columnWidthPx: 300 });
      const heroH = estimateHighlightCardHeight(base, { isHero: true, columnWidthPx: 370 });
      expect(heroH).toBeGreaterThan(compactH);

      const withReply = makeMessage({
        content: "Hi",
        replyTo: { status: "ok", authorName: "Bob", content: "Original" },
      });
      expect(estimateHighlightCardHeight(withReply, { isHero: false, columnWidthPx: 300 })).toBe(
        compactH + 24,
      );

      const withContext = makeMessage({
        content: "Hi",
        context: {
          before: {
            id: "b1",
            authorId: "u2",
            authorName: "Bob",
            content: "Before",
            timestamp: "2026-06-01T11:59:00.000Z",
          },
          after: {
            id: "a1",
            authorId: "u3",
            authorName: "Carol",
            content: "After",
            timestamp: "2026-06-01T12:01:00.000Z",
          },
        },
      });
      expect(estimateHighlightCardHeight(withContext, { isHero: false, columnWidthPx: 300 })).toBe(
        compactH + 108,
      );

      const longMsg = makeMessage({ content: "Word ".repeat(80) });
      expect(
        estimateHighlightCardHeight(longMsg, { isHero: false, columnWidthPx: 300 }),
      ).toBeGreaterThan(compactH + 100);

      const manyReactions = makeMessage({
        content: "Hi",
        reactions: Array.from({ length: 7 }, (_, i) => ({ emoji: `e${i}`, count: 2 })),
      });
      expect(
        estimateHighlightCardHeight(manyReactions, { isHero: false, columnWidthPx: 300 }),
      ).toBe(compactH + 28);
    });

    it("estimates image dimensions, vertical external videos, and tweets", () => {
      const textOnly = estimateHighlightCardHeight(makeMessage({ content: "" }), {
        isHero: false,
        columnWidthPx: 300,
      });

      const wideImage = makeMessage({
        content: "",
        mediaType: "picture",
        mediaItems: [{ url: "https://cdn.example/wide.png", width: 1600, height: 900 }],
      });
      const tallImage = makeMessage({
        content: "",
        mediaType: "picture",
        mediaItems: [{ url: "https://cdn.example/tall.png", width: 600, height: 1200 }],
      });
      const verticalVideo = makeMessage({
        content: "",
        mediaType: "video",
        mediaItems: [
          {
            kind: "external-video",
            url: "https://www.youtube.com/shorts/dQw4w9WgXcQ",
          },
        ],
      });
      const tweet = makeMessage({
        content: "",
        mediaType: "video",
        mediaItems: [
          {
            kind: "external-video",
            url: "https://x.com/user/status/1234567890",
          },
        ],
      });

      const wideH = estimateHighlightCardHeight(wideImage, { isHero: false, columnWidthPx: 300 });
      const tallH = estimateHighlightCardHeight(tallImage, { isHero: false, columnWidthPx: 300 });
      const shortH = estimateHighlightCardHeight(verticalVideo, {
        isHero: false,
        columnWidthPx: 300,
      });
      const tweetH = estimateHighlightCardHeight(tweet, { isHero: false, columnWidthPx: 300 });

      expect(tallH).toBeGreaterThan(wideH);
      expect(tallH).toBe(textOnly + 190);
      expect(shortH).toBe(textOnly + 270);
      expect(tweetH).toBe(textOnly + 285);
      expect(
        estimateHighlightCardHeight(verticalVideo, { isHero: true, columnWidthPx: 370 }),
      ).toBeGreaterThan(shortH);
    });
  });

  describe("shouldAdoptRefinedLayout", () => {
    it("ignores identical layouts and improvements below threshold", () => {
      const base = solveFixedColumnBento([200, 220, 200], 3, { gapPx: 16 });
      expect(shouldAdoptRefinedLayout(base, base)).toBe(false);

      const slightlyBetter = {
        ...base,
        columns: [
          { itemIndices: [0], height: 200, stretchToFlush: false },
          { itemIndices: [2], height: 210, stretchToFlush: false },
          { itemIndices: [1], height: 210, stretchToFlush: false },
        ],
        maxColumnHeight: 210,
        imbalance: 10,
      };
      expect(shouldAdoptRefinedLayout(base, slightlyBetter, 24)).toBe(false);
    });

    it("adopts layouts that meaningfully improve imbalance or max height", () => {
      const stale = solveFixedColumnBento([200, 200, 200, 200], 2, { gapPx: 16 });
      const realHeights = [180, 420, 180, 180];
      const staleWithReal = evaluatePlanWithHeights(stale, realHeights, 16);
      const refined = computeBentoLayout(realHeights, {
        maxColumns: 3,
        gapPx: 16,
        targetViewportHeightPx: 680,
      });

      expect(staleWithReal.imbalance).toBeGreaterThan(refined.imbalance + 24);
      expect(shouldAdoptRefinedLayout(staleWithReal, refined, 24)).toBe(true);
    });
  });
});
