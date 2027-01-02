import { describe, expect, it } from "vitest";
import { buildRewindSnapshot, classifyMediaItem, getReactionEmoteKey } from "./registry.js";
import {
  buildSampleRewindSnapshot,
  createSampleMessages,
  getDefaultSampleRewindYear,
  SAMPLE_CHANNEL_NAME,
} from "./sample.js";

describe("createSampleMessages", () => {
  it("generates text, multi-photo, multi-video, and mixed messages with playable stock videos", () => {
    const messages = createSampleMessages(2026);

    const textMessages = messages.filter((m) => m.mediaItems.length === 0);
    const multiPhotoMessages = messages.filter(
      (m) =>
        m.mediaItems.filter((item) => classifyMediaItem(item) === "picture").length >= 2 &&
        m.mediaItems.every((item) => classifyMediaItem(item) === "picture"),
    );
    const multiVideoMessages = messages.filter(
      (m) =>
        m.mediaItems.filter((item) => classifyMediaItem(item) === "video").length >= 2 &&
        m.mediaItems.every((item) => classifyMediaItem(item) === "video"),
    );
    const mixedMessages = messages.filter(
      (m) =>
        m.mediaItems.some((item) => classifyMediaItem(item) === "picture") &&
        m.mediaItems.some((item) => classifyMediaItem(item) === "video"),
    );

    expect(textMessages.length).toBeGreaterThanOrEqual(10);
    expect(multiPhotoMessages.length).toBeGreaterThanOrEqual(3);
    expect(multiVideoMessages.length).toBeGreaterThanOrEqual(3);
    expect(mixedMessages.length).toBeGreaterThanOrEqual(3);

    const mixkitVideoRe = /^https:\/\/assets\.mixkit\.co\/videos\/\d+\/\d+-720\.mp4$/;
    const soundVideoRe =
      /^https:\/\/(media\.w3\.org\/2010\/05\/(sintel|bunny)\/trailer\.mp4|vjs\.zencdn\.net\/v\/oceans\.mp4)$/;
    let soundVideoCount = 0;

    for (const msg of messages) {
      const expectedCount = (msg.reactions ?? []).reduce((sum, r) => sum + r.count, 0);
      expect(msg.reactionCount).toBe(expectedCount);

      for (const item of msg.mediaItems) {
        const kind = classifyMediaItem(item);
        if (kind === "picture") {
          expect(item.url).toMatch(/^https:\/\/picsum\.photos\/seed\//);
        } else if (kind === "video") {
          const isValidVideoUrl = mixkitVideoRe.test(item.url) || soundVideoRe.test(item.url);
          expect(isValidVideoUrl).toBe(true);
          if (soundVideoRe.test(item.url)) {
            soundVideoCount += 1;
          }
        }
      }
    }

    expect(soundVideoCount).toBeGreaterThanOrEqual(4);
  });

  it("filters mixed posts per category while keeping all attachments in sender spotlights", () => {
    const snapshot = buildRewindSnapshot(createSampleMessages(2026), {
      year: 2026,
      timezone: "UTC",
      channelName: "sample-channel",
    });

    expect(snapshot.categories).toHaveLength(5);

    const topMessages = snapshot.categories.find((c) => c.id === "top-messages");
    const topPictures = snapshot.categories.find((c) => c.id === "top-pictures");
    const topVideos = snapshot.categories.find((c) => c.id === "top-videos");
    const topSenders = snapshot.categories.find((c) => c.id === "top-prolific-senders");
    const topEmotes = snapshot.categories.find((c) => c.id === "top-emotes");

    expect(topMessages?.kind).toBe("ranked-messages");
    if (topMessages?.kind === "ranked-messages") {
      expect(topMessages.items).toHaveLength(10);
      for (const entry of topMessages.items) {
        expect(entry.message.mediaItems).toHaveLength(0);
      }

      const byId = new Map(topMessages.items.map((entry) => [entry.message.id, entry.message]));
      // Both before and after context (with long before message)
      expect(byId.get("1001")?.context?.before?.id).toBe("5001");
      expect(byId.get("1001")?.context?.after?.id).toBe("5002");

      // Media-with-caption before carries mediaKind: "image", and pure image-only 5004 is skipped for after
      expect(byId.get("1002")?.context?.before).toMatchObject({
        id: "5003",
        mediaKind: "image",
      });
      expect(byId.get("1002")?.context?.after?.id).toBe("5005");

      // Reply 1003 skips before context (5006) while keeping after context (5007)
      expect(byId.get("1003")?.replyTo?.status).toBe("ok");
      expect(byId.get("1003")?.context?.before).toBeUndefined();
      expect(byId.get("1003")?.context?.after?.id).toBe("5007");

      // Same-author before setup + colleague after
      expect(byId.get("1005")?.context?.before?.id).toBe("5008");
      expect(byId.get("1005")?.context?.before?.authorId).toBe(byId.get("1005")?.authorId);
      expect(byId.get("1005")?.context?.after?.id).toBe("5009");

      // Standalone messages without nearby neighbors have no context
      expect(byId.get("1004")?.context).toBeUndefined();
      expect(byId.get("1009")?.context).toBeUndefined();
    }

    expect(topPictures?.kind).toBe("ranked-messages");
    if (topPictures?.kind === "ranked-messages") {
      expect(topPictures.items).toHaveLength(10);
      const picIds = new Set(topPictures.items.map((i) => i.message.id));
      expect(picIds.has("4001")).toBe(true);
      expect(picIds.has("4002")).toBe(true);
      expect(picIds.has("4003")).toBe(true);
      for (const entry of topPictures.items) {
        expect(entry.message.mediaType).toBe("picture");
        expect(entry.message.mediaItems.length).toBeGreaterThan(0);
        for (const item of entry.message.mediaItems) {
          expect(classifyMediaItem(item)).toBe("picture");
        }
      }
    }

    expect(topVideos?.kind).toBe("ranked-messages");
    if (topVideos?.kind === "ranked-messages") {
      expect(topVideos.items).toHaveLength(10);
      const vidIds = new Set(topVideos.items.map((i) => i.message.id));
      expect(vidIds.has("4001")).toBe(true);
      expect(vidIds.has("4002")).toBe(true);
      expect(vidIds.has("4003")).toBe(true);
      const soundVideoRe =
        /^https:\/\/(media\.w3\.org\/2010\/05\/(sintel|bunny)\/trailer\.mp4|vjs\.zencdn\.net\/v\/oceans\.mp4)$/;
      const topVideoSoundCount = topVideos.items
        .flatMap((entry) => entry.message.mediaItems)
        .filter((item) => soundVideoRe.test(item.url)).length;
      expect(topVideoSoundCount).toBeGreaterThanOrEqual(4);
      for (const entry of topVideos.items) {
        expect(entry.message.mediaType).toBe("video");
        expect(entry.message.mediaItems.length).toBeGreaterThan(0);
        for (const item of entry.message.mediaItems) {
          expect(classifyMediaItem(item)).toBe("video");
        }
      }
    }

    expect(topSenders?.kind).toBe("sender-spotlight");
    expect(topEmotes?.kind).toBe("emote-spotlight");

    if (topSenders?.kind === "sender-spotlight") {
      expect(topSenders.items.map((sender) => sender.authorName)).toEqual([
        "Alex",
        "Maya",
        "Sam",
        "Priya",
        "Jordan",
      ]);
      for (const sender of topSenders.items) {
        expect(sender.highlights.length).toBeGreaterThanOrEqual(1);
        expect(sender.highlights.length).toBeLessThanOrEqual(6);
      }
      const mixedHighlight = topSenders.items
        .flatMap((sender) => sender.highlights)
        .find((msg) => msg.id === "4001");
      expect(mixedHighlight).toBeDefined();
      expect(mixedHighlight?.mediaItems.some((item) => classifyMediaItem(item) === "picture")).toBe(
        true,
      );
      expect(mixedHighlight?.mediaItems.some((item) => classifyMediaItem(item) === "video")).toBe(
        true,
      );

      for (const msg of topSenders.items.flatMap((sender) => sender.highlights)) {
        if (msg.mediaItems.length > 0) {
          expect(msg.context).toBeUndefined();
        }
      }
      expect(
        topSenders.items
          .flatMap((sender) => sender.highlights)
          .some((msg) => msg.mediaItems.length === 0 && Boolean(msg.context)),
      ).toBe(true);
      expect(
        topSenders.items
          .flatMap((sender) => sender.highlights)
          .some((msg) => msg.mediaItems.length === 0 && msg.context === undefined),
      ).toBe(true);
    }

    if (topEmotes?.kind === "emote-spotlight") {
      expect(topEmotes.items).toHaveLength(5);
      expect(topEmotes.items.map((item) => item.rank)).toEqual([1, 2, 3, 4, 5]);
      expect(topEmotes.items.some((item) => Boolean(item.emojiId && item.localIconPath))).toBe(
        true,
      );
      expect(topEmotes.items.some((item) => !item.emojiId)).toBe(true);

      for (let i = 0; i < topEmotes.items.length; i += 1) {
        const emote = topEmotes.items[i]!;
        if (i > 0) {
          expect(emote.totalCount).toBeLessThanOrEqual(topEmotes.items[i - 1]!.totalCount);
        }
        expect(emote.highlights.length).toBeGreaterThanOrEqual(1);
        expect(emote.highlights.length).toBeLessThanOrEqual(6);

        let prevCount = Number.POSITIVE_INFINITY;
        for (const msg of emote.highlights) {
          const reaction = (msg.reactions ?? []).find(
            (r) => getReactionEmoteKey(r) === emote.emoteKey,
          );
          expect(reaction).toBeDefined();
          expect(reaction!.count).toBeLessThanOrEqual(prevCount);
          prevCount = reaction!.count;

          if (msg.mediaItems.length > 0) {
            expect(msg.context).toBeUndefined();
          }
        }
      }
      expect(
        topEmotes.items
          .flatMap((emote) => emote.highlights)
          .some((msg) => msg.mediaItems.length === 0 && Boolean(msg.context)),
      ).toBe(true);
    }
  });
});

describe("getDefaultSampleRewindYear", () => {
  it("returns the previous UTC calendar year", () => {
    expect(getDefaultSampleRewindYear(new Date("2027-01-02T00:00:00.000Z"))).toBe(2026);
    expect(getDefaultSampleRewindYear(new Date("2028-06-15T12:30:00.000Z"))).toBe(2027);
  });
});

describe("buildSampleRewindSnapshot", () => {
  it("builds a complete snapshot with sample metadata and custom emojis", () => {
    const snapshot = buildSampleRewindSnapshot({ year: 2026, timezone: "America/Los_Angeles" });

    expect(snapshot.channelName).toBe(SAMPLE_CHANNEL_NAME);
    expect(snapshot.year).toBe(2026);
    expect(snapshot.timezone).toBe("America/Los_Angeles");
    expect(snapshot.categories).toHaveLength(5);
    expect(snapshot.customEmojis?.["900000000000000001"]?.name).toBe("shipit");
    expect(snapshot.customEmojis?.["900000000000000002"]?.name).toBe("partyblob");
  });

  it("defaults to the previous UTC year and UTC timezone", () => {
    const snapshot = buildSampleRewindSnapshot();

    expect(snapshot.year).toBe(getDefaultSampleRewindYear());
    expect(snapshot.timezone).toBe("UTC");
  });
});
