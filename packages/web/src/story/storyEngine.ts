import type {
  CategoryResult,
  RankedMessageItem,
  RewindMessage,
  SenderSpotlightItem,
} from "@rewind/core";

export type StorySlide =
  | {
      kind: "category-intro";
      id: string;
      category: CategoryResult;
      durationMs: number;
      itemCount: number;
    }
  | {
      kind: "ranked-message";
      id: string;
      category: CategoryResult;
      item: RankedMessageItem;
      totalItems: number;
      durationMs: number;
      hasPlayableVideo: boolean;
    }
  | {
      kind: "sender-spotlight";
      id: string;
      category: CategoryResult;
      item: SenderSpotlightItem;
      totalItems: number;
      durationMs: number;
    }
  | {
      kind: "empty-category";
      id: string;
      category: CategoryResult;
      durationMs: number;
    };

export type StoryRoute =
  | { view: "picker" }
  | { view: "story"; mode: "single"; categoryId: string }
  | { view: "story"; mode: "play-all" };

export interface CategoryDisplayMeta {
  shortTitle: string;
  icon: string;
  themeClass: string;
  previewImageUrl?: string;
}

export const INTRO_SLIDE_DURATION_MS = 2500;
export const EMPTY_SLIDE_DURATION_MS = 4000;
export const VIDEO_FALLBACK_DURATION_MS = 7000;

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function computeTextReadingDurationMs(text: string, minMs = 5000, maxMs = 10000): number {
  const words = countWords(text);
  const raw = 5000 + words * 140;
  return Math.max(minMs, Math.min(maxMs, raw));
}

export function computePictureDurationMs(caption: string): number {
  const words = countWords(caption);
  if (words <= 25) {
    return 6000;
  }
  return Math.min(8000, 6000 + (words - 25) * 60);
}

export function hasPlayableLocalVideo(message: RewindMessage): boolean {
  if (message.mediaType !== "video") {
    return false;
  }
  return message.mediaItems.some((item) => Boolean(item.localPath));
}

export function buildCategorySlides(category: CategoryResult): StorySlide[] {
  const introSlide: StorySlide = {
    kind: "category-intro",
    id: `${category.id}:intro`,
    category,
    durationMs: INTRO_SLIDE_DURATION_MS,
    itemCount: category.items.length,
  };

  if (category.items.length === 0) {
    return [
      introSlide,
      {
        kind: "empty-category",
        id: `${category.id}:empty`,
        category,
        durationMs: EMPTY_SLIDE_DURATION_MS,
      },
    ];
  }

  if (category.kind === "ranked-messages") {
    const totalItems = category.items.length;
    const reversed = [...category.items].reverse();
    const itemSlides: StorySlide[] = reversed.map((item) => {
      const { message } = item;
      const isVideo = message.mediaType === "video";
      const hasPlayableVideo = isVideo && hasPlayableLocalVideo(message);
      let durationMs: number;
      if (isVideo) {
        durationMs = VIDEO_FALLBACK_DURATION_MS;
      } else if (message.mediaType === "picture") {
        durationMs = computePictureDurationMs(message.content);
      } else {
        durationMs = computeTextReadingDurationMs(message.content, 5000, 10000);
      }

      return {
        kind: "ranked-message",
        id: `${category.id}:msg:${message.id}`,
        category,
        item,
        totalItems,
        durationMs,
        hasPlayableVideo,
      };
    });

    return [introSlide, ...itemSlides];
  }

  const totalItems = category.items.length;
  const reversed = [...category.items].reverse();
  const senderSlides: StorySlide[] = reversed.map((item) => {
    const combinedText = item.highlights.map((h) => h.content).join(" ");
    return {
      kind: "sender-spotlight",
      id: `${category.id}:sender:${item.authorId}`,
      category,
      item,
      totalItems,
      durationMs: computeTextReadingDurationMs(combinedText, 6000, 10000),
    };
  });

  return [introSlide, ...senderSlides];
}

export function getFirstPlayableCategoryIndex(categories: readonly CategoryResult[]): number {
  if (categories.length === 0) {
    return -1;
  }
  const idx = categories.findIndex((cat) => cat.items.length > 0);
  return idx >= 0 ? idx : 0;
}

export function getNextPlayableCategoryIndex(
  categories: readonly CategoryResult[],
  currentIndex: number,
): number {
  for (let i = currentIndex + 1; i < categories.length; i += 1) {
    const cat = categories[i];
    if (cat && cat.items.length > 0) {
      return i;
    }
  }
  return -1;
}

export function getPrevPlayableCategoryIndex(
  categories: readonly CategoryResult[],
  currentIndex: number,
): number {
  for (let i = currentIndex - 1; i >= 0; i -= 1) {
    const cat = categories[i];
    if (cat && cat.items.length > 0) {
      return i;
    }
  }
  return -1;
}

export function parseStoryHash(hash: string, categories: readonly CategoryResult[]): StoryRoute {
  const cleaned = hash.replace(/^#\/?/, "").trim();
  if (!cleaned) {
    return { view: "picker" };
  }
  if (cleaned === "play-all") {
    return { view: "story", mode: "play-all" };
  }
  const match = categories.find((cat) => cat.id === cleaned);
  if (match) {
    return { view: "story", mode: "single", categoryId: match.id };
  }
  return { view: "picker" };
}

export function formatStoryHash(route: StoryRoute): string {
  if (route.view === "picker") {
    return "";
  }
  if (route.mode === "play-all") {
    return "#play-all";
  }
  return `#${route.categoryId}`;
}

function findPreviewImageUrl(category: CategoryResult): string | undefined {
  if (category.kind !== "ranked-messages") {
    return undefined;
  }
  for (const entry of category.items) {
    if (entry.message.mediaType !== "picture") {
      continue;
    }
    const firstMedia = entry.message.mediaItems[0];
    if (firstMedia) {
      return firstMedia.localPath ?? firstMedia.url;
    }
  }
  return undefined;
}

export function getCategoryDisplayMeta(category: CategoryResult): CategoryDisplayMeta {
  const previewImageUrl = findPreviewImageUrl(category);
  switch (category.id) {
    case "top-messages":
      return {
        shortTitle: "Top Messages",
        icon: "💬",
        themeClass: "story-theme-messages",
        previewImageUrl,
      };
    case "top-pictures":
      return {
        shortTitle: "Top Pictures",
        icon: "📸",
        themeClass: "story-theme-pictures",
        previewImageUrl,
      };
    case "top-videos":
      return {
        shortTitle: "Top Videos",
        icon: "🎬",
        themeClass: "story-theme-videos",
        previewImageUrl,
      };
    case "top-prolific-senders":
      return {
        shortTitle: "Top Senders",
        icon: "🏆",
        themeClass: "story-theme-top-senders",
        previewImageUrl,
      };
    case "bottom-senders":
      return {
        shortTitle: "Bottom Senders",
        icon: "🌱",
        themeClass: "story-theme-bottom-senders",
        previewImageUrl,
      };
    default:
      return {
        shortTitle: category.title,
        icon: "✨",
        themeClass: "story-theme-default",
        previewImageUrl,
      };
  }
}
