import { describe, expect, it } from "vitest";
import type { CategoryResult, RewindMessage } from "@rewind/core";
import {
  buildCategorySlides,
  computePictureDurationMs,
  computeTextReadingDurationMs,
  computeVideoSequenceProgress,
  formatStoryHash,
  getCategoryDisplayMeta,
  getFirstPlayableCategoryIndex,
  getInitialBrokenMediaIndices,
  getNextPlayableCategoryIndex,
  getPlayableVideoSrc,
  getPrevPlayableCategoryIndex,
  hasPlayableVideo,
  hasSyncableExternalVideo,
  INTRO_SLIDE_DURATION_MS,
  isMediaItemStaticallyUnavailable,
  isVideoCategory,
  MISSING_MEDIA_DURATION_MS,
  parseStoryHash,
  resolveMediaAvailabilityState,
} from "./storyEngine.js";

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

describe("storyEngine", () => {
  it("builds ranked-message slides in countdown order with a 2.5s intro slide", () => {
    const category: CategoryResult = {
      id: "top-messages",
      title: "Top 10 Messages",
      description: "Best text messages",
      kind: "ranked-messages",
      items: [
        { rank: 1, message: makeMessage({ id: "m1", content: "First place" }) },
        { rank: 2, message: makeMessage({ id: "m2", content: "Second place" }) },
        { rank: 3, message: makeMessage({ id: "m3", content: "Third place" }) },
      ],
    };

    const slides = buildCategorySlides(category);
    expect(slides).toHaveLength(4);
    expect(slides[0]?.kind).toBe("category-intro");
    expect(slides[0]?.durationMs).toBe(INTRO_SLIDE_DURATION_MS);

    const ranks = slides
      .slice(1)
      .map((slide) => (slide.kind === "ranked-message" ? slide.item.rank : -1));
    expect(ranks).toEqual([3, 2, 1]);
  });

  it("builds sender-spotlight slides in countdown order", () => {
    const category: CategoryResult = {
      id: "top-prolific-senders",
      title: "Top 5 Most Prolific Senders",
      description: "Most active members",
      kind: "sender-spotlight",
      items: [
        {
          rank: 1,
          authorId: "u1",
          authorName: "Alice",
          messageCount: 100,
          highlights: [makeMessage({ id: "m1" })],
        },
        {
          rank: 2,
          authorId: "u2",
          authorName: "Bob",
          messageCount: 80,
          highlights: [makeMessage({ id: "m2" })],
        },
      ],
    };

    const slides = buildCategorySlides(category);
    expect(slides).toHaveLength(3);
    expect(slides[0]?.kind).toBe("category-intro");
    const ranks = slides
      .slice(1)
      .map((slide) => (slide.kind === "sender-spotlight" ? slide.item.rank : -1));
    expect(ranks).toEqual([2, 1]);
  });

  it("builds emote-spotlight slides in countdown order and maps top-emotes metadata", () => {
    const category: CategoryResult = {
      id: "top-emotes",
      title: "Top 5 Emotes",
      description: "Most-used reaction emotes",
      kind: "emote-spotlight",
      items: [
        {
          rank: 1,
          emoteKey: "unicode:🔥",
          emoji: "🔥",
          totalCount: 50,
          messageCount: 10,
          highlights: [makeMessage({ id: "m1" })],
        },
        {
          rank: 2,
          emoteKey: "custom:9001",
          emoji: ":shipit:",
          emojiId: "9001",
          animated: false,
          totalCount: 30,
          messageCount: 5,
          highlights: [makeMessage({ id: "m2" })],
        },
      ],
    };

    const slides = buildCategorySlides(category);
    expect(slides).toHaveLength(3);
    expect(slides[0]?.kind).toBe("category-intro");
    const ranks = slides
      .slice(1)
      .map((slide) => (slide.kind === "emote-spotlight" ? slide.item.rank : -1));
    expect(ranks).toEqual([2, 1]);
    expect(slides[1]?.durationMs).toBeGreaterThanOrEqual(6000);
    expect(slides[1]?.durationMs).toBeLessThanOrEqual(10000);
    expect(isVideoCategory(category)).toBe(false);

    expect(getCategoryDisplayMeta(category)).toMatchObject({
      shortTitle: "Top Emotes",
      icon: "😄",
      themeClass: "story-theme-emotes",
    });
    expect(
      getCategoryDisplayMeta({
        id: "bottom-senders",
        title: "Bottom Senders",
        description: "",
        kind: "sender-spotlight",
        items: [],
      }),
    ).toMatchObject({
      themeClass: "story-theme-default",
    });
  });

  it("handles empty categories with intro and empty-category slides", () => {
    const category: CategoryResult = {
      id: "top-videos",
      title: "Top Videos",
      description: "No videos",
      kind: "ranked-messages",
      items: [],
    };

    const slides = buildCategorySlides(category);
    expect(slides).toHaveLength(2);
    expect(slides[0]?.kind).toBe("category-intro");
    expect(slides[1]?.kind).toBe("empty-category");
  });

  it("clamps dynamic text reading duration between 5s and 10s", () => {
    expect(computeTextReadingDurationMs("")).toBe(5000);
    expect(computeTextReadingDurationMs("short message")).toBeGreaterThan(5000);
    expect(computeTextReadingDurationMs("short message")).toBeLessThan(6000);

    const longText = Array.from({ length: 100 }, () => "word").join(" ");
    expect(computeTextReadingDurationMs(longText)).toBe(10000);
  });

  it("computes picture duration with caption bump only above 25 words", () => {
    expect(computePictureDurationMs("")).toBe(6000);
    expect(computePictureDurationMs("A quick photo caption")).toBe(6000);

    const longCaption = Array.from({ length: 80 }, () => "word").join(" ");
    expect(computePictureDurationMs(longCaption)).toBe(8000);
  });

  it("detects playable local and remote videos while ignoring .invalid placeholders", () => {
    const localVideo = makeMessage({
      mediaType: "video",
      mediaItems: [{ url: "https://example.invalid/v.mp4", localPath: "./media/v.mp4" }],
    });
    const remoteVideo = makeMessage({
      mediaType: "video",
      mediaItems: [
        {
          url: "https://assets.mixkit.co/videos/1164/1164-720.mp4",
          contentType: "video/mp4",
          filename: "waves.mp4",
        },
      ],
    });
    const placeholderVideo = makeMessage({
      mediaType: "video",
      mediaItems: [{ url: "https://example.invalid/v.mp4" }],
    });
    const pictureMsg = makeMessage({
      mediaType: "picture",
      mediaItems: [{ url: "https://cdn.example/p.png", localPath: "./media/p.png" }],
    });

    expect(getPlayableVideoSrc(localVideo.mediaItems[0]!)).toBe("./media/v.mp4");
    expect(getPlayableVideoSrc(remoteVideo.mediaItems[0]!)).toBe(
      "https://assets.mixkit.co/videos/1164/1164-720.mp4",
    );
    expect(getPlayableVideoSrc(placeholderVideo.mediaItems[0]!)).toBeUndefined();

    expect(hasPlayableVideo(localVideo)).toBe(true);
    expect(hasPlayableVideo(remoteVideo)).toBe(true);
    expect(hasPlayableVideo(placeholderVideo)).toBe(false);
    expect(hasPlayableVideo(pictureMsg)).toBe(false);
  });

  it("computes multi-video sequence progress for forward skips, backward jumps, and mid-clip playback", () => {
    expect(computeVideoSequenceProgress(0, 0, 3)).toBeCloseTo(0);
    expect(computeVideoSequenceProgress(0, 0.5, 3)).toBeCloseTo(1 / 6);
    expect(computeVideoSequenceProgress(2, 0, 3)).toBeCloseTo(2 / 3);
    expect(computeVideoSequenceProgress(1, 0.5, 3)).toBeCloseTo(0.5);
    expect(computeVideoSequenceProgress(0, 0, 0)).toBe(0);
  });

  it("parses and formats URL hashes", () => {
    const categories: CategoryResult[] = [
      {
        id: "top-messages",
        title: "Top Messages",
        description: "",
        kind: "ranked-messages",
        items: [],
      },
      {
        id: "top-pictures",
        title: "Top Pictures",
        description: "",
        kind: "ranked-messages",
        items: [],
      },
    ];

    expect(parseStoryHash("", categories)).toEqual({ view: "picker" });
    expect(parseStoryHash("#", categories)).toEqual({ view: "picker" });
    expect(parseStoryHash("#play-all", categories)).toEqual({ view: "story", mode: "play-all" });
    expect(parseStoryHash("#/top-pictures", categories)).toEqual({
      view: "story",
      mode: "single",
      categoryId: "top-pictures",
    });
    expect(parseStoryHash("#unknown-id", categories)).toEqual({ view: "picker" });

    expect(formatStoryHash({ view: "picker" })).toBe("");
    expect(formatStoryHash({ view: "story", mode: "play-all" })).toBe("#play-all");
    expect(formatStoryHash({ view: "story", mode: "single", categoryId: "top-pictures" })).toBe(
      "#top-pictures",
    );
  });

  it("traverses playable categories skipping empty ones", () => {
    const categories: CategoryResult[] = [
      { id: "empty-0", title: "Empty", description: "", kind: "ranked-messages", items: [] },
      {
        id: "cat-1",
        title: "Cat 1",
        description: "",
        kind: "ranked-messages",
        items: [{ rank: 1, message: makeMessage() }],
      },
      { id: "empty-2", title: "Empty", description: "", kind: "ranked-messages", items: [] },
      {
        id: "cat-3",
        title: "Cat 3",
        description: "",
        kind: "ranked-messages",
        items: [{ rank: 1, message: makeMessage({ id: "m2" }) }],
      },
    ];

    expect(getFirstPlayableCategoryIndex(categories)).toBe(1);
    expect(getNextPlayableCategoryIndex(categories, 1)).toBe(3);
    expect(getNextPlayableCategoryIndex(categories, 3)).toBe(-1);
    expect(getPrevPlayableCategoryIndex(categories, 3)).toBe(1);
    expect(getPrevPlayableCategoryIndex(categories, 1)).toBe(-1);
  });

  it("identifies video categories while excluding messages, pictures, and sender spotlights", () => {
    const videoMessage = makeMessage({
      id: "v1",
      mediaType: "video",
      mediaItems: [
        {
          url: "https://media.w3.org/2010/05/sintel/trailer.mp4",
          contentType: "video/mp4",
        },
      ],
    });

    expect(
      isVideoCategory({
        id: "top-videos",
        title: "Top 10 Videos",
        description: "",
        kind: "ranked-messages",
        items: [],
      }),
    ).toBe(true);

    expect(
      isVideoCategory({
        id: "custom-clips",
        title: "Custom Clips",
        description: "",
        kind: "ranked-messages",
        items: [{ rank: 1, message: videoMessage }],
      }),
    ).toBe(true);

    expect(
      isVideoCategory({
        id: "top-messages",
        title: "Top 10 Messages",
        description: "",
        kind: "ranked-messages",
        items: [{ rank: 1, message: makeMessage() }],
      }),
    ).toBe(false);

    expect(
      isVideoCategory({
        id: "top-pictures",
        title: "Top 10 Pictures",
        description: "",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: makeMessage({
              mediaType: "picture",
              mediaItems: [
                { url: "https://picsum.photos/seed/a/800/600", contentType: "image/jpeg" },
              ],
            }),
          },
        ],
      }),
    ).toBe(false);

    expect(
      isVideoCategory({
        id: "top-prolific-senders",
        title: "Top Senders",
        description: "",
        kind: "sender-spotlight",
        items: [
          {
            rank: 1,
            authorId: "u1",
            authorName: "Alice",
            messageCount: 10,
            highlights: [videoMessage],
          },
        ],
      }),
    ).toBe(false);

    expect(isVideoCategory(undefined)).toBe(false);
  });

  it("treats external-video and gifv items as non-playable video srcs", () => {
    expect(
      getPlayableVideoSrc({
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        kind: "external-video",
      }),
    ).toBeUndefined();
    expect(
      getPlayableVideoSrc({
        url: "https://media.tenor.com/abc/party.mp4",
        kind: "gifv",
        contentType: "video/mp4",
      }),
    ).toBeUndefined();
  });

  it("detects syncable external videos and marks their story slides as video-controlled", () => {
    const youtubeMsg = makeMessage({
      id: "yt1",
      mediaType: "video",
      mediaItems: [
        {
          url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          kind: "external-video",
        },
      ],
    });
    const twitterMsg = makeMessage({
      id: "tw1",
      mediaType: "video",
      mediaItems: [
        {
          url: "https://x.com/jack/status/20",
          kind: "external-video",
        },
      ],
    });

    expect(hasSyncableExternalVideo(youtubeMsg)).toBe(true);
    expect(hasSyncableExternalVideo(twitterMsg)).toBe(false);

    const category: CategoryResult = {
      id: "custom-external",
      title: "External Clips",
      description: "",
      kind: "ranked-messages",
      items: [
        { rank: 1, message: youtubeMsg },
        { rank: 2, message: twitterMsg },
      ],
    };

    expect(isVideoCategory(category)).toBe(true);

    const slides = buildCategorySlides(category);
    const twitterSlide = slides[1];
    const youtubeSlide = slides[2];
    expect(twitterSlide?.kind === "ranked-message" && twitterSlide.hasPlayableVideo).toBe(false);
    expect(youtubeSlide?.kind === "ranked-message" && youtubeSlide.hasPlayableVideo).toBe(true);
  });

  it("detects statically unavailable media items across images, gifv, videos, and external embeds", () => {
    expect(
      isMediaItemStaticallyUnavailable({ url: "https://example.invalid/pic.png" }, "picture"),
    ).toBe(true);
    expect(
      isMediaItemStaticallyUnavailable({ url: "https://cdn.example.com/pic.png" }, "picture"),
    ).toBe(false);
    expect(
      isMediaItemStaticallyUnavailable(
        { url: "https://example.invalid/pic.png", localPath: "./media/pic.png" },
        "picture",
      ),
    ).toBe(false);
    expect(isMediaItemStaticallyUnavailable({ url: "", kind: "gifv" }, "picture")).toBe(true);
    expect(
      isMediaItemStaticallyUnavailable(
        { url: "https://media.tenor.com/abc/party.mp4", kind: "gifv" },
        "picture",
      ),
    ).toBe(false);
    expect(
      isMediaItemStaticallyUnavailable({ url: "https://example.invalid/v.mp4" }, "video"),
    ).toBe(true);
    expect(
      isMediaItemStaticallyUnavailable(
        { url: "https://x.com/jack/status/20", kind: "external-video" },
        "video",
      ),
    ).toBe(false);
    expect(
      isMediaItemStaticallyUnavailable(
        { url: "https://unknown.example.com/clip", kind: "external-video" },
        "video",
      ),
    ).toBe(true);
    expect(
      isMediaItemStaticallyUnavailable(
        {
          url: "https://vm.tiktok.com/ZM8abc123/",
          kind: "external-video",
          thumbnailUrl: "https://cdn.example.com/thumb.jpg",
        },
        "video",
      ),
    ).toBe(false);
  });

  it("resolves media availability state for single, all-missing, and partial-missing slides", () => {
    expect(resolveMediaAvailabilityState(1, 0)).toEqual({
      allMissing: false,
      someMissing: false,
      autoAdvanceDurationMs: undefined,
    });
    expect(resolveMediaAvailabilityState(1, 1)).toEqual({
      allMissing: true,
      someMissing: false,
      autoAdvanceDurationMs: MISSING_MEDIA_DURATION_MS,
    });
    expect(resolveMediaAvailabilityState(3, 3)).toEqual({
      allMissing: true,
      someMissing: false,
      autoAdvanceDurationMs: MISSING_MEDIA_DURATION_MS,
    });
    expect(resolveMediaAvailabilityState(3, 1)).toEqual({
      allMissing: false,
      someMissing: true,
      autoAdvanceDurationMs: undefined,
    });
  });

  it("uses 3-second auto-advance when all attachments are statically unavailable, and normal duration when only some are missing", () => {
    const singleMissing = makeMessage({
      id: "m-single-missing",
      mediaType: "picture",
      mediaItems: [{ url: "https://example.invalid/missing.png" }],
    });
    const allMissing = makeMessage({
      id: "m-all-missing",
      mediaType: "video",
      mediaItems: [
        { url: "https://example.invalid/v1.mp4" },
        { url: "https://example.invalid/v2.mp4" },
      ],
    });
    const partialMissing = makeMessage({
      id: "m-partial-missing",
      mediaType: "picture",
      mediaItems: [
        { url: "https://example.invalid/missing.png" },
        { url: "https://cdn.example.com/ok.png" },
      ],
    });

    expect(Array.from(getInitialBrokenMediaIndices(singleMissing))).toEqual([0]);
    expect(Array.from(getInitialBrokenMediaIndices(allMissing))).toEqual([0, 1]);
    expect(Array.from(getInitialBrokenMediaIndices(partialMissing))).toEqual([0]);

    const category: CategoryResult = {
      id: "top-pictures",
      title: "Top Pictures",
      description: "",
      kind: "ranked-messages",
      items: [
        { rank: 1, message: singleMissing },
        { rank: 2, message: allMissing },
        { rank: 3, message: partialMissing },
      ],
    };

    const slides = buildCategorySlides(category);
    // Slides are reversed: [intro, partialMissing, allMissing, singleMissing]
    const partialSlide = slides[1];
    const allMissingSlide = slides[2];
    const singleMissingSlide = slides[3];

    expect(partialSlide?.durationMs).toBe(6000);
    expect(allMissingSlide?.durationMs).toBe(MISSING_MEDIA_DURATION_MS);
    expect(allMissingSlide?.kind === "ranked-message" && allMissingSlide.hasPlayableVideo).toBe(
      false,
    );
    expect(singleMissingSlide?.durationMs).toBe(MISSING_MEDIA_DURATION_MS);
  });

  it("factors replied-to snippet words into reading duration for text, picture, and sender slides", () => {
    const replyText = Array.from({ length: 20 }, (_, i) => `word${i}`).join(" ");
    const baseTextMsg = makeMessage({ id: "t1", content: "Agreed!" });
    const replyTextMsg = makeMessage({
      id: "t2",
      content: "Agreed!",
      replyTo: { status: "ok", authorName: "Bob", content: replyText },
    });

    const textCategory: CategoryResult = {
      id: "top-messages",
      title: "Top Messages",
      description: "",
      kind: "ranked-messages",
      items: [
        { rank: 1, message: replyTextMsg },
        { rank: 2, message: baseTextMsg },
      ],
    };
    const textSlides = buildCategorySlides(textCategory);
    expect(textSlides[2]!.durationMs).toBeGreaterThan(textSlides[1]!.durationMs);
    expect(textSlides[2]!.durationMs).toBeLessThanOrEqual(10000);

    const longCaption = Array.from({ length: 20 }, (_, i) => `cap${i}`).join(" ");
    const picWithReply = makeMessage({
      id: "p1",
      content: longCaption,
      mediaType: "picture",
      mediaItems: [{ url: "https://cdn.example.com/pic.jpg", kind: "image" }],
      replyTo: { status: "ok", authorName: "Bob", content: replyText },
    });
    const picWithoutReply = makeMessage({
      id: "p2",
      content: longCaption,
      mediaType: "picture",
      mediaItems: [{ url: "https://cdn.example.com/pic.jpg", kind: "image" }],
    });
    const picCategory: CategoryResult = {
      id: "top-pictures",
      title: "Top Pictures",
      description: "",
      kind: "ranked-messages",
      items: [
        { rank: 1, message: picWithReply },
        { rank: 2, message: picWithoutReply },
      ],
    };
    const picSlides = buildCategorySlides(picCategory);
    expect(picSlides[2]!.durationMs).toBeGreaterThan(picSlides[1]!.durationMs);
    expect(picSlides[2]!.durationMs).toBeLessThanOrEqual(8000);
  });
});
