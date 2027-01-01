import {
  classifyMediaItem,
  type CategoryResult,
  type EmoteSpotlightItem,
  type MediaItem,
  type RankedMessageItem,
  type RewindMessage,
  type SenderSpotlightItem,
} from "@rewind/core";
import { resolveExternalVideoEmbed } from "./externalVideoEmbed";

export type StorySlide =
  | {
      kind: "category-intro";
      id: string;
      category: CategoryResult;
      durationMs: number;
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
      kind: "emote-spotlight";
      id: string;
      category: CategoryResult;
      item: EmoteSpotlightItem;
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
export const MISSING_MEDIA_DURATION_MS = 3000;

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function getMessageReadingText(message: RewindMessage): string {
  const parts: string[] = [];
  if (message.replyTo?.status === "ok" && message.replyTo.content?.trim()) {
    const replyWords = message.replyTo.content.trim().split(/\s+/).slice(0, 25);
    if (replyWords.length > 0) {
      parts.push(replyWords.join(" "));
    }
  }
  if (message.content.trim()) {
    parts.push(message.content.trim());
  }
  return parts.join(" ");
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

export function getUsableMediaUrl(rawUrl: string | undefined): string | undefined {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return undefined;
  }

  if (trimmed.startsWith("/") || trimmed.startsWith("./") || trimmed.startsWith("../")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === "example.invalid" || host.endsWith(".invalid")) {
      return undefined;
    }
    return trimmed;
  } catch {
    return undefined;
  }
}

export function getPlayableVideoSrc(item: MediaItem): string | undefined {
  if (item.kind === "external-video" || item.kind === "gifv") {
    return undefined;
  }

  const localPath = item.localPath?.trim();
  if (localPath) {
    return localPath;
  }

  return getUsableMediaUrl(item.url);
}

export function isMediaItemStaticallyUnavailable(
  item: MediaItem,
  mediaType: RewindMessage["mediaType"],
): boolean {
  if (item.kind === "external-video") {
    const href = item.externalUrl ?? item.url;
    if (!getUsableMediaUrl(href)) {
      return true;
    }
    if (resolveExternalVideoEmbed(href)) {
      return false;
    }
    return !getUsableMediaUrl(item.thumbnailLocalPath ?? item.thumbnailUrl);
  }

  if (item.kind === "gifv") {
    return !getUsableMediaUrl(item.localPath ?? item.url);
  }

  const kind = classifyMediaItem(item);
  if (kind === "picture" || (kind === "other" && mediaType === "picture")) {
    return !getUsableMediaUrl(item.localPath ?? item.url);
  }

  if (kind === "video" || (kind === "other" && mediaType === "video")) {
    return !getPlayableVideoSrc(item);
  }

  return true;
}

export function getInitialBrokenMediaIndices(message: RewindMessage): Set<number> {
  const broken = new Set<number>();
  if (
    (message.mediaType !== "picture" && message.mediaType !== "video") ||
    message.mediaItems.length === 0
  ) {
    return broken;
  }

  message.mediaItems.forEach((item, idx) => {
    if (isMediaItemStaticallyUnavailable(item, message.mediaType)) {
      broken.add(idx);
    }
  });

  return broken;
}

export interface MediaAvailabilityState {
  allMissing: boolean;
  someMissing: boolean;
  autoAdvanceDurationMs: number | undefined;
}

export function resolveMediaAvailabilityState(
  totalItems: number,
  brokenCount: number,
): MediaAvailabilityState {
  const allMissing = totalItems > 0 && brokenCount >= totalItems;
  const someMissing = brokenCount > 0 && brokenCount < totalItems;
  return {
    allMissing,
    someMissing,
    autoAdvanceDurationMs: allMissing ? MISSING_MEDIA_DURATION_MS : undefined,
  };
}

export function hasPlayableVideo(message: RewindMessage): boolean {
  if (message.mediaType !== "video") {
    return false;
  }
  return message.mediaItems.some((item) => {
    const kind = classifyMediaItem(item);
    return (kind === "video" || kind === "other") && Boolean(getPlayableVideoSrc(item));
  });
}

export function hasSyncableExternalVideo(message: RewindMessage): boolean {
  if (message.mediaType !== "video") {
    return false;
  }
  return message.mediaItems.some(
    (item) =>
      item.kind === "external-video" &&
      Boolean(resolveExternalVideoEmbed(item.externalUrl ?? item.url)?.supportsPlaybackSync),
  );
}

export function isVideoCategory(category: CategoryResult | undefined): boolean {
  if (!category || category.kind !== "ranked-messages") {
    return false;
  }
  return (
    category.id === "top-videos" ||
    category.items.some(
      (entry) => hasPlayableVideo(entry.message) || hasSyncableExternalVideo(entry.message),
    )
  );
}

export function computeVideoSequenceProgress(
  activeIndex: number,
  clipRatio: number,
  totalClips: number,
): number {
  if (totalClips <= 0) {
    return 0;
  }
  const clampedIndex = Math.max(0, Math.min(totalClips - 1, Math.trunc(activeIndex)));
  const clampedRatio = Math.max(0, Math.min(1, clipRatio));
  return (clampedIndex + clampedRatio) / totalClips;
}

export function buildCategorySlides(category: CategoryResult): StorySlide[] {
  const introSlide: StorySlide = {
    kind: "category-intro",
    id: `${category.id}:intro`,
    category,
    durationMs: INTRO_SLIDE_DURATION_MS,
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
      const isMediaMessage =
        (message.mediaType === "picture" || message.mediaType === "video") &&
        message.mediaItems.length > 0;
      const allStaticallyUnavailable =
        isMediaMessage && getInitialBrokenMediaIndices(message).size >= message.mediaItems.length;
      const hasPlayable =
        !allStaticallyUnavailable &&
        isVideo &&
        (hasPlayableVideo(message) || hasSyncableExternalVideo(message));
      const readingText = getMessageReadingText(message);
      let durationMs: number;
      if (allStaticallyUnavailable) {
        durationMs = MISSING_MEDIA_DURATION_MS;
      } else if (isVideo) {
        durationMs = VIDEO_FALLBACK_DURATION_MS;
      } else if (message.mediaType === "picture") {
        durationMs = computePictureDurationMs(readingText);
      } else {
        durationMs = computeTextReadingDurationMs(readingText, 5000, 10000);
      }

      return {
        kind: "ranked-message",
        id: `${category.id}:msg:${message.id}`,
        category,
        item,
        totalItems,
        durationMs,
        hasPlayableVideo: hasPlayable,
      };
    });

    return [introSlide, ...itemSlides];
  }

  if (category.kind === "sender-spotlight") {
    const totalItems = category.items.length;
    const reversed = [...category.items].reverse();
    const senderSlides: StorySlide[] = reversed.map((item) => {
      const combinedText = item.highlights.map(getMessageReadingText).join(" ");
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

  const totalItems = category.items.length;
  const reversed = [...category.items].reverse();
  const emoteSlides: StorySlide[] = reversed.map((item) => {
    const combinedText = item.highlights.map(getMessageReadingText).join(" ");
    return {
      kind: "emote-spotlight",
      id: `${category.id}:emote:${item.emoteKey}`,
      category,
      item,
      totalItems,
      durationMs: computeTextReadingDurationMs(combinedText, 6000, 10000),
    };
  });

  return [introSlide, ...emoteSlides];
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
    const firstImage = entry.message.mediaItems.find((item) => {
      if (item.kind === "gifv") {
        return Boolean(item.thumbnailLocalPath || item.thumbnailUrl);
      }
      if (item.kind === "external-video") {
        return Boolean(item.thumbnailLocalPath || item.thumbnailUrl);
      }
      const kind = classifyMediaItem(item);
      return kind === "picture" || (kind === "other" && entry.message.mediaType === "picture");
    });
    if (firstImage) {
      if (firstImage.kind === "gifv" || firstImage.kind === "external-video") {
        return firstImage.thumbnailLocalPath ?? firstImage.thumbnailUrl;
      }
      return firstImage.localPath ?? firstImage.url;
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
    case "top-emotes":
      return {
        shortTitle: "Top Emotes",
        icon: "😄",
        themeClass: "story-theme-emotes",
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
