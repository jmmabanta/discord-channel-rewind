import { MessageType, type APIMessage } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { isEligibleDiscordMessage, normalizeDiscordMessage } from "./normalize.js";

function makeApiMessage(overrides: Partial<APIMessage> = {}): APIMessage {
  return {
    id: "123456789012345678",
    type: MessageType.Default,
    channel_id: "987654321098765432",
    author: {
      id: "111222333444555666",
      username: "alice",
      global_name: "Alice",
      discriminator: "0",
      avatar: "abc123",
    },
    content: "Hello world!",
    timestamp: "2026-04-10T12:00:00.000Z",
    edited_timestamp: null,
    tts: false,
    mention_everyone: false,
    mentions: [],
    mention_roles: [],
    attachments: [],
    embeds: [],
    pinned: false,
    ...overrides,
  };
}

describe("isEligibleDiscordMessage", () => {
  it("keeps human default and reply messages and excludes bots, webhooks, and system messages", () => {
    expect(isEligibleDiscordMessage(makeApiMessage({ type: MessageType.Default }))).toBe(true);
    expect(isEligibleDiscordMessage(makeApiMessage({ type: MessageType.Reply }))).toBe(true);
    expect(
      isEligibleDiscordMessage(makeApiMessage({ type: MessageType.ChannelPinnedMessage })),
    ).toBe(false);
    expect(isEligibleDiscordMessage(makeApiMessage({ webhook_id: "999" }))).toBe(false);
    expect(
      isEligibleDiscordMessage(
        makeApiMessage({
          author: {
            id: "1",
            username: "bot",
            global_name: null,
            discriminator: "0",
            avatar: null,
            bot: true,
          },
        }),
      ),
    ).toBe(false);
  });
});

describe("normalizeDiscordMessage", () => {
  it("classifies Tenor gifv embeds as picture and strips redundant bare Tenor URL caption", () => {
    const raw = makeApiMessage({
      content: "https://tenor.com/view/party-gif-12345",
      embeds: [
        {
          type: "gifv" as APIMessage["embeds"][number]["type"],
          url: "https://tenor.com/view/party-gif-12345",
          provider: { name: "Tenor" },
          video: { url: "https://media.tenor.com/abc/party.mp4", width: 498, height: 280 },
          thumbnail: { url: "https://media.tenor.com/abc/party.png", width: 498, height: 280 },
        },
      ],
    });

    const normalized = normalizeDiscordMessage(raw, "guild-1", "chan-1");
    expect(normalized.mediaType).toBe("picture");
    expect(normalized.content).toBe("");
    expect(normalized.mediaItems).toHaveLength(1);
    expect(normalized.mediaItems[0]?.kind).toBe("gifv");
    expect(normalized.mediaItems[0]?.url).toBe("https://media.tenor.com/abc/party.mp4");
  });

  it("classifies YouTube embeds as external-video in Top Videos and preserves custom emoji reactions", () => {
    const raw = makeApiMessage({
      content: "Check this out! https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      embeds: [
        {
          type: "video" as APIMessage["embeds"][number]["type"],
          url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          title: "Epic Clip",
          provider: { name: "YouTube" },
          thumbnail: { url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" },
          video: { url: "https://www.youtube.com/embed/dQw4w9WgXcQ" },
        },
      ],
      reactions: [
        {
          count: 5,
          count_details: { burst: 1, normal: 4 },
          me: false,
          me_burst: false,
          burst_colors: [],
          emoji: { id: "555666777888999000", name: "pog", animated: true },
        },
      ],
    });

    const normalized = normalizeDiscordMessage(raw, "guild-1", "thread-9");
    expect(normalized.channelId).toBe("thread-9");
    expect(normalized.jumpUrl).toBe(
      "https://discord.com/channels/guild-1/thread-9/123456789012345678",
    );
    expect(normalized.mediaType).toBe("video");
    expect(normalized.mediaItems[0]?.kind).toBe("external-video");
    expect(normalized.mediaItems[0]?.providerName).toBe("YouTube");
    expect(normalized.reactionCount).toBe(5);
    expect(normalized.reactions?.[0]).toEqual({
      emoji: ":pog:",
      count: 5,
      emojiId: "555666777888999000",
      animated: true,
    });
  });

  it("normalizes fixupx and vxreddit video embeds as external-video with inferred providers", () => {
    const raw = makeApiMessage({
      content: "https://fixupx.com/user/status/123456",
      embeds: [
        {
          type: "video" as APIMessage["embeds"][number]["type"],
          url: "https://fixupx.com/user/status/123456",
          video: { url: "https://video.twimg.com/clip.mp4" },
        },
        {
          type: "video" as APIMessage["embeds"][number]["type"],
          url: "https://vxreddit.com/r/gaming/comments/abc123/clip/",
          video: { url: "https://v.redd.it/xyz/DASH_720.mp4" },
        },
      ],
    });

    const normalized = normalizeDiscordMessage(raw, "guild-1", "chan-1");
    expect(normalized.mediaType).toBe("video");
    expect(normalized.mediaItems).toHaveLength(2);
    expect(normalized.mediaItems[0]).toMatchObject({
      kind: "external-video",
      providerName: "X / Twitter",
    });
    expect(normalized.mediaItems[1]).toMatchObject({
      kind: "external-video",
      providerName: "Reddit",
    });
  });

  it("extracts human reply references with media thumbnails and ignores bot/webhook replies", () => {
    const humanReply = makeApiMessage({
      id: "200",
      type: MessageType.Reply,
      content: "So true!",
      message_reference: { message_id: "100", channel_id: "chan-1", guild_id: "guild-1" },
      referenced_message: makeApiMessage({
        id: "100",
        channel_id: "chan-1",
        author: {
          id: "222",
          username: "bob",
          global_name: "Bob",
          discriminator: "0",
          avatar: "bobhash",
        },
        content: "Look at this sunset",
        attachments: [
          {
            id: "att-1",
            filename: "sunset.jpg",
            size: 1024,
            url: "https://cdn.discordapp.com/attachments/1/2/sunset.jpg",
            proxy_url: "https://media.discordapp.net/attachments/1/2/sunset.jpg",
            content_type: "image/jpeg",
          },
        ],
      }),
    });

    const normalizedHuman = normalizeDiscordMessage(humanReply, "guild-1", "chan-1");
    expect(normalizedHuman.replyTo).toEqual({
      status: "ok",
      id: "100",
      channelId: "chan-1",
      authorId: "222",
      authorName: "Bob",
      authorAvatarUrl: "https://cdn.discordapp.com/avatars/222/bobhash.png?size=128",
      content: "Look at this sunset",
      mediaKind: "image",
      thumbnailUrl: "https://cdn.discordapp.com/attachments/1/2/sunset.jpg",
      jumpUrl: "https://discord.com/channels/guild-1/chan-1/100",
    });

    const botReply = makeApiMessage({
      id: "201",
      type: MessageType.Reply,
      content: "good bot",
      message_reference: { message_id: "101", channel_id: "chan-1" },
      referenced_message: makeApiMessage({
        id: "101",
        author: {
          id: "333",
          username: "helperbot",
          global_name: null,
          discriminator: "0",
          avatar: null,
          bot: true,
        },
      }),
    });
    expect(normalizeDiscordMessage(botReply, "guild-1", "chan-1").replyTo).toBeNull();

    const deletedReply = makeApiMessage({
      id: "202",
      type: MessageType.Reply,
      content: "wait what?",
      message_reference: { message_id: "102", channel_id: "chan-1" },
      referenced_message: null,
    });
    expect(normalizeDiscordMessage(deletedReply, "guild-1", "chan-1").replyTo).toEqual({
      status: "deleted",
      id: "102",
      channelId: "chan-1",
    });

    const unavailableReply = makeApiMessage({
      id: "203",
      type: MessageType.Reply,
      content: "hmm",
      message_reference: { message_id: "103", channel_id: "chan-1" },
    });
    expect(normalizeDiscordMessage(unavailableReply, "guild-1", "chan-1").replyTo).toEqual({
      status: "unavailable",
      id: "103",
      channelId: "chan-1",
    });

    const defaultMsg = makeApiMessage({ id: "204", type: MessageType.Default });
    expect(normalizeDiscordMessage(defaultMsg, "guild-1", "chan-1").replyTo).toBeNull();
  });
});
