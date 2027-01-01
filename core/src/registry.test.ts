import { describe, expect, it } from "vitest";
import {
  CategoryRegistry,
  DEFAULT_CONTEXT_WINDOW_MS,
  attachMessageContext,
  buildRewindSnapshot,
  classifyMediaItem,
  classifyMessageMedia,
  compareByReactionsThenOldest,
  compareChronologically,
  createDefaultRegistry,
  getContextMediaKind,
  getReactionEmoteKey,
  isTextOnlyMessage,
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

  it("caps sender spotlight highlights at 6 messages per sender ordered by reactions then oldest", () => {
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
      expect(topSenders.items[0]?.highlights).toHaveLength(6);
      expect(topSenders.items[0]?.highlights.map((h) => h.id)).toEqual([
        "m2",
        "m7",
        "m4",
        "m3",
        "m5",
        "m1",
      ]);
    }
  });

  it("caps top-prolific-senders at the top 5 most active senders ordered by message count then oldest", () => {
    const authors = [
      { id: "u1", name: "Alice", count: 6, ts: "2026-01-01T00:00:00.000Z" },
      { id: "u2", name: "Bob", count: 5, ts: "2026-01-02T00:00:00.000Z" },
      { id: "u3", name: "Carol", count: 4, ts: "2026-01-03T00:00:00.000Z" },
      { id: "u4", name: "Dave", count: 3, ts: "2026-01-04T00:00:00.000Z" },
      { id: "u5", name: "Eve", count: 2, ts: "2026-01-05T00:00:00.000Z" },
      { id: "u6", name: "Frank", count: 2, ts: "2026-01-06T00:00:00.000Z" },
      { id: "u7", name: "Grace", count: 1, ts: "2026-01-07T00:00:00.000Z" },
    ];
    const messages: RewindMessage[] = authors.flatMap((author) =>
      Array.from({ length: author.count }, (_, idx) =>
        makeMessage({
          id: `${author.id}-${idx + 1}`,
          authorId: author.id,
          authorName: author.name,
          timestamp: author.ts,
        }),
      ),
    );

    const snapshot = buildRewindSnapshot(
      messages,
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topSenders = snapshot.categories.find((c) => c.id === "top-prolific-senders");

    expect(topSenders?.title).toBe("Top 5 Most Prolific Senders");
    expect(topSenders?.kind).toBe("sender-spotlight");
    if (topSenders?.kind === "sender-spotlight") {
      expect(topSenders.items).toHaveLength(5);
      expect(topSenders.items.map((item) => ({ rank: item.rank, name: item.authorName }))).toEqual([
        { rank: 1, name: "Alice" },
        { rank: 2, name: "Bob" },
        { rank: 3, name: "Carol" },
        { rank: 4, name: "Dave" },
        { rank: 5, name: "Eve" },
      ]);
    }
  });
});

describe("top-emotes category", () => {
  it("computes stable reaction emote keys for Unicode and custom emojis", () => {
    expect(getReactionEmoteKey({ emoji: "🔥" })).toBe("unicode:🔥");
    expect(getReactionEmoteKey({ emoji: ":shipit:", emojiId: "12345" })).toBe("custom:12345");
  });

  it("ranks top 5 Unicode and custom emotes by total count, tie-breaks properly, and ranks top 6 messages per emote", () => {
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
      // m10: 7th 🔥 message (2) -> excluded by 6-highlight cap
      makeMessage({
        id: "m10",
        timestamp: "2026-07-01T00:00:00.000Z",
        reactionCount: 2,
        reactions: [{ emoji: "🔥", count: 2 }],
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
    // 🔥 = 10+5+5+5+3+3+2 = 33 (7 msgs)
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
      totalCount: 33,
      messageCount: 7,
    });
    // 🔥 highlights capped at 6: m1 (10), then 5-count tie broken by total reactions (m3=18, m4=15, m5=12), then 3-count tie by oldest (m6, m7); m10 (2) excluded
    expect(topEmotes.items[0]?.highlights.map((m) => m.id)).toEqual([
      "m1",
      "m3",
      "m4",
      "m5",
      "m6",
      "m7",
    ]);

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

describe("message context helpers", () => {
  it("exports DEFAULT_CONTEXT_WINDOW_MS as 30 minutes", () => {
    expect(DEFAULT_CONTEXT_WINDOW_MS).toBe(30 * 60 * 1000);
  });

  it("classifies text-only messages consistently with top-messages rules", () => {
    expect(isTextOnlyMessage(makeMessage({ mediaType: "text", mediaItems: [] }))).toBe(true);
    expect(isTextOnlyMessage(makeMessage({ mediaType: "picture", mediaItems: [] }))).toBe(false);
    expect(isTextOnlyMessage(makeMessage({ mediaType: "video", mediaItems: [] }))).toBe(false);
    expect(
      isTextOnlyMessage(
        makeMessage({
          mediaType: "text",
          mediaItems: [{ url: "https://cdn.example/readme.txt" }],
        }),
      ),
    ).toBe(true);
    expect(
      isTextOnlyMessage(
        makeMessage({
          mediaType: "picture",
          mediaItems: [{ url: "https://cdn.example/pic.png", kind: "image" }],
        }),
      ),
    ).toBe(false);
    expect(
      isTextOnlyMessage(
        makeMessage({
          mediaType: "video",
          mediaItems: [{ url: "https://cdn.example/vid.mp4", kind: "video" }],
        }),
      ),
    ).toBe(false);
  });

  it("derives context mediaKind for gif, video, image, and none", () => {
    expect(
      getContextMediaKind(
        makeMessage({
          mediaType: "picture",
          mediaItems: [{ url: "https://media.tenor.com/a.mp4", kind: "gifv" }],
        }),
      ),
    ).toBe("gif");
    expect(
      getContextMediaKind(
        makeMessage({
          mediaType: "picture",
          mediaItems: [
            { url: "https://cdn.example/a.png", kind: "image" },
            { url: "https://media.tenor.com/a.mp4", kind: "gifv" },
          ],
        }),
      ),
    ).toBe("gif");
    expect(
      getContextMediaKind(
        makeMessage({
          mediaType: "video",
          mediaItems: [
            { url: "https://cdn.example/a.png", kind: "image" },
            { url: "https://youtube.com/watch?v=1", kind: "external-video" },
          ],
        }),
      ),
    ).toBe("video");
    expect(
      getContextMediaKind(
        makeMessage({
          mediaType: "picture",
          mediaItems: [{ url: "https://cdn.example/a.png", contentType: "image/png" }],
        }),
      ),
    ).toBe("image");
    expect(getContextMediaKind(makeMessage({ mediaType: "video", mediaItems: [] }))).toBe("video");
    expect(getContextMediaKind(makeMessage({ mediaType: "picture", mediaItems: [] }))).toBe(
      "image",
    );
    expect(getContextMediaKind(makeMessage({ mediaType: "text", mediaItems: [] }))).toBeUndefined();
  });

  it("sorts chronologically with BigInt snowflake tie-breaking and handles non-finite timestamps", () => {
    const a = makeMessage({ id: "9007199254740993", timestamp: "2026-01-01T12:00:00.000Z" });
    const b = makeMessage({ id: "90071992547409910", timestamp: "2026-01-01T12:00:00.000Z" });
    const earlier = makeMessage({ id: "999", timestamp: "2026-01-01T11:59:59.000Z" });
    const invalid = makeMessage({ id: "1", timestamp: "not-a-date" });
    const invalidLater = makeMessage({ id: "2", timestamp: "also-bad" });

    expect(
      [b, invalidLater, a, invalid, earlier].sort(compareChronologically).map((m) => m.id),
    ).toEqual(["999", "9007199254740993", "90071992547409910", "1", "2"]);
  });
});

describe("attachMessageContext", () => {
  const baseMs = Date.parse("2026-05-01T12:00:00.000Z");
  const atOffset = (offsetMs: number) => new Date(baseMs + offsetMs).toISOString();

  it("attaches before and after neighbors within 30 minutes and includes exact boundary", () => {
    const before = makeMessage({
      id: "1",
      authorId: "u1",
      authorName: "Alice",
      authorAvatarUrl: "https://cdn.example/alice.png",
      content: "setup",
      timestamp: atOffset(-30 * 60 * 1000),
    });
    const winner = makeMessage({
      id: "2",
      authorId: "u2",
      authorName: "Bob",
      content: "punchline",
      timestamp: atOffset(0),
      reactionCount: 10,
    });
    const after = makeMessage({
      id: "3",
      authorId: "u3",
      authorName: "Carol",
      content: "lmao",
      timestamp: atOffset(30 * 60 * 1000),
    });

    const snapshot = buildRewindSnapshot(
      [after, winner, before],
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topMessages = snapshot.categories.find((c) => c.id === "top-messages");
    expect(topMessages?.kind).toBe("ranked-messages");
    if (topMessages?.kind !== "ranked-messages") return;

    const result = topMessages.items.find((i) => i.message.id === "2")?.message;
    expect(result?.context).toEqual({
      before: {
        id: "1",
        authorId: "u1",
        authorName: "Alice",
        authorAvatarUrl: "https://cdn.example/alice.png",
        content: "setup",
        timestamp: before.timestamp,
      },
      after: {
        id: "3",
        authorId: "u3",
        authorName: "Carol",
        content: "lmao",
        timestamp: after.timestamp,
      },
    });
  });

  it("excludes neighbors beyond the 30-minute boundary by 1ms and omits empty context", () => {
    const tooEarly = makeMessage({
      id: "1",
      content: "too early",
      timestamp: atOffset(-(30 * 60 * 1000 + 1)),
    });
    const winner = makeMessage({
      id: "2",
      content: "isolated",
      timestamp: atOffset(0),
      reactionCount: 5,
    });
    const tooLate = makeMessage({
      id: "3",
      content: "too late",
      timestamp: atOffset(30 * 60 * 1000 + 1),
    });

    const snapshot = buildRewindSnapshot(
      [tooEarly, winner, tooLate],
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topMessages = snapshot.categories.find((c) => c.id === "top-messages");
    expect(topMessages?.kind).toBe("ranked-messages");
    if (topMessages?.kind !== "ranked-messages") return;

    const result = topMessages.items.find((i) => i.message.id === "2")?.message;
    expect(result?.context).toBeUndefined();
    expect("context" in (result ?? {})).toBe(false);
  });

  it("skips pure media-only messages with empty text and includes media+caption neighbors with mediaKind", () => {
    const captionImage = makeMessage({
      id: "1",
      authorId: "u1",
      authorName: "Alice",
      content: "look at this",
      timestamp: atOffset(-5 * 60 * 1000),
      mediaType: "picture",
      mediaItems: [{ url: "https://cdn.example/photo.png", kind: "image" }],
    });
    const pureMediaBefore = makeMessage({
      id: "2",
      content: "   ",
      timestamp: atOffset(-2 * 60 * 1000),
      mediaType: "picture",
      mediaItems: [{ url: "https://cdn.example/blank.png", kind: "image" }],
    });
    const winner = makeMessage({
      id: "3",
      authorId: "u2",
      authorName: "Bob",
      content: "iconic response",
      timestamp: atOffset(0),
      reactionCount: 20,
    });
    const pureMediaAfter = makeMessage({
      id: "4",
      content: "",
      timestamp: atOffset(1 * 60 * 1000),
      mediaType: "video",
      mediaItems: [{ url: "https://cdn.example/clip.mp4", kind: "video" }],
    });
    const captionGif = makeMessage({
      id: "5",
      authorId: "u3",
      authorName: "Carol",
      content: "me rn",
      timestamp: atOffset(3 * 60 * 1000),
      mediaType: "picture",
      mediaItems: [{ url: "https://media.tenor.com/abc.mp4", kind: "gifv" }],
    });
    const captionVideo = makeMessage({
      id: "6",
      authorId: "u4",
      authorName: "Dan",
      content: "here is proof",
      timestamp: atOffset(4 * 60 * 1000),
      mediaType: "video",
      mediaItems: [{ url: "https://cdn.example/proof.mp4", kind: "video" }],
    });

    const snapshot = buildRewindSnapshot(
      [captionImage, pureMediaBefore, winner, pureMediaAfter, captionGif, captionVideo],
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topMessages = snapshot.categories.find((c) => c.id === "top-messages");
    expect(topMessages?.kind).toBe("ranked-messages");
    if (topMessages?.kind !== "ranked-messages") return;

    const result = topMessages.items.find((i) => i.message.id === "3")?.message;
    expect(result?.context?.before).toMatchObject({
      id: "1",
      mediaKind: "image",
      content: "look at this",
    });
    expect(result?.context?.after).toMatchObject({ id: "5", mediaKind: "gif", content: "me rn" });

    // Also verify video caption mediaKind when selected directly
    const textWinner = makeMessage({
      id: "3b",
      content: "wait what",
      timestamp: atOffset(3.5 * 60 * 1000),
    });
    const withVideoAfter = attachMessageContext(
      [
        {
          id: "top-messages",
          title: "Top",
          description: "Test",
          kind: "ranked-messages",
          items: [{ rank: 1, message: textWinner }],
        },
      ],
      [textWinner, captionVideo],
    );
    expect(withVideoAfter[0]?.kind).toBe("ranked-messages");
    if (withVideoAfter[0]?.kind === "ranked-messages") {
      expect(withVideoAfter[0].items[0]?.message.context?.after).toMatchObject({
        id: "6",
        mediaKind: "video",
        content: "here is proof",
      });
    }
  });

  it("scopes context strictly by channelId (isolating threads from the main channel)", () => {
    const mainBefore = makeMessage({
      id: "1",
      channelId: "main",
      content: "main before",
      timestamp: atOffset(-60 * 1000),
    });
    const threadWinner = makeMessage({
      id: "2",
      channelId: "thread-1",
      content: "thread message",
      timestamp: atOffset(0),
      reactionCount: 10,
    });
    const mainAfter = makeMessage({
      id: "3",
      channelId: "main",
      content: "main after",
      timestamp: atOffset(60 * 1000),
    });

    const snapshot = buildRewindSnapshot(
      [mainBefore, threadWinner, mainAfter],
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topMessages = snapshot.categories.find((c) => c.id === "top-messages");
    expect(topMessages?.kind).toBe("ranked-messages");
    if (topMessages?.kind !== "ranked-messages") return;

    const result = topMessages.items.find((i) => i.message.id === "2")?.message;
    expect(result?.context).toBeUndefined();
  });

  it("includes same-author consecutive messages as context", () => {
    const first = makeMessage({
      id: "1",
      authorId: "u1",
      authorName: "Alice",
      content: "first part",
      timestamp: atOffset(-10 * 1000),
    });
    const second = makeMessage({
      id: "2",
      authorId: "u1",
      authorName: "Alice",
      content: "second part",
      timestamp: atOffset(0),
      reactionCount: 10,
    });
    const third = makeMessage({
      id: "3",
      authorId: "u1",
      authorName: "Alice",
      content: "third part",
      timestamp: atOffset(10 * 1000),
    });

    const snapshot = buildRewindSnapshot(
      [first, second, third],
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topMessages = snapshot.categories.find((c) => c.id === "top-messages");
    expect(topMessages?.kind).toBe("ranked-messages");
    if (topMessages?.kind !== "ranked-messages") return;

    const result = topMessages.items.find((i) => i.message.id === "2")?.message;
    expect(result?.context?.before?.id).toBe("1");
    expect(result?.context?.after?.id).toBe("3");
  });

  it.each(["ok", "deleted", "unavailable"] as const)(
    "skips before context while keeping after context when replyTo status is %s",
    (status) => {
      const before = makeMessage({
        id: "1",
        content: "unrelated before",
        timestamp: atOffset(-30 * 1000),
      });
      const replyWinner = makeMessage({
        id: "2",
        content: "my reply",
        timestamp: atOffset(0),
        reactionCount: 15,
        replyTo: { id: "0", status },
      });
      const after = makeMessage({
        id: "3",
        content: "follow up",
        timestamp: atOffset(30 * 1000),
      });

      const snapshot = buildRewindSnapshot(
        [before, replyWinner, after],
        { year: 2026, timezone: "UTC", channelName: "general" },
        createDefaultRegistry(),
      );

      const topMessages = snapshot.categories.find((c) => c.id === "top-messages");
      expect(topMessages?.kind).toBe("ranked-messages");
      if (topMessages?.kind !== "ranked-messages") return;

      const result = topMessages.items.find((i) => i.message.id === "2")?.message;
      expect(result?.context?.before).toBeUndefined();
      expect("before" in (result?.context ?? {})).toBe(false);
      expect(result?.context?.after?.id).toBe("3");
    },
  );

  it("attaches context to text-only winners across top-messages, top-prolific-senders, and top-emotes, but not media winners", () => {
    const before = makeMessage({
      id: "1",
      authorId: "u2",
      authorName: "Bob",
      content: "context before",
      timestamp: atOffset(-60 * 1000),
    });
    const textWinner = makeMessage({
      id: "2",
      authorId: "u1",
      authorName: "Alice",
      content: "winning text",
      timestamp: atOffset(0),
      reactionCount: 10,
      reactions: [{ emoji: "🔥", count: 10 }],
    });
    const mediaWinner = makeMessage({
      id: "3",
      authorId: "u1",
      authorName: "Alice",
      content: "winning photo caption",
      timestamp: atOffset(30 * 1000),
      reactionCount: 20,
      reactions: [{ emoji: "🔥", count: 20 }],
      mediaType: "picture",
      mediaItems: [{ url: "https://cdn.example/win.png", kind: "image" }],
    });
    const after = makeMessage({
      id: "4",
      authorId: "u3",
      authorName: "Carol",
      content: "context after",
      timestamp: atOffset(60 * 1000),
    });

    const input = [before, textWinner, mediaWinner, after];
    const snapshot = buildRewindSnapshot(
      input,
      { year: 2026, timezone: "UTC", channelName: "general" },
      createDefaultRegistry(),
    );

    const topMessages = snapshot.categories.find((c) => c.id === "top-messages");
    const topPictures = snapshot.categories.find((c) => c.id === "top-pictures");
    const topSenders = snapshot.categories.find((c) => c.id === "top-prolific-senders");
    const topEmotes = snapshot.categories.find((c) => c.id === "top-emotes");

    expect(topMessages?.kind).toBe("ranked-messages");
    if (topMessages?.kind === "ranked-messages") {
      expect(topMessages.items.find((i) => i.message.id === "2")?.message.context).toMatchObject({
        before: { id: "1" },
        after: { id: "3", mediaKind: "image" },
      });
    }

    expect(topPictures?.kind).toBe("ranked-messages");
    if (topPictures?.kind === "ranked-messages") {
      expect(topPictures.items[0]?.message.context).toBeUndefined();
    }

    expect(topSenders?.kind).toBe("sender-spotlight");
    if (topSenders?.kind === "sender-spotlight") {
      const alice = topSenders.items.find((i) => i.authorId === "u1");
      expect(alice?.highlights.find((h) => h.id === "2")?.context).toMatchObject({
        before: { id: "1" },
        after: { id: "3", mediaKind: "image" },
      });
      expect(alice?.highlights.find((h) => h.id === "3")?.context).toBeUndefined();
    }

    expect(topEmotes?.kind).toBe("emote-spotlight");
    if (topEmotes?.kind === "emote-spotlight") {
      const fire = topEmotes.items.find((i) => i.emoteKey === "unicode:🔥");
      expect(fire?.highlights.find((h) => h.id === "2")?.context).toMatchObject({
        before: { id: "1" },
        after: { id: "3", mediaKind: "image" },
      });
      expect(fire?.highlights.find((h) => h.id === "3")?.context).toBeUndefined();
    }

    // Verify original input messages were never mutated
    for (const msg of input) {
      expect(msg.context).toBeUndefined();
      expect("context" in msg).toBe(false);
    }
  });
});
