import { beforeEach, describe, expect, it } from "vitest";
import type { CategoryResult, RewindMessage } from "@rewind/core";
import { buildCategorySlides, type StorySlide } from "./storyEngine.js";
import {
  clearPreloadCache,
  collectSlideAssetUrls,
  computeAdaptiveDeltaMs,
  preloadSlideAssets,
} from "./slidePreloader.js";

function makeMessage(overrides: Partial<RewindMessage> = {}): RewindMessage {
  return {
    id: "m1",
    authorId: "u1",
    authorName: "Alice",
    authorIsBot: false,
    content: "Hello world",
    timestamp: "2026-06-01T12:00:00.000Z",
    reactionCount: 10,
    mediaType: "text",
    mediaItems: [],
    jumpUrl: "https://discord.com/channels/1/2/m1",
    ...overrides,
  };
}

describe("slidePreloader", () => {
  beforeEach(() => {
    clearPreloadCache();
  });

  describe("collectSlideAssetUrls", () => {
    it("returns empty arrays for category-intro and empty-category slides", () => {
      const emptyCategory: CategoryResult = {
        id: "top-videos",
        title: "Top Videos",
        description: "No videos",
        kind: "ranked-messages",
        items: [],
      };
      const slides = buildCategorySlides(emptyCategory);
      expect(slides[0]?.kind).toBe("category-intro");
      expect(slides[1]?.kind).toBe("empty-category");

      expect(collectSlideAssetUrls(slides[0]!)).toEqual({ images: [], videos: [] });
      expect(collectSlideAssetUrls(slides[1]!)).toEqual({ images: [], videos: [] });
    });

    it("collects avatar and picture URLs for ranked-message picture slides", () => {
      const category: CategoryResult = {
        id: "top-pictures",
        title: "Top Pictures",
        description: "Best pictures",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: makeMessage({
              id: "m-pic",
              authorAvatarUrl: "./media/avatar-alice.png",
              mediaType: "picture",
              mediaItems: [
                {
                  url: "https://cdn.example/pic1.png",
                  localPath: "./media/pic1.png",
                  contentType: "image/png",
                },
                {
                  url: "https://cdn.example/raw-image-no-ext",
                },
              ],
            }),
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const slide = slides[1] as StorySlide;
      expect(collectSlideAssetUrls(slide)).toEqual({
        images: [
          "./media/avatar-alice.png",
          "./media/pic1.png",
          "https://cdn.example/raw-image-no-ext",
        ],
        videos: [],
      });
    });

    it("collects avatar and playable video URLs for ranked-message video slides while skipping invalid placeholders", () => {
      const category: CategoryResult = {
        id: "top-videos",
        title: "Top Videos",
        description: "Best videos",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: makeMessage({
              id: "m-vid",
              authorAvatarUrl: "./media/avatar-bob.png",
              mediaType: "video",
              mediaItems: [
                {
                  url: "https://example.invalid/v1.mp4",
                  localPath: "./media/v1.mp4",
                  contentType: "video/mp4",
                },
                {
                  url: "https://cdn.example/clip.mp4",
                  contentType: "video/mp4",
                },
                {
                  url: "https://example.invalid/placeholder.mp4",
                  contentType: "video/mp4",
                },
                {
                  url: "https://cdn.example/stream-other",
                },
              ],
            }),
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const slide = slides[1] as StorySlide;
      expect(collectSlideAssetUrls(slide)).toEqual({
        images: ["./media/avatar-bob.png"],
        videos: [
          "./media/v1.mp4",
          "https://cdn.example/clip.mp4",
          "https://cdn.example/stream-other",
        ],
      });
    });

    it("collects and deduplicates assets across sender-spotlight author and mixed highlights", () => {
      const category: CategoryResult = {
        id: "top-prolific-senders",
        title: "Top Senders",
        description: "Most prolific",
        kind: "sender-spotlight",
        items: [
          {
            rank: 1,
            authorId: "u1",
            authorName: "Alice",
            authorAvatarUrl: "./media/avatar-alice.png",
            messageCount: 42,
            highlights: [
              makeMessage({
                id: "h1",
                authorAvatarUrl: "./media/avatar-alice.png",
                mediaType: "picture",
                mediaItems: [
                  {
                    url: "https://cdn.example/shared.png",
                    localPath: "./media/shared.png",
                    contentType: "image/png",
                  },
                ],
              }),
              makeMessage({
                id: "h2",
                authorAvatarUrl: "./media/avatar-alice.png",
                mediaType: "video",
                mediaItems: [
                  {
                    url: "https://cdn.example/shared.png",
                    localPath: "./media/shared.png",
                    contentType: "image/png",
                  },
                  {
                    url: "https://cdn.example/clip.mp4",
                    localPath: "./media/clip.mp4",
                    contentType: "video/mp4",
                  },
                  {
                    url: "https://cdn.example/clip.mp4",
                    localPath: "./media/clip.mp4",
                    contentType: "video/mp4",
                  },
                ],
              }),
            ],
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const slide = slides[1] as StorySlide;
      expect(collectSlideAssetUrls(slide)).toEqual({
        images: ["./media/avatar-alice.png", "./media/shared.png"],
        videos: ["./media/clip.mp4"],
      });
    });

    it("collects and deduplicates emote icon and highlight assets for emote-spotlight slides", () => {
      const category: CategoryResult = {
        id: "top-emotes",
        title: "Top 5 Emotes",
        description: "Top emotes",
        kind: "emote-spotlight",
        items: [
          {
            rank: 1,
            emoteKey: "custom:9001",
            emoji: ":shipit:",
            emojiId: "9001",
            localIconPath: "./media/emoji-shipit.png",
            totalCount: 25,
            messageCount: 2,
            highlights: [
              makeMessage({
                id: "h1",
                authorAvatarUrl: "./media/avatar-alice.png",
                reactions: [
                  {
                    emoji: ":shipit:",
                    emojiId: "9001",
                    count: 15,
                    localIconPath: "./media/emoji-shipit.png",
                  },
                ],
                mediaType: "picture",
                mediaItems: [
                  {
                    url: "https://cdn.example/pic.png",
                    localPath: "./media/pic.png",
                    contentType: "image/png",
                  },
                ],
              }),
              makeMessage({
                id: "h2",
                authorAvatarUrl: "./media/avatar-alice.png",
                mediaType: "video",
                mediaItems: [
                  {
                    url: "https://cdn.example/clip.mp4",
                    localPath: "./media/clip.mp4",
                    contentType: "video/mp4",
                  },
                ],
              }),
            ],
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const slide = slides[1] as StorySlide;
      expect(collectSlideAssetUrls(slide)).toEqual({
        images: ["./media/emoji-shipit.png", "./media/avatar-alice.png", "./media/pic.png"],
        videos: ["./media/clip.mp4"],
      });
    });

    it("preloads external-video thumbnails as images and not as video streams", () => {
      const category: CategoryResult = {
        id: "top-videos",
        title: "Top Videos",
        description: "Videos",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: makeMessage({
              id: "ext-1",
              mediaType: "video",
              mediaItems: [
                {
                  url: "https://www.youtube.com/watch?v=abc",
                  kind: "external-video",
                  thumbnailLocalPath: "./data/rewinds/tok/assets/thumbs/yt.jpg",
                },
              ],
            }),
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const slide = slides[1] as StorySlide;
      expect(collectSlideAssetUrls(slide)).toEqual({
        images: ["./data/rewinds/tok/assets/thumbs/yt.jpg"],
        videos: [],
      });
    });

    it("collects replyTo avatar and thumbnail URLs as preloaded images", () => {
      const category: CategoryResult = {
        id: "top-messages",
        title: "Top Messages",
        description: "Top messages",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: makeMessage({
              id: "m-reply",
              authorAvatarUrl: "./media/avatar-alice.png",
              replyTo: {
                status: "ok",
                authorName: "Bob",
                authorAvatarUrl: "./media/avatar-bob.png",
                thumbnailLocalPath: "./media/reply-thumb.jpg",
                content: "Original post",
              },
            }),
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const slide = slides[1] as StorySlide;
      expect(collectSlideAssetUrls(slide)).toEqual({
        images: ["./media/avatar-alice.png", "./media/avatar-bob.png", "./media/reply-thumb.jpg"],
        videos: [],
      });
    });

    it("collects context avatars for text-only messages", () => {
      const category: CategoryResult = {
        id: "top-messages",
        title: "Top Messages",
        description: "Top messages",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: makeMessage({
              id: "m-ctx",
              authorAvatarUrl: "./media/avatar-alice.png",
              context: {
                before: {
                  id: "b1",
                  authorId: "u2",
                  authorName: "Bob",
                  authorAvatarUrl: "./media/avatar-bob.png",
                  content: "Before",
                  timestamp: "2026-06-01T11:59:00.000Z",
                },
                after: {
                  id: "a1",
                  authorId: "u3",
                  authorName: "Carol",
                  authorAvatarUrl: "./media/avatar-carol.png",
                  content: "After",
                  timestamp: "2026-06-01T12:01:00.000Z",
                },
              },
            }),
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const slide = slides[1] as StorySlide;
      expect(collectSlideAssetUrls(slide)).toEqual({
        images: ["./media/avatar-alice.png", "./media/avatar-bob.png", "./media/avatar-carol.png"],
        videos: [],
      });
    });

    it("skips context before avatar when replyTo is set while still preloading after avatar", () => {
      const category: CategoryResult = {
        id: "top-messages",
        title: "Top Messages",
        description: "Top messages",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: makeMessage({
              id: "m-ctx-reply",
              authorAvatarUrl: "./media/avatar-alice.png",
              replyTo: {
                status: "ok",
                authorName: "Dave",
                authorAvatarUrl: "./media/avatar-dave.png",
                content: "Replied message",
              },
              context: {
                before: {
                  id: "b1",
                  authorId: "u2",
                  authorName: "Bob",
                  authorAvatarUrl: "./media/avatar-bob.png",
                  content: "Before",
                  timestamp: "2026-06-01T11:59:00.000Z",
                },
                after: {
                  id: "a1",
                  authorId: "u3",
                  authorName: "Carol",
                  authorAvatarUrl: "./media/avatar-carol.png",
                  content: "After",
                  timestamp: "2026-06-01T12:01:00.000Z",
                },
              },
            }),
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const slide = slides[1] as StorySlide;
      expect(collectSlideAssetUrls(slide)).toEqual({
        images: ["./media/avatar-alice.png", "./media/avatar-dave.png", "./media/avatar-carol.png"],
        videos: [],
      });
    });

    it("ignores context avatars on non-text messages", () => {
      const category: CategoryResult = {
        id: "top-pictures",
        title: "Top Pictures",
        description: "Top pictures",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: makeMessage({
              id: "m-pic-ctx",
              authorAvatarUrl: "./media/avatar-alice.png",
              mediaType: "picture",
              mediaItems: [
                {
                  url: "https://cdn.example/pic.png",
                  localPath: "./media/pic.png",
                  contentType: "image/png",
                },
              ],
              context: {
                before: {
                  id: "b1",
                  authorId: "u2",
                  authorName: "Bob",
                  authorAvatarUrl: "./media/avatar-bob.png",
                  content: "Before",
                  timestamp: "2026-06-01T11:59:00.000Z",
                },
                after: {
                  id: "a1",
                  authorId: "u3",
                  authorName: "Carol",
                  authorAvatarUrl: "./media/avatar-carol.png",
                  content: "After",
                  timestamp: "2026-06-01T12:01:00.000Z",
                },
              },
            }),
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const slide = slides[1] as StorySlide;
      expect(collectSlideAssetUrls(slide)).toEqual({
        images: ["./media/avatar-alice.png", "./media/pic.png"],
        videos: [],
      });
    });
  });

  describe("computeAdaptiveDeltaMs", () => {
    it("returns full dtMs when nextSlideReady is true across all ratios", () => {
      expect(computeAdaptiveDeltaMs(16, 0.2, true)).toBe(16);
      expect(computeAdaptiveDeltaMs(16, 0.5, true)).toBe(16);
      expect(computeAdaptiveDeltaMs(16, 0.8, true)).toBe(16);
      expect(computeAdaptiveDeltaMs(16, 0.96, true)).toBe(16);
    });

    it("slows down and pauses near completion when nextSlideReady is false", () => {
      expect(computeAdaptiveDeltaMs(100, 0.2, false)).toBeCloseTo(60, 5);
      expect(computeAdaptiveDeltaMs(100, 0.5, false)).toBeCloseTo(60, 5);

      const expectedAt08 = 100 * (0.6 - ((0.8 - 0.5) / 0.45) * 0.52);
      expect(computeAdaptiveDeltaMs(100, 0.8, false)).toBeCloseTo(expectedAt08, 5);
      expect(computeAdaptiveDeltaMs(100, 0.8, false)).toBeLessThan(60);
      expect(computeAdaptiveDeltaMs(100, 0.8, false)).toBeGreaterThan(8);

      expect(computeAdaptiveDeltaMs(100, 0.96, false)).toBe(0);
    });
  });

  describe("preloadSlideAssets", () => {
    it("resolves immediately with isInitiallyReady=true when slides have no assets", async () => {
      const category: CategoryResult = {
        id: "top-messages",
        title: "Top Messages",
        description: "Text only",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: makeMessage({ id: "m-text", mediaType: "text", mediaItems: [] }),
          },
        ],
      };

      const slides = buildCategorySlides(category);
      const handle = preloadSlideAssets(slides);
      expect(handle.isInitiallyReady).toBe(true);
      await expect(handle.promise).resolves.toBeUndefined();
      handle.cancel();
    });
  });
});
