import { classifyMediaItem, type RewindMessage } from "@rewind/core";
import { resolveVisibleMessageContext } from "../components/MessageContext";
import { resolveExternalVideoEmbed } from "./externalVideoEmbed";

export interface BentoColumnPlan {
  itemIndices: number[];
  height: number;
  stretchToFlush: boolean;
}

export interface BentoLayoutPlan {
  columnCount: 1 | 2 | 3;
  templateColumns: string;
  columns: BentoColumnPlan[];
  maxColumnHeight: number;
  imbalance: number;
}

export interface BentoLayoutOptions {
  maxColumns: 1 | 2 | 3;
  gapPx: number;
  targetViewportHeightPx: number;
  flushThresholdPx?: number;
  flushMaxRatio?: number;
}

const DEFAULT_FLUSH_THRESHOLD_PX = 110;
const DEFAULT_FLUSH_MAX_RATIO = 0.25;
const TIE_BREAK_TOLERANCE_PX = 8;
const MAX_EXHAUSTIVE_ITEMS = 9;

export function getMaxColumnsForViewportWidth(widthPx: number): 1 | 2 | 3 {
  if (widthPx <= 720) return 1;
  if (widthPx <= 1100) return 2;
  return 3;
}

export function getTemplateColumns(columnCount: 1 | 2 | 3): string {
  if (columnCount === 1) return "minmax(0, 1fr)";
  if (columnCount === 2) return "minmax(0, 1.18fr) minmax(0, 1fr)";
  return "minmax(0, 1.24fr) minmax(0, 1fr) minmax(0, 1fr)";
}

function estimateWrappedLines(text: string, charsPerLine: number): number {
  const safeCharsPerLine = Math.max(12, Math.floor(charsPerLine));
  let lines = 0;
  for (const rawLine of text.split("\n")) {
    const trimmedLen = rawLine.length;
    if (trimmedLen === 0) {
      lines += 1;
    } else {
      lines += Math.max(1, Math.ceil(trimmedLen / safeCharsPerLine));
    }
  }
  return lines;
}

function estimateContentHeight(content: string, columnWidthPx: number, isHero: boolean): number {
  const trimmed = content.trim();
  if (!trimmed) return 0;

  const innerWidth = Math.max(160, columnWidthPx - (isHero ? 36 : 30));
  const proseLineHeight = isHero ? 23 : 20;
  const proseCharsPerLine = innerWidth / (isHero ? 8.2 : 7.5);
  const codeLineHeight = isHero ? 20 : 18;
  const codeCharsPerLine = Math.max(18, (innerWidth - 28) / 7.8);

  let total = 0;
  const codeBlockRe = /```(?:[^\n]*\n)?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = codeBlockRe.exec(trimmed)) !== null) {
    const before = trimmed.slice(lastIndex, match.index).trim();
    if (before.length > 0) {
      total += estimateWrappedLines(before, proseCharsPerLine) * proseLineHeight;
    }
    const codeBody = (match[1] ?? "").replace(/\n$/, "");
    const codeLines = codeBody.length > 0 ? estimateWrappedLines(codeBody, codeCharsPerLine) : 1;
    total += 32 + codeLines * codeLineHeight;
    lastIndex = codeBlockRe.lastIndex;
  }

  const remainder = trimmed.slice(lastIndex).trim();
  if (remainder.length > 0) {
    total += estimateWrappedLines(remainder, proseCharsPerLine) * proseLineHeight;
  }

  return Math.round(total);
}

function estimateMediaHeight(
  message: RewindMessage,
  columnWidthPx: number,
  isHero: boolean,
): number {
  const items = message.mediaItems;
  if (items.length === 0) return 0;

  const innerWidth = Math.max(180, columnWidthPx - 28);

  if (items.length >= 2) {
    const rows = Math.ceil(items.length / 2);
    const rowHeight = isHero ? 165 : 140;
    return rows * rowHeight + (rows - 1) * 9;
  }

  const item = items[0];
  if (!item) return 0;

  if (item.kind === "external-video") {
    const embed = resolveExternalVideoEmbed(item.externalUrl ?? item.url);
    if (embed?.aspect === "9:16" || embed?.aspect === "4:5") {
      return isHero ? 320 : 270;
    }
    if (embed?.aspect === "tweet") {
      return isHero ? 330 : 285;
    }
    return Math.max(isHero ? 185 : 165, Math.round(innerWidth * (9 / 16)));
  }

  const kind = classifyMediaItem(item);
  const isPicture = kind === "picture" || (kind === "other" && message.mediaType === "picture");
  const isVideo = kind === "video" || (kind === "other" && message.mediaType === "video");

  if (isPicture || item.kind === "gifv") {
    const maxCap = isHero ? 260 : 190;
    if (
      typeof item.width === "number" &&
      item.width > 0 &&
      typeof item.height === "number" &&
      item.height > 0
    ) {
      const scaled = innerWidth * (item.height / item.width);
      return Math.round(Math.min(maxCap, Math.max(96, scaled)));
    }
    return isHero ? 220 : 175;
  }

  if (isVideo) {
    return isHero ? 250 : 200;
  }

  return 0;
}

export function estimateHighlightCardHeight(
  message: RewindMessage,
  options: { isHero: boolean; columnWidthPx: number },
): number {
  const { isHero, columnWidthPx } = options;
  let height = isHero ? 116 : 104;

  if (message.replyTo) {
    height += 24;
  }

  const { before, after } = resolveVisibleMessageContext(message);
  if (before) height += 54;
  if (after) height += 54;

  height += estimateContentHeight(message.content, columnWidthPx, isHero);
  height += estimateMediaHeight(message, columnWidthPx, isHero);

  const reactionCount = message.reactions?.length ?? 0;
  if (reactionCount > 4) {
    height += Math.ceil((reactionCount - 4) / 4) * 28;
  }

  return Math.round(height);
}

function computeColumnHeight(
  itemIndices: readonly number[],
  heights: readonly number[],
  gapPx: number,
): number {
  if (itemIndices.length === 0) return 0;
  let sum = 0;
  for (const idx of itemIndices) {
    sum += heights[idx] ?? 0;
  }
  return sum + (itemIndices.length - 1) * gapPx;
}

function buildPlanFromColumns(
  assignments: readonly number[][],
  heights: readonly number[],
  columnCount: 1 | 2 | 3,
  gapPx: number,
  flushThresholdPx: number,
  flushMaxRatio: number,
): BentoLayoutPlan {
  const colHeights = assignments.map((indices) => computeColumnHeight(indices, heights, gapPx));
  const maxColumnHeight = colHeights.length > 0 ? Math.max(...colHeights) : 0;
  const minColumnHeight = colHeights.length > 0 ? Math.min(...colHeights) : 0;

  const columns: BentoColumnPlan[] = assignments.map((itemIndices, idx) => {
    const height = colHeights[idx] ?? 0;
    const shortfall = maxColumnHeight - height;
    const stretchToFlush =
      maxColumnHeight > 0 &&
      shortfall > 0 &&
      shortfall <= flushThresholdPx &&
      shortfall / maxColumnHeight <= flushMaxRatio;
    return {
      itemIndices: [...itemIndices],
      height,
      stretchToFlush,
    };
  });

  return {
    columnCount,
    templateColumns: getTemplateColumns(columnCount),
    columns,
    maxColumnHeight,
    imbalance: maxColumnHeight - minColumnHeight,
  };
}

function compareLexicographically(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

function scoreColumnHeights(colHeights: readonly number[]): number {
  if (colHeights.length === 0) return 0;
  const maxH = Math.max(...colHeights);
  const minH = Math.min(...colHeights);
  let totalShortfall = 0;
  for (const h of colHeights) {
    totalShortfall += maxH - h;
  }
  const avgShortfall = totalShortfall / colHeights.length;
  return (maxH - minH) * 0.65 + maxH * 0.35 + avgShortfall * 0.35;
}

export function solveFixedColumnBento(
  heights: readonly number[],
  columnCount: 1 | 2 | 3,
  options: Pick<BentoLayoutOptions, "gapPx" | "flushThresholdPx" | "flushMaxRatio">,
): BentoLayoutPlan {
  const gapPx = options.gapPx;
  const flushThresholdPx = options.flushThresholdPx ?? DEFAULT_FLUSH_THRESHOLD_PX;
  const flushMaxRatio = options.flushMaxRatio ?? DEFAULT_FLUSH_MAX_RATIO;
  const n = heights.length;

  if (n === 0) {
    return {
      columnCount,
      templateColumns: getTemplateColumns(columnCount),
      columns: [],
      maxColumnHeight: 0,
      imbalance: 0,
    };
  }

  if (columnCount === 1 || n === 1) {
    const allIndices = Array.from({ length: n }, (_, i) => i);
    const cols: number[][] = [allIndices];
    for (let c = 1; c < columnCount; c += 1) {
      cols.push([]);
    }
    return buildPlanFromColumns(cols, heights, columnCount, gapPx, flushThresholdPx, flushMaxRatio);
  }

  if (n > MAX_EXHAUSTIVE_ITEMS) {
    const cols: number[][] = Array.from({ length: columnCount }, () => []);
    const runningHeights = Array.from({ length: columnCount }, () => 0);

    cols[0]!.push(0);
    runningHeights[0] = heights[0] ?? 0;

    const rest = Array.from({ length: n - 1 }, (_, i) => i + 1).sort((a, b) => {
      const diff = (heights[b] ?? 0) - (heights[a] ?? 0);
      return diff !== 0 ? diff : a - b;
    });

    for (const idx of rest) {
      let bestCol = 0;
      let bestH = runningHeights[0] ?? 0;
      for (let c = 1; c < columnCount; c += 1) {
        const h = runningHeights[c] ?? 0;
        if (h < bestH) {
          bestH = h;
          bestCol = c;
        }
      }
      const target = cols[bestCol]!;
      runningHeights[bestCol] =
        target.length > 0 ? bestH + gapPx + (heights[idx] ?? 0) : (heights[idx] ?? 0);
      target.push(idx);
    }

    for (const col of cols) {
      col.sort((a, b) => a - b);
    }

    return buildPlanFromColumns(cols, heights, columnCount, gapPx, flushThresholdPx, flushMaxRatio);
  }

  const requireAllNonEmpty = n >= columnCount;
  const colHeights = Array.from({ length: columnCount }, () => 0);
  const colCounts = Array.from({ length: columnCount }, () => 0);
  const currentAssign = Array.from({ length: n }, () => 0);

  // Pin #1 hero at the top of column 0
  colHeights[0] = heights[0] ?? 0;
  colCounts[0] = 1;
  currentAssign[0] = 0;

  let minScore = Number.POSITIVE_INFINITY;
  const candidates: Array<{ score: number; heroSolo: boolean; assign: number[] }> = [];

  const search = (idx: number, emptyCols: number): void => {
    const remaining = n - idx;
    if (requireAllNonEmpty && emptyCols > remaining) {
      return;
    }

    if (idx === n) {
      const score = scoreColumnHeights(colHeights);
      if (score <= minScore + TIE_BREAK_TOLERANCE_PX) {
        if (score < minScore) {
          minScore = score;
        }
        candidates.push({
          score,
          heroSolo: colCounts[0] === 1,
          assign: [...currentAssign],
        });
      }
      return;
    }

    const itemH = heights[idx] ?? 0;
    for (let c = 0; c < columnCount; c += 1) {
      const prevCount = colCounts[c] ?? 0;
      const prevHeight = colHeights[c] ?? 0;
      const nextEmpty = prevCount === 0 ? emptyCols - 1 : emptyCols;

      colCounts[c] = prevCount + 1;
      colHeights[c] = prevCount > 0 ? prevHeight + gapPx + itemH : itemH;
      currentAssign[idx] = c;

      search(idx + 1, nextEmpty);

      colCounts[c] = prevCount;
      colHeights[c] = prevHeight;
    }
  };

  search(1, columnCount - 1);

  let best: { score: number; heroSolo: boolean; assign: number[] } | undefined;
  for (const cand of candidates) {
    if (cand.score > minScore + TIE_BREAK_TOLERANCE_PX) {
      continue;
    }
    if (!best) {
      best = cand;
      continue;
    }
    if (cand.heroSolo !== best.heroSolo) {
      if (cand.heroSolo) {
        best = cand;
      }
      continue;
    }
    if (compareLexicographically(cand.assign, best.assign) < 0) {
      best = cand;
    }
  }

  const finalCols: number[][] = Array.from({ length: columnCount }, () => []);
  const winningAssign = best?.assign ?? currentAssign;
  for (let i = 0; i < n; i += 1) {
    finalCols[winningAssign[i] ?? 0]!.push(i);
  }

  return buildPlanFromColumns(
    finalCols,
    heights,
    columnCount,
    gapPx,
    flushThresholdPx,
    flushMaxRatio,
  );
}

function evaluateAdaptivePlanCost(
  plan: BentoLayoutPlan,
  itemCount: number,
  targetViewportHeightPx: number,
): number {
  const k = plan.columnCount;
  const maxH = plan.maxColumnHeight;
  let totalShortfall = 0;
  for (const col of plan.columns) {
    totalShortfall += maxH - col.height;
  }

  const wastedAreaPct = maxH > 0 ? (totalShortfall / (k * maxH)) * 100 : 0;
  const safeTargetH = Math.max(1, targetViewportHeightPx);
  const overflowPenalty = (Math.max(0, maxH - safeTargetH) / safeTargetH) * 45;
  const wideGridBonus = k === 3 && itemCount >= 5 && wastedAreaPct <= 18 ? -6 : 0;

  return wastedAreaPct + overflowPenalty + wideGridBonus;
}

export function computeBentoLayout(
  heights: readonly number[],
  options: BentoLayoutOptions,
): BentoLayoutPlan {
  if (heights.length === 0) {
    return {
      columnCount: 1,
      templateColumns: getTemplateColumns(1),
      columns: [],
      maxColumnHeight: 0,
      imbalance: 0,
    };
  }

  const capped = Math.min(options.maxColumns, heights.length) as 1 | 2 | 3;

  if (options.maxColumns === 3 && heights.length >= 3) {
    const plan2 = solveFixedColumnBento(heights, 2, options);
    const plan3 = solveFixedColumnBento(heights, 3, options);
    const cost2 = evaluateAdaptivePlanCost(plan2, heights.length, options.targetViewportHeightPx);
    const cost3 = evaluateAdaptivePlanCost(plan3, heights.length, options.targetViewportHeightPx);
    return cost3 <= cost2 ? plan3 : plan2;
  }

  return solveFixedColumnBento(heights, capped, options);
}

export function evaluatePlanWithHeights(
  plan: BentoLayoutPlan,
  heights: readonly number[],
  gapPx: number,
  flushThresholdPx = DEFAULT_FLUSH_THRESHOLD_PX,
  flushMaxRatio = DEFAULT_FLUSH_MAX_RATIO,
): BentoLayoutPlan {
  return buildPlanFromColumns(
    plan.columns.map((col) => col.itemIndices),
    heights,
    plan.columnCount,
    gapPx,
    flushThresholdPx,
    flushMaxRatio,
  );
}

function plansHaveSameStructure(a: BentoLayoutPlan, b: BentoLayoutPlan): boolean {
  if (a.columnCount !== b.columnCount || a.columns.length !== b.columns.length) {
    return false;
  }
  for (let c = 0; c < a.columns.length; c += 1) {
    const colA = a.columns[c]?.itemIndices ?? [];
    const colB = b.columns[c]?.itemIndices ?? [];
    if (colA.length !== colB.length) return false;
    for (let i = 0; i < colA.length; i += 1) {
      if (colA[i] !== colB[i]) return false;
    }
  }
  return true;
}

export function shouldAdoptRefinedLayout(
  current: BentoLayoutPlan,
  candidate: BentoLayoutPlan,
  minImprovementPx = 24,
): boolean {
  if (plansHaveSameStructure(current, candidate)) {
    return false;
  }
  const imbalanceImprovement = current.imbalance - candidate.imbalance;
  const maxHeightImprovement = current.maxColumnHeight - candidate.maxColumnHeight;
  return imbalanceImprovement >= minImprovementPx || maxHeightImprovement >= minImprovementPx;
}
