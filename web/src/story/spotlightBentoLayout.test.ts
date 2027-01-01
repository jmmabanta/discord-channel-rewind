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
        gapPx: 12,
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
        gapPx: 12,
        targetViewportHeightPx: 680,
      });
      expect(one.columnCount).toBe(1);
      expect(one.columns[0]?.itemIndices).toEqual([0]);
      expect(one.columns[0]?.stretchToFlush).toBe(false);

      const two = computeBentoLayout([260, 220], {
        maxColumns: 3,
        gapPx: 12,
        targetViewportHeightPx: 680,
      });
      expect(two.columnCount).toBe(2);
      expect(two.templateColumns).toBe("minmax(0, 1.18fr) minmax(0, 1fr)");
      expect(two.columns.map((c) => c.itemIndices)).toEqual([[0], [1]]);
      expect(two.columns.every((c) => c.stretchToFlush)).toBe(true);
    });

    it("always pins #1 at the top of column 0 across desktop, tablet, and mobile", () => {
      const heights = [180, 220, 320, 200, 190, 210];
      for (const maxColumns of [1, 2, 3] as const) {
        const plan = computeBentoLayout(heights, {
          maxColumns,
          gapPx: 12,
          targetViewportHeightPx: 680,
        });
        expect(plan.columns[0]?.itemIndices[0]).toBe(0);
        const flattened = plan.columns.flatMap((c) => c.itemIndices).sort((a, b) => a - b);
        expect(flattened).toEqual([0, 1, 2, 3, 4, 5]);
      }
    });

    it("packs 6 highlights into a balanced flush 2x3 grid on desktop", () => {
      const uniform = computeBentoLayout([240, 220, 220, 220, 220, 220], {
        maxColumns: 3,
        gapPx: 12,
        targetViewportHeightPx: 680,
      });
      expect(uniform.columnCount).toBe(3);
      expect(uniform.templateColumns).toBe("minmax(0, 1.24fr) minmax(0, 1fr) minmax(0, 1fr)");
      expect(uniform.columns.map((c) => c.itemIndices.length)).toEqual([2, 2, 2]);
      expect(uniform.maxColumnHeight).toBe(472);
      expect(uniform.imbalance).toBe(20);
      expect(uniform.columns.every((c) => c.stretchToFlush)).toBe(true);
    });

    it("keeps tall hero solo in col 0 and splits 4 uniform cards 2x2 across cols 1 and 2", () => {
      const plan = computeBentoLayout([420, 200, 200, 200, 200], {
        maxColumns: 3,
        gapPx: 12,
        targetViewportHeightPx: 680,
      });
      expect(plan.columnCount).toBe(3);
      expect(plan.templateColumns).toBe("minmax(0, 1.24fr) minmax(0, 1fr) minmax(0, 1fr)");
      expect(plan.columns[0]?.itemIndices).toEqual([0]);
      expect(plan.columns[1]?.itemIndices.length).toBe(2);
      expect(plan.columns[2]?.itemIndices.length).toBe(2);
      expect(plan.maxColumnHeight).toBe(420);
      expect(plan.imbalance).toBe(8);
    });

    it("tucks shorter cards beneath a short hero when another highlight is tall", () => {
      const plan = computeBentoLayout([180, 180, 180, 180, 450], {
        maxColumns: 3,
        gapPx: 12,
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
        gapPx: 12,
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
        gapPx: 12,
        targetViewportHeightPx: 680,
      });
      expect(plan.columnCount).toBe(2);
      expect(plan.columns.map((c) => c.itemIndices)).toEqual([[0], [1, 2]]);
    });

    it("auto-selects 3 columns for 3 equal-height cards on desktop", () => {
      const plan = computeBentoLayout([220, 220, 220], {
        maxColumns: 3,
        gapPx: 12,
        targetViewportHeightPx: 680,
      });
      expect(plan.columnCount).toBe(3);
      expect(plan.columns.map((c) => c.itemIndices)).toEqual([[0], [1], [2]]);
    });

    it("supports greedy fallback for more than 9 items while preserving rank order per column", () => {
      const heights = [300, 180, 250, 140, 220, 190, 210, 160, 240, 175, 195];
      const plan = solveFixedColumnBento(heights, 3, { gapPx: 12 });
      expect(plan.columns[0]?.itemIndices[0]).toBe(0);
      for (const col of plan.columns) {
        const sorted = [...col.itemIndices].sort((a, b) => a - b);
        expect(col.itemIndices).toEqual(sorted);
      }
      expect(plan.columns.flatMap((c) => c.itemIndices).sort((a, b) => a - b)).toEqual(
        heights.map((_, i) => i),
      );
    });

    it("always sets stretchToFlush true for multi-column and false for single-column layouts", () => {
      const multi = solveFixedColumnBento([400, 200, 180], 3, { gapPx: 12 });
      expect(multi.columns.every((c) => c.stretchToFlush)).toBe(true);

      const twoCol = solveFixedColumnBento([400, 150], 2, { gapPx: 12 });
      expect(twoCol.columns.every((c) => c.stretchToFlush)).toBe(true);

      const single = solveFixedColumnBento([200, 250, 180], 1, { gapPx: 12 });
      expect(single.columns.every((c) => !c.stretchToFlush)).toBe(true);
    });
  });

  describe("estimateHighlightCardHeight", () => {
    it("scales with hero flag, reply preview, 1-line context strips, clamped prose, and reactions", () => {
      const base = makeMessage({ content: "Hi" });
      const compactH = estimateHighlightCardHeight(base, { isHero: false, columnWidthPx: 340 });
      const heroH = estimateHighlightCardHeight(base, { isHero: true, columnWidthPx: 420 });
      expect(heroH).toBeGreaterThan(compactH);

      const withReply = makeMessage({
        content: "Hi",
        replyTo: { status: "ok", authorName: "Bob", content: "Original" },
      });
      expect(estimateHighlightCardHeight(withReply, { isHero: false, columnWidthPx: 340 })).toBe(
        compactH + 18,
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
      expect(estimateHighlightCardHeight(withContext, { isHero: false, columnWidthPx: 340 })).toBe(
        compactH + 72,
      );

      const fourLines = makeMessage({ content: "a\nb\nc\nd" });
      const twentyLines = makeMessage({ content: "line\n".repeat(20) });
      const fourH = estimateHighlightCardHeight(fourLines, { isHero: false, columnWidthPx: 340 });
      const twentyH = estimateHighlightCardHeight(twentyLines, {
        isHero: false,
        columnWidthPx: 340,
      });
      expect(twentyH).toBe(fourH);

      const heroFiveLines = makeMessage({ content: "a\nb\nc\nd\ne" });
      const heroTwentyLines = makeMessage({ content: "line\n".repeat(20) });
      expect(
        estimateHighlightCardHeight(heroTwentyLines, { isHero: true, columnWidthPx: 420 }),
      ).toBe(estimateHighlightCardHeight(heroFiveLines, { isHero: true, columnWidthPx: 420 }));

      const manyReactions = makeMessage({
        content: "Hi",
        reactions: Array.from({ length: 7 }, (_, i) => ({ emoji: `e${i}`, count: 2 })),
      });
      expect(
        estimateHighlightCardHeight(manyReactions, { isHero: false, columnWidthPx: 340 }),
      ).toBe(compactH + 26);
    });

    it("uses single-row multi-media height and uniform at-rest external embed heights", () => {
      const textOnly = estimateHighlightCardHeight(makeMessage({ content: "" }), {
        isHero: false,
        columnWidthPx: 340,
      });
      const heroTextOnly = estimateHighlightCardHeight(makeMessage({ content: "" }), {
        isHero: true,
        columnWidthPx: 420,
      });

      const twoImages = makeMessage({
        content: "",
        mediaType: "picture",
        mediaItems: [
          { url: "https://cdn.example/1.png", width: 800, height: 600 },
          { url: "https://cdn.example/2.png", width: 800, height: 600 },
        ],
      });
      const fourImages = makeMessage({
        content: "",
        mediaType: "picture",
        mediaItems: [
          { url: "https://cdn.example/1.png", width: 800, height: 600 },
          { url: "https://cdn.example/2.png", width: 800, height: 600 },
          { url: "https://cdn.example/3.png", width: 800, height: 600 },
          { url: "https://cdn.example/4.png", width: 800, height: 600 },
        ],
      });
      expect(estimateHighlightCardHeight(twoImages, { isHero: false, columnWidthPx: 340 })).toBe(
        textOnly + 132,
      );
      expect(estimateHighlightCardHeight(fourImages, { isHero: false, columnWidthPx: 340 })).toBe(
        textOnly + 132,
      );
      expect(estimateHighlightCardHeight(fourImages, { isHero: true, columnWidthPx: 420 })).toBe(
        heroTextOnly + 155,
      );

      const wideImage = makeMessage({
        content: "",
        mediaType: "picture",
        mediaItems: [{ url: "https://cdn.example/wide.png", width: 2400, height: 600 }],
      });
      const tallImage = makeMessage({
        content: "",
        mediaType: "picture",
        mediaItems: [{ url: "https://cdn.example/tall.png", width: 600, height: 1200 }],
      });
      expect(estimateHighlightCardHeight(wideImage, { isHero: false, columnWidthPx: 340 })).toBe(
        textOnly + 88,
      );
      expect(estimateHighlightCardHeight(tallImage, { isHero: false, columnWidthPx: 340 })).toBe(
        textOnly + 140,
      );

      const youtube = makeMessage({
        content: "",
        mediaType: "video",
        mediaItems: [
          { kind: "external-video", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
        ],
      });
      const verticalVideo = makeMessage({
        content: "",
        mediaType: "video",
        mediaItems: [{ kind: "external-video", url: "https://www.youtube.com/shorts/dQw4w9WgXcQ" }],
      });
      const tweet = makeMessage({
        content: "",
        mediaType: "video",
        mediaItems: [{ kind: "external-video", url: "https://x.com/user/status/1234567890" }],
      });

      expect(estimateHighlightCardHeight(youtube, { isHero: false, columnWidthPx: 340 })).toBe(
        textOnly + 145,
      );
      expect(
        estimateHighlightCardHeight(verticalVideo, { isHero: false, columnWidthPx: 340 }),
      ).toBe(textOnly + 145);
      expect(estimateHighlightCardHeight(tweet, { isHero: false, columnWidthPx: 340 })).toBe(
        textOnly + 145,
      );
      expect(estimateHighlightCardHeight(verticalVideo, { isHero: true, columnWidthPx: 420 })).toBe(
        heroTextOnly + 165,
      );
    });
  });

  describe("shouldAdoptRefinedLayout", () => {
    it("ignores identical layouts and improvements below threshold", () => {
      const base = solveFixedColumnBento([200, 220, 200], 3, { gapPx: 12 });
      expect(shouldAdoptRefinedLayout(base, base)).toBe(false);

      const slightlyBetter = {
        ...base,
        columns: [
          { itemIndices: [0], height: 200, stretchToFlush: true },
          { itemIndices: [2], height: 210, stretchToFlush: true },
          { itemIndices: [1], height: 210, stretchToFlush: true },
        ],
        maxColumnHeight: 210,
        imbalance: 10,
      };
      expect(shouldAdoptRefinedLayout(base, slightlyBetter, 24)).toBe(false);
    });

    it("adopts layouts that meaningfully improve imbalance or max height", () => {
      const stale = solveFixedColumnBento([200, 200, 200, 200], 2, { gapPx: 12 });
      const realHeights = [180, 420, 180, 180];
      const staleWithReal = evaluatePlanWithHeights(stale, realHeights, 12);
      const refined = computeBentoLayout(realHeights, {
        maxColumns: 3,
        gapPx: 12,
        targetViewportHeightPx: 680,
      });

      expect(staleWithReal.imbalance).toBeGreaterThan(refined.imbalance + 24);
      expect(shouldAdoptRefinedLayout(staleWithReal, refined, 24)).toBe(true);
    });
  });
});
