import { describe, expect, it } from "vitest";
import { buildRewindSnapshot, classifyMediaItem, getReactionEmoteKey } from "@rewind/core";
import { createSampleMessages } from "./sample.js";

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
        expect(emote.highlights.length).toBeLessThanOrEqual(5);

        let prevCount = Number.POSITIVE_INFINITY;
        for (const msg of emote.highlights) {
          const reaction = (msg.reactions ?? []).find(
            (r) => getReactionEmoteKey(r) === emote.emoteKey,
          );
          expect(reaction).toBeDefined();
          expect(reaction!.count).toBeLessThanOrEqual(prevCount);
          prevCount = reaction!.count;
        }
      }
    }
  });
});
