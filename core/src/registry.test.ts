import { describe, expect, it } from "vitest";
import {
  CategoryRegistry,
  buildRewindSnapshot,
  classifyMediaItem,
  classifyMessageMedia,
  compareByReactionsThenOldest,
  createDefaultRegistry,
  getReactionEmoteKey,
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

  it("computes default categories including top-prolific-senders and top-emotes", () => {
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
      "top-emotes",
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
  });
});

describe("top-emotes category", () => {
  it("computes stable reaction emote keys for Unicode and custom emojis", () => {
    expect(getReactionEmoteKey({ emoji: "🔥" })).toBe("unicode:🔥");
    expect(getReactionEmoteKey({ emoji: ":shipit:", emojiId: "12345" })).toBe("custom:12345");
  });

  it("ranks top 5 Unicode and custom emotes by total count, tie-breaks properly, and ranks top 5 messages per emote", () => {
    const messages: RewindMessage[] = [
      // Bot message should be excluded
      makeMessage({
        id: "bot-1",
        authorIsBot: true,
        reactionCount: 99,
        reactions: [{ emoji: "🤖", count: 99 }],
      }),
      // m1: strong 🔥 (10), :shipit: (4)
      makeMessage({
        id: "m1",
        timestamp: "2026-01-10T00:00:00.000Z",
        reactionCount: 14,
        reactions: [
          { emoji: "🔥", count: 10 },
          { emoji: ":oldship:", count: 4, emojiId: "9001", animated: false },
        ],
      }),
      // m2: later renamed :shipit: (8) + 😂 (6)
      makeMessage({
        id: "m2",
        timestamp: "2026-03-01T00:00:00.000Z",
        reactionCount: 14,
        reactions: [
          { emoji: ":shipit:", count: 8, emojiId: "9001", animated: true },
          { emoji: "😂", count: 6 },
        ],
      }),
      // m3: 🔥 (5) + ❤️ (9) + 💯 (4) -> total 18
      makeMessage({
        id: "m3",
        timestamp: "2026-02-15T00:00:00.000Z",
        reactionCount: 18,
        reactions: [
          { emoji: "🔥", count: 5 },
          { emoji: "❤️", count: 9 },
          { emoji: "💯", count: 4 },
        ],
      }),
      // m4: ties m5 on 🔥 count (5), but m4 has higher total reactions (15 > 12)
      makeMessage({
        id: "m4",
        timestamp: "2026-04-01T00:00:00.000Z",
        reactionCount: 15,
        reactions: [
          { emoji: "🔥", count: 5 },
          { emoji: "👀", count: 10 },
        ],
      }),
      // m5: 🔥 (5) + 👍 (7)
      makeMessage({
        id: "m5",
        timestamp: "2026-01-05T00:00:00.000Z",
        reactionCount: 12,
        reactions: [
          { emoji: "🔥", count: 5 },
          { emoji: "👍", count: 7 },
        ],
      }),
      // m6: ties m7 on 🔥 count (3) and total reactions (3); m6 is older
      makeMessage({
        id: "m6",
        timestamp: "2026-01-02T00:00:00.000Z",
        reactionCount: 3,
        reactions: [{ emoji: "🔥", count: 3 }],
      }),
      // m7: 🔥 (3)
      makeMessage({
        id: "m7",
        timestamp: "2026-05-01T00:00:00.000Z",
        reactionCount: 3,
        reactions: [{ emoji: "🔥", count: 3 }],
      }),
      // m8: 🎉 (6) -> ties 😂 on total count (6), but 🎉 has 2 msgs vs 😂 1 msg
      makeMessage({
        id: "m8",
        timestamp: "2026-06-01T00:00:00.000Z",
        reactionCount: 6,
        reactions: [{ emoji: "🎉", count: 3 }],
      }),
      makeMessage({
        id: "m9",
        timestamp: "2026-06-02T00:00:00.000Z",
        reactionCount: 3,
        reactions: [{ emoji: "🎉", count: 3 }],
      }),
    ];

    // Totals:
    // 🔥 = 10+5+5+5+3+3 = 31 (6 msgs)
    // custom:9001 = 4+8 = 12 (2 msgs, latest name :shipit:, animated: true)
    // 👀 = 10 (1 msg)
    // ❤️ = 9 (1 msg)
    // 👍 = 7 (1 msg)
    // 🎉 = 6 (2 msgs) -> #6, excluded from top 5
    // 😂 = 6 (1 msg) -> #7, excluded from top 5
    // 💯 = 4 (1 msg) -> #8, excluded from top 5

    const snapshot = buildRewindSnapshot(
      messages,
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topEmotes = snapshot.categories.find((c) => c.id === "top-emotes");
    expect(topEmotes?.kind).toBe("emote-spotlight");
    if (topEmotes?.kind !== "emote-spotlight") return;

    expect(topEmotes.items).toHaveLength(5);
    expect(topEmotes.items.map((i) => i.emoteKey)).toEqual([
      "unicode:🔥",
      "custom:9001",
      "unicode:👀",
      "unicode:❤️",
      "unicode:👍",
    ]);
    expect(topEmotes.items.map((i) => i.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(topEmotes.items[0]).toMatchObject({
      totalCount: 31,
      messageCount: 6,
    });
    // 🔥 highlights capped at 5: m1 (10), then 5-count tie broken by total reactions (m3=18, m4=15, m5=12), then m6 (3, older than m7)
    expect(topEmotes.items[0]?.highlights.map((m) => m.id)).toEqual(["m1", "m3", "m4", "m5", "m6"]);

    // Custom emoji retains latest name & animated flag
    expect(topEmotes.items[1]).toMatchObject({
      emoji: ":shipit:",
      emojiId: "9001",
      animated: true,
      totalCount: 12,
      messageCount: 2,
    });
    expect(topEmotes.items[1]?.highlights.map((m) => m.id)).toEqual(["m2", "m1"]);

    // Same message (m3/m4/m5) can appear across multiple emote slides
    expect(topEmotes.items[2]?.highlights.map((m) => m.id)).toEqual(["m4"]);
    expect(topEmotes.items[3]?.highlights.map((m) => m.id)).toEqual(["m3"]);
    expect(topEmotes.items[4]?.highlights.map((m) => m.id)).toEqual(["m5"]);
  });

  it("breaks equal-total, equal-message-count emote ties by oldest appearance and returns empty items when no reactions exist", () => {
    const emptySnapshot = buildRewindSnapshot(
      [makeMessage({ id: "1", reactions: [] })],
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );
    const emptyEmotes = emptySnapshot.categories.find((c) => c.id === "top-emotes");
    expect(emptyEmotes?.kind).toBe("emote-spotlight");
    if (emptyEmotes?.kind === "emote-spotlight") {
      expect(emptyEmotes.items).toEqual([]);
    }

    const tieSnapshot = buildRewindSnapshot(
      [
        makeMessage({
          id: "late",
          timestamp: "2026-08-01T00:00:00.000Z",
          reactionCount: 5,
          reactions: [{ emoji: "🚀", count: 5 }],
        }),
        makeMessage({
          id: "early",
          timestamp: "2026-02-01T00:00:00.000Z",
          reactionCount: 5,
          reactions: [{ emoji: "✨", count: 5 }],
        }),
      ],
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );
    const tieEmotes = tieSnapshot.categories.find((c) => c.id === "top-emotes");
    expect(tieEmotes?.kind).toBe("emote-spotlight");
    if (tieEmotes?.kind === "emote-spotlight") {
      expect(tieEmotes.items.map((i) => i.emoji)).toEqual(["✨", "🚀"]);
    }
  });
});
