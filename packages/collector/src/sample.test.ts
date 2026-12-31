import { describe, expect, it } from "vitest";
import { buildRewindSnapshot } from "@rewind/core";
import { createSampleMessages } from "./sample.js";

describe("createSampleMessages", () => {
  it("generates text, picture, and video messages with consistent reaction counts", () => {
    const messages = createSampleMessages(2026);

    const textMessages = messages.filter((m) => m.mediaType === "text");
    const pictureMessages = messages.filter((m) => m.mediaType === "picture");
    const videoMessages = messages.filter((m) => m.mediaType === "video");

    expect(textMessages.length).toBeGreaterThanOrEqual(10);
    expect(pictureMessages.length).toBeGreaterThanOrEqual(8);
    expect(videoMessages.length).toBeGreaterThanOrEqual(10);

    for (const msg of messages) {
      const expectedCount = (msg.reactions ?? []).reduce((sum, r) => sum + r.count, 0);
      expect(msg.reactionCount).toBe(expectedCount);
    }

    for (const pic of pictureMessages) {
      expect(pic.mediaItems.length).toBeGreaterThan(0);
      expect(pic.mediaItems[0]?.url).toMatch(/^https:\/\/picsum\.photos\/seed\//);
    }
  });

  it("populates all default categories with disjoint top and bottom senders", () => {
    const snapshot = buildRewindSnapshot(createSampleMessages(2026), {
      year: 2026,
      timezone: "UTC",
      channelName: "sample-channel",
    });

    expect(snapshot.categories).toHaveLength(5);
    for (const category of snapshot.categories) {
      expect(category.items.length).toBeGreaterThan(0);
    }

    const topVideos = snapshot.categories.find((c) => c.id === "top-videos");
    expect(topVideos?.items).toHaveLength(10);

    const topSenders = snapshot.categories.find((c) => c.id === "top-prolific-senders");
    const bottomSenders = snapshot.categories.find((c) => c.id === "bottom-senders");

    expect(topSenders?.kind).toBe("sender-spotlight");
    expect(bottomSenders?.kind).toBe("sender-spotlight");

    if (topSenders?.kind === "sender-spotlight" && bottomSenders?.kind === "sender-spotlight") {
      const topIds = new Set(topSenders.items.map((item) => item.authorId));
      const bottomIds = bottomSenders.items.map((item) => item.authorId);
      for (const id of bottomIds) {
        expect(topIds.has(id)).toBe(false);
      }
    }
  });
});
