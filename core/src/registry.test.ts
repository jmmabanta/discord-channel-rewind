import { describe, expect, it } from "vitest";
import {
  CategoryRegistry,
  buildRewindSnapshot,
  classifyMediaItem,
  classifyMessageMedia,
  compareByReactionsThenOldest,
  createDefaultRegistry,
} from "./registry.js";
import type { RewindMessage } from "./types.js";

function makeMessage(overrides: Partial<RewindMessage> = {}): RewindMessage {
  return {
    id: "1",
    authorId: "u1",
    authorName: "Alice",
    authorIsBot: false,
    content: "hello world",
    timestamp: "2026-01-01T12:00:00.000Z",
    reactionCount: 0,
    mediaType: "text",
    mediaItems: [],
    jumpUrl: "https://discord.com/channels/1/2/1",
    ...overrides,
  };
}

describe("classifyMessageMedia", () => {
  it("prioritizes video over picture and text", () => {
    expect(
      classifyMessageMedia(
        [
          { content_type: "image/png", filename: "a.png" },
          { content_type: "video/mp4", filename: "b.mp4" },
        ],
        [],
      ),
    ).toBe("video");
  });

  it("classifies image attachments and embeds as picture, including Tenor/Giphy gifv with mp4 video", () => {
    expect(classifyMessageMedia([{ content_type: "image/gif", filename: "funny.gif" }], [])).toBe(
      "picture",
    );
    expect(classifyMessageMedia([], [{ type: "image", image: { url: "https://x/a.png" } }])).toBe(
      "picture",
    );
    expect(
      classifyMessageMedia(
        [],
        [{ type: "gifv", video: { url: "https://media.tenor.com/abc/tenor.mp4" } }],
      ),
    ).toBe("picture");
  });

  it("classifies non-gifv video embeds (e.g. YouTube) as video", () => {
    expect(
      classifyMessageMedia(
        [],
        [{ type: "video", video: { url: "https://www.youtube.com/embed/dQw4w9WgXcQ" } }],
      ),
    ).toBe("video");
  });

  it("defaults to text when no image or video is present", () => {
    expect(classifyMessageMedia([], [])).toBe("text");
  });
});

describe("classifyMediaItem", () => {
  it("honors explicit kind hints before falling back to extension/contentType", () => {
    expect(
      classifyMediaItem({
        url: "https://media.tenor.com/abc/tenor.mp4",
        contentType: "video/mp4",
        kind: "gifv",
      }),
    ).toBe("picture");
    expect(
      classifyMediaItem({
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        kind: "external-video",
      }),
    ).toBe("video");
  });

  it("classifies video, picture, and other items by contentType, filename, or url", () => {
    expect(classifyMediaItem({ url: "https://cdn.example/a", contentType: "video/mp4" })).toBe(
      "video",
    );
    expect(classifyMediaItem({ url: "https://cdn.example/clip.webm" })).toBe("video");
    expect(classifyMediaItem({ url: "https://cdn.example/a", contentType: "image/jpeg" })).toBe(
      "picture",
    );
    expect(classifyMediaItem({ url: "https://cdn.example/x", filename: "photo.png" })).toBe(
      "picture",
    );
    expect(classifyMediaItem({ url: "https://cdn.example/readme.txt" })).toBe("other");
  });
});

describe("compareByReactionsThenOldest", () => {
  it("sorts higher reactions first and breaks ties by oldest timestamp", () => {
    const newer = makeMessage({ id: "2", reactionCount: 5, timestamp: "2026-06-01T00:00:00.000Z" });
    const older = makeMessage({ id: "1", reactionCount: 5, timestamp: "2026-02-01T00:00:00.000Z" });
    const top = makeMessage({ id: "3", reactionCount: 10, timestamp: "2026-09-01T00:00:00.000Z" });

    const sorted = [newer, older, top].sort(compareByReactionsThenOldest);
    expect(sorted.map((m) => m.id)).toEqual(["3", "1", "2"]);
  });
});

describe("CategoryRegistry", () => {
  it("allows registering custom categories and excludes bot messages", () => {
    const registry = new CategoryRegistry().register({
      id: "custom-count",
      title: "Custom",
      description: "Test custom category",
      compute(messages) {
        return {
          id: "custom-count",
          title: "Custom",
          description: "Test custom category",
          kind: "ranked-messages",
          items: messages.map((message, idx) => ({ rank: idx + 1, message })),
        };
      },
    });

    const results = registry.runAll(
      [makeMessage({ id: "1", authorIsBot: false }), makeMessage({ id: "2", authorIsBot: true })],
      { year: 2026, timezone: "UTC", channelName: "general" },
    );

    expect(results).toHaveLength(1);
    expect(results[0]?.items).toHaveLength(1);
  });

  it("computes default categories including top/bottom senders", () => {
    const messages: RewindMessage[] = [
      makeMessage({ id: "1", authorId: "a", authorName: "Alice", reactionCount: 4 }),
      makeMessage({ id: "2", authorId: "a", authorName: "Alice", reactionCount: 2 }),
      makeMessage({ id: "3", authorId: "b", authorName: "Bob", reactionCount: 0 }),
    ];

    const snapshot = buildRewindSnapshot(
      messages,
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    expect(snapshot.stats.totalMessages).toBe(3);
    expect(snapshot.stats.uniqueSenders).toBe(2);
    expect(snapshot.categories.map((c) => c.id)).toEqual([
      "top-messages",
      "top-pictures",
      "top-videos",
      "top-prolific-senders",
      "bottom-senders",
    ]);
  });

  it("includes mixed photo+video posts in both top-pictures and top-videos with filtered mediaItems", () => {
    const photo1 = {
      url: "https://picsum.photos/seed/p1/800/600",
      contentType: "image/jpeg",
      filename: "p1.jpg",
    };
    const photo2 = {
      url: "https://picsum.photos/seed/p2/800/600",
      contentType: "image/jpeg",
      filename: "p2.jpg",
    };
    const video1 = {
      url: "https://assets.mixkit.co/videos/1164/1164-720.mp4",
      contentType: "video/mp4",
      filename: "v1.mp4",
    };

    const mixedMsg = makeMessage({
      id: "mixed-1",
      authorId: "a",
      authorName: "Alice",
      content: "Photos and a video from the trip!",
      reactionCount: 25,
      mediaType: "video",
      mediaItems: [photo1, video1, photo2],
    });
    const textMsg = makeMessage({
      id: "text-1",
      authorId: "a",
      authorName: "Alice",
      content: "Just text",
      reactionCount: 5,
      mediaType: "text",
      mediaItems: [],
    });

    const snapshot = buildRewindSnapshot(
      [mixedMsg, textMsg],
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topMessages = snapshot.categories.find((c) => c.id === "top-messages");
    const topPictures = snapshot.categories.find((c) => c.id === "top-pictures");
    const topVideos = snapshot.categories.find((c) => c.id === "top-videos");
    const topSenders = snapshot.categories.find((c) => c.id === "top-prolific-senders");

    expect(topMessages?.kind).toBe("ranked-messages");
    if (topMessages?.kind === "ranked-messages") {
      expect(topMessages.items.map((i) => i.message.id)).toEqual(["text-1"]);
    }

    expect(topPictures?.kind).toBe("ranked-messages");
    if (topPictures?.kind === "ranked-messages") {
      expect(topPictures.items).toHaveLength(1);
      expect(topPictures.items[0]?.message.id).toBe("mixed-1");
      expect(topPictures.items[0]?.message.mediaType).toBe("picture");
      expect(topPictures.items[0]?.message.mediaItems).toEqual([photo1, photo2]);
    }

    expect(topVideos?.kind).toBe("ranked-messages");
    if (topVideos?.kind === "ranked-messages") {
      expect(topVideos.items).toHaveLength(1);
      expect(topVideos.items[0]?.message.id).toBe("mixed-1");
      expect(topVideos.items[0]?.message.mediaType).toBe("video");
      expect(topVideos.items[0]?.message.mediaItems).toEqual([video1]);
    }

    expect(topSenders?.kind).toBe("sender-spotlight");
    if (topSenders?.kind === "sender-spotlight") {
      const highlight = topSenders.items[0]?.highlights.find((h) => h.id === "mixed-1");
      expect(highlight?.mediaItems).toEqual([photo1, video1, photo2]);
    }
  });

  it("caps sender spotlight highlights at 5 messages per sender ordered by reactions then oldest", () => {
    const messages: RewindMessage[] = [
      makeMessage({
        id: "m1",
        authorId: "a",
        authorName: "Alice",
        reactionCount: 10,
        timestamp: "2026-01-01T00:00:00.000Z",
      }),
      makeMessage({
        id: "m2",
        authorId: "a",
        authorName: "Alice",
        reactionCount: 50,
        timestamp: "2026-01-02T00:00:00.000Z",
      }),
      makeMessage({
        id: "m3",
        authorId: "a",
        authorName: "Alice",
        reactionCount: 30,
        timestamp: "2026-01-03T00:00:00.000Z",
      }),
      makeMessage({
        id: "m4",
        authorId: "a",
        authorName: "Alice",
        reactionCount: 30,
        timestamp: "2026-01-01T12:00:00.000Z",
      }),
      makeMessage({
        id: "m5",
        authorId: "a",
        authorName: "Alice",
        reactionCount: 20,
        timestamp: "2026-01-04T00:00:00.000Z",
      }),
      makeMessage({
        id: "m6",
        authorId: "a",
        authorName: "Alice",
        reactionCount: 5,
        timestamp: "2026-01-05T00:00:00.000Z",
      }),
      makeMessage({
        id: "m7",
        authorId: "a",
        authorName: "Alice",
        reactionCount: 40,
        timestamp: "2026-01-06T00:00:00.000Z",
      }),
    ];

    const snapshot = buildRewindSnapshot(
      messages,
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topSenders = snapshot.categories.find((c) => c.id === "top-prolific-senders");
    const bottomSenders = snapshot.categories.find((c) => c.id === "bottom-senders");

    expect(topSenders?.kind).toBe("sender-spotlight");
    if (topSenders?.kind === "sender-spotlight") {
      expect(topSenders.items[0]?.highlights).toHaveLength(5);
      expect(topSenders.items[0]?.highlights.map((h) => h.id)).toEqual([
        "m2",
        "m7",
        "m4",
        "m3",
        "m5",
      ]);
    }

    expect(bottomSenders?.kind).toBe("sender-spotlight");
    if (bottomSenders?.kind === "sender-spotlight") {
      expect(bottomSenders.items[0]?.highlights).toHaveLength(5);
      expect(bottomSenders.items[0]?.highlights.map((h) => h.id)).toEqual([
        "m2",
        "m7",
        "m4",
        "m3",
        "m5",
      ]);
    }
  });
});
