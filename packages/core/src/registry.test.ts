import { describe, expect, it } from "vitest";
import {
  CategoryRegistry,
  buildRewindSnapshot,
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

  it("classifies image attachments and embeds as picture", () => {
    expect(classifyMessageMedia([{ content_type: "image/gif", filename: "funny.gif" }], [])).toBe(
      "picture",
    );
    expect(classifyMessageMedia([], [{ type: "image", image: { url: "https://x/a.png" } }])).toBe(
      "picture",
    );
  });

  it("defaults to text when no image or video is present", () => {
    expect(classifyMessageMedia([], [])).toBe("text");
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
});
