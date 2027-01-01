import { classifyMediaItem, isTextOnlyMessage, type RewindMessage } from "@rewind/core";
import { getPlayableVideoSrc, type StorySlide } from "./storyEngine";

export interface SlideAssetUrls {
  images: string[];
  videos: string[];
}

export interface PreloadSlideAssetsOptions {
  timeoutMs?: number;
}

export interface PreloadHandle {
  isInitiallyReady: boolean;
  promise: Promise<void>;
  cancel: () => void;
}

const DEFAULT_PRELOAD_TIMEOUT_MS = 12000;

const loadedAssetUrls = new Set<string>();

function addMessageAssets(message: RewindMessage, images: Set<string>, videos: Set<string>): void {
  const avatar = message.authorAvatarUrl?.trim();
  if (avatar) {
    images.add(avatar);
  }

  if (message.replyTo?.status === "ok") {
    const replyAvatar = message.replyTo.authorAvatarUrl?.trim();
    if (replyAvatar) {
      images.add(replyAvatar);
    }
    const replyThumb =
      message.replyTo.thumbnailLocalPath?.trim() || message.replyTo.thumbnailUrl?.trim();
    if (replyThumb) {
      images.add(replyThumb);
    }
  }

  if (isTextOnlyMessage(message) && message.context) {
    if (!message.replyTo) {
      const beforeAvatar = message.context.before?.authorAvatarUrl?.trim();
      if (beforeAvatar) {
        images.add(beforeAvatar);
      }
    }
    const afterAvatar = message.context.after?.authorAvatarUrl?.trim();
    if (afterAvatar) {
      images.add(afterAvatar);
    }
  }

  for (const reaction of message.reactions ?? []) {
    const icon = reaction.localIconPath?.trim();
    if (icon) {
      images.add(icon);
    }
  }

  for (const item of message.mediaItems) {
    if (item.kind === "external-video") {
      const thumb = item.thumbnailLocalPath?.trim() || item.thumbnailUrl?.trim();
      if (thumb) {
        images.add(thumb);
      }
      continue;
    }

    if (item.kind === "gifv") {
      const src = item.localPath?.trim() || item.url.trim();
      if (src && (item.contentType?.startsWith("video/") || /\.(mp4|webm)(?:$|\?)/i.test(src))) {
        videos.add(src);
      } else if (src) {
        images.add(src);
      }
      const thumb = item.thumbnailLocalPath?.trim() || item.thumbnailUrl?.trim();
      if (thumb) {
        images.add(thumb);
      }
      continue;
    }

    const kind = classifyMediaItem(item);
    if (kind === "picture" || (kind === "other" && message.mediaType === "picture")) {
      const src = item.localPath?.trim() || item.url.trim();
      if (src) {
        images.add(src);
      }
    } else if (kind === "video" || (kind === "other" && message.mediaType === "video")) {
      const videoSrc = getPlayableVideoSrc(item);
      if (videoSrc) {
        videos.add(videoSrc);
      }
    }
  }
}

export function collectSlideAssetUrls(slide: StorySlide): SlideAssetUrls {
  if (slide.kind === "category-intro" || slide.kind === "empty-category") {
    return { images: [], videos: [] };
  }

  const images = new Set<string>();
  const videos = new Set<string>();

  if (slide.kind === "ranked-message") {
    addMessageAssets(slide.item.message, images, videos);
  } else if (slide.kind === "sender-spotlight") {
    const authorAvatar = slide.item.authorAvatarUrl?.trim();
    if (authorAvatar) {
      images.add(authorAvatar);
    }
    for (const highlight of slide.item.highlights) {
      addMessageAssets(highlight, images, videos);
    }
  } else if (slide.kind === "emote-spotlight") {
    const emoteIcon = slide.item.localIconPath?.trim();
    if (emoteIcon) {
      images.add(emoteIcon);
    }
    for (const highlight of slide.item.highlights) {
      addMessageAssets(highlight, images, videos);
    }
  }

  return {
    images: Array.from(images),
    videos: Array.from(videos),
  };
}

export function computeAdaptiveDeltaMs(
  dtMs: number,
  currentRatio: number,
  nextSlideReady: boolean,
): number {
  if (nextSlideReady) {
    return dtMs;
  }
  if (currentRatio >= 0.95) {
    return 0;
  }
  if (currentRatio < 0.5) {
    return dtMs * 0.6;
  }
  const t = (currentRatio - 0.5) / 0.45;
  return dtMs * (0.6 - t * 0.52);
}

export function clearPreloadCache(): void {
  loadedAssetUrls.clear();
}

export function preloadSlideAssets(
  slides: readonly StorySlide[],
  options?: PreloadSlideAssetsOptions,
): PreloadHandle {
  const imageSet = new Set<string>();
  const videoSet = new Set<string>();

  for (const slide of slides) {
    const assets = collectSlideAssetUrls(slide);
    for (const url of assets.images) {
      if (!loadedAssetUrls.has(url)) {
        imageSet.add(url);
      }
    }
    for (const url of assets.videos) {
      if (!loadedAssetUrls.has(url)) {
        videoSet.add(url);
      }
    }
  }

  const images = Array.from(imageSet);
  const videos = Array.from(videoSet);

  if ((images.length === 0 && videos.length === 0) || typeof window === "undefined") {
    return {
      isInitiallyReady: true,
      promise: Promise.resolve(),
      cancel: () => {},
    };
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_PRELOAD_TIMEOUT_MS;
  const cleanups: Array<() => void> = [];
  let timeoutId: number | null = null;
  let cancelled = false;

  const cleanupAll = () => {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
      timeoutId = null;
    }
    for (const cleanup of cleanups) {
      cleanup();
    }
    cleanups.length = 0;
  };

  const assetPromises: Array<Promise<void>> = [];

  for (const url of images) {
    assetPromises.push(
      new Promise<void>((resolve) => {
        const img = new Image();
        let settled = false;

        const detach = () => {
          img.onload = null;
          img.onerror = null;
        };

        const finish = () => {
          if (settled) return;
          settled = true;
          detach();
          resolve();
        };

        cleanups.push(detach);

        img.onload = () => {
          if (cancelled) {
            detach();
            return;
          }
          loadedAssetUrls.add(url);
          if (typeof img.decode === "function") {
            void img
              .decode()
              .catch(() => {})
              .finally(finish);
          } else {
            finish();
          }
        };

        img.onerror = () => {
          finish();
        };

        img.src = url;
      }),
    );
  }

  for (const url of videos) {
    assetPromises.push(
      new Promise<void>((resolve) => {
        const video = document.createElement("video");
        video.preload = "metadata";
        video.muted = true;
        let settled = false;

        const onReady = () => {
          if (!cancelled) {
            loadedAssetUrls.add(url);
          }
          finish();
        };

        const onError = () => {
          finish();
        };

        const detach = () => {
          video.removeEventListener("loadeddata", onReady);
          video.removeEventListener("loadedmetadata", onReady);
          video.removeEventListener("error", onError);
        };

        const finish = () => {
          if (settled) return;
          settled = true;
          detach();
          resolve();
        };

        cleanups.push(detach);

        video.addEventListener("loadeddata", onReady, { once: true });
        video.addEventListener("loadedmetadata", onReady, { once: true });
        video.addEventListener("error", onError, { once: true });
        video.src = url;
        video.load();
      }),
    );
  }

  const promise = new Promise<void>((resolve) => {
    let resolved = false;
    const settle = () => {
      if (resolved || cancelled) return;
      resolved = true;
      cleanupAll();
      resolve();
    };

    timeoutId = window.setTimeout(settle, timeoutMs);
    void Promise.all(assetPromises).then(settle);
  });

  return {
    isInitiallyReady: false,
    promise,
    cancel: () => {
      cancelled = true;
      cleanupAll();
    },
  };
}
