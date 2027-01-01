import { describe, expect, it } from "vitest";
import type { RewindContextMessage, RewindMessage } from "@rewind/core";
import {
  formatContextTimeDelta,
  getContextMediaBadgeLabel,
  resolveVisibleMessageContext,
} from "./MessageContext.js";

function makeContextMessage(overrides: Partial<RewindContextMessage> = {}): RewindContextMessage {
  return {
    id: "ctx-1",
    authorId: "u2",
    authorName: "Bob",
    content: "Surrounding line",
    timestamp: "2026-06-01T11:58:00.000Z",
    ...overrides,
  };
}

function makeMessage(overrides: Partial<RewindMessage> = {}): RewindMessage {
  return {
    id: "m1",
    authorId: "u1",
    authorName: "Alice",
    authorIsBot: false,
    content: "Main message",
    timestamp: "2026-06-01T12:00:00.000Z",
    reactionCount: 10,
    mediaType: "text",
    mediaItems: [],
    jumpUrl: "https://discord.com/channels/1/2/m1",
    ...overrides,
  };
}

describe("MessageContext helpers", () => {
  describe("formatContextTimeDelta", () => {
    const anchor = "2026-06-01T12:00:00.000Z";

    it("formats deltas under 60 seconds as <1m", () => {
      expect(formatContextTimeDelta("2026-06-01T11:59:30.000Z", anchor, "before")).toBe(
        "<1m before",
      );
      expect(formatContextTimeDelta("2026-06-01T12:00:45.000Z", anchor, "after")).toBe("<1m after");
      expect(formatContextTimeDelta(anchor, anchor, "before")).toBe("<1m before");
    });

    it("formats exact and rounded minute deltas", () => {
      expect(formatContextTimeDelta("2026-06-01T11:58:00.000Z", anchor, "before")).toBe(
        "2m before",
      );
      expect(formatContextTimeDelta("2026-06-01T12:01:00.000Z", anchor, "after")).toBe("1m after");
      expect(formatContextTimeDelta("2026-06-01T11:57:20.000Z", anchor, "before")).toBe(
        "3m before",
      );
      expect(formatContextTimeDelta("2026-06-01T12:01:29.000Z", anchor, "after")).toBe("1m after");
      expect(formatContextTimeDelta("2026-06-01T12:01:30.000Z", anchor, "after")).toBe("2m after");
    });

    it("clamps reversed timestamps to <1m in the requested direction", () => {
      expect(formatContextTimeDelta("2026-06-01T12:05:00.000Z", anchor, "before")).toBe(
        "<1m before",
      );
      expect(formatContextTimeDelta("2026-06-01T11:55:00.000Z", anchor, "after")).toBe("<1m after");
    });

    it("falls back to direction label when either timestamp is invalid", () => {
      expect(formatContextTimeDelta("not-a-date", anchor, "before")).toBe("before");
      expect(formatContextTimeDelta(anchor, "invalid", "after")).toBe("after");
      expect(formatContextTimeDelta("", "", "before")).toBe("before");
    });
  });

  describe("getContextMediaBadgeLabel", () => {
    it("maps each ReplyMediaKind to its display badge", () => {
      expect(getContextMediaBadgeLabel("image")).toBe("[Image]");
      expect(getContextMediaBadgeLabel("gif")).toBe("[GIF]");
      expect(getContextMediaBadgeLabel("video")).toBe("[Video]");
      expect(getContextMediaBadgeLabel("attachment")).toBe("[Attachment]");
    });
  });

  describe("resolveVisibleMessageContext", () => {
    it("returns both before and after for text-only messages without replyTo", () => {
      const before = makeContextMessage({ id: "b1", content: "Setup" });
      const after = makeContextMessage({
        id: "a1",
        content: "Punchline follow-up",
        timestamp: "2026-06-01T12:01:00.000Z",
      });
      const msg = makeMessage({ context: { before, after } });

      expect(resolveVisibleMessageContext(msg)).toEqual({ before, after });
    });

    it("suppresses before while keeping after when replyTo is present", () => {
      const before = makeContextMessage({ id: "b1", content: "Should be hidden" });
      const after = makeContextMessage({
        id: "a1",
        content: "Visible follow-up",
        timestamp: "2026-06-01T12:01:00.000Z",
      });
      const msg = makeMessage({
        replyTo: {
          status: "ok",
          authorName: "Carol",
          content: "Original replied message",
        },
        context: { before, after },
      });

      expect(resolveVisibleMessageContext(msg)).toEqual({ after });
    });

    it("returns empty object for picture and video messages", () => {
      const context = {
        before: makeContextMessage({ id: "b1" }),
        after: makeContextMessage({ id: "a1", timestamp: "2026-06-01T12:01:00.000Z" }),
      };

      expect(
        resolveVisibleMessageContext(
          makeMessage({
            mediaType: "picture",
            mediaItems: [{ url: "https://cdn.example/pic.png", contentType: "image/png" }],
            context,
          }),
        ),
      ).toEqual({});

      expect(
        resolveVisibleMessageContext(
          makeMessage({
            mediaType: "video",
            mediaItems: [{ url: "https://cdn.example/vid.mp4", contentType: "video/mp4" }],
            context,
          }),
        ),
      ).toEqual({});
    });

    it("returns empty object when context is missing", () => {
      expect(resolveVisibleMessageContext(makeMessage())).toEqual({});
    });
  });
});
