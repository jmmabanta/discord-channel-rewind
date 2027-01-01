import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { REST } from "@discordjs/rest";
import type { RewindSnapshot } from "@rewind/core";
import { MessageType, type APIMessage } from "discord-api-types/v10";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enrichAndDownloadWinningSnapshot } from "./enrich.js";

const tempDirs: string[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

function createMinimalSnapshot(): RewindSnapshot {
  return {
    version: 1,
    generatedAt: "2026-12-31T00:00:00.000Z",
    channelName: "general",
    year: 2026,
    timezone: "UTC",
    stats: {
      totalMessages: 2,
      uniqueSenders: 1,
      totalReactions: 1,
    },
    categories: [
      {
        id: "top-pictures",
        title: "Top 10 Pictures",
        description: "Top pictures",
        kind: "ranked-messages",
        items: [
          {
            rank: 1,
            message: {
              id: "1",
              channelId: "100",
              authorId: "u1",
              authorName: "Alice",
              authorAvatarUrl: "https://cdn.discordapp.com/avatars/u1/avatar.png",
              authorIsBot: false,
              content: "",
              timestamp: "2026-06-01T00:00:00.000Z",
              reactionCount: 1,
              reactions: [],
              mediaType: "picture",
              mediaItems: [
                {
                  url: "https://cdn.discordapp.com/attachments/1/2/pic.png",
                  kind: "image",
                },
                {
                  url: "https://example.com/landing-page",
                  kind: "image",
                },
              ],
              jumpUrl: "https://discord.com/channels/1/100/1",
            },
          },
        ],
      },
    ],
  };
}

describe("enrichAndDownloadWinningSnapshot", () => {
  it("updates assets in place, preserves directory inodes, prunes stale files, and rejects text/html", async () => {
    const snapshotDir = await mkdtemp(path.join(os.tmpdir(), "rewind-enrich-"));
    tempDirs.push(snapshotDir);

    const assetsDir = path.join(snapshotDir, "assets");
    const avatarsDir = path.join(assetsDir, "avatars");
    const mediaDir = path.join(assetsDir, "media");
    const thumbsDir = path.join(assetsDir, "thumbs");
    const emojisDir = path.join(assetsDir, "emojis");

    await mkdir(avatarsDir, { recursive: true });
    await mkdir(mediaDir, { recursive: true });
    await mkdir(thumbsDir, { recursive: true });
    await mkdir(emojisDir, { recursive: true });

    // Seed stale files in each subdir
    await writeFile(path.join(avatarsDir, "stale-avatar.png"), "old");
    await writeFile(path.join(mediaDir, "stale-media.jpg"), "old");
    await writeFile(path.join(thumbsDir, "stale-thumb.jpg"), "old");
    await writeFile(path.join(emojisDir, "stale-emoji.webp"), "old");

    const assetsStatBefore = await stat(assetsDir);
    const avatarsStatBefore = await stat(avatarsDir);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("avatar.png")) {
          return new Response(new Uint8Array([137, 80, 78, 71]), {
            status: 200,
            headers: { "content-type": "image/png" },
          });
        }
        if (url.includes("pic.png")) {
          return new Response(new Uint8Array([137, 80, 78, 71, 1, 2]), {
            status: 200,
            headers: { "content-type": "image/png" },
          });
        }
        if (url.includes("landing-page")) {
          return new Response("<html><body>Not an image</body></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return new Response("not found", { status: 404 });
      }),
    );

    const snapshot = createMinimalSnapshot();
    const warnings: string[] = [];

    await enrichAndDownloadWinningSnapshot(snapshot, {
      channelId: "100",
      token: "tok123",
      snapshotDir,
      mediaMaxBytes: 5 * 1024 * 1024,
      warnings,
    });

    // Directories must not have been deleted and recreated
    const assetsStatAfter = await stat(assetsDir);
    const avatarsStatAfter = await stat(avatarsDir);
    expect(assetsStatAfter.ino).toBe(assetsStatBefore.ino);
    expect(avatarsStatAfter.ino).toBe(avatarsStatBefore.ino);

    // Newly downloaded assets exist and stale files were pruned
    expect(await readdir(avatarsDir)).toEqual(["u1.png"]);
    expect(await readdir(thumbsDir)).toEqual([]);
    expect(await readdir(emojisDir)).toEqual([]);

    const mediaFiles = await readdir(mediaDir);
    expect(mediaFiles).toHaveLength(1);
    expect(mediaFiles[0]).toMatch(/\.png$/);

    // Snapshot paths updated for valid image, omitted for text/html response
    const cat = snapshot.categories[0];
    expect(cat?.kind).toBe("ranked-messages");
    if (cat?.kind === "ranked-messages") {
      const msg = cat.items[0]!.message;
      expect(msg.authorAvatarUrl).toBe("./data/rewinds/tok123/assets/avatars/u1.png");
      expect(msg.mediaItems[0]?.localPath).toMatch(
        /^\.\/data\/rewinds\/tok123\/assets\/media\/[a-f0-9]+\.png$/,
      );
      expect(msg.mediaItems[1]?.localPath).toBeUndefined();
    }
  });

  it("backfills replyTo for legacy cached winning messages via REST and downloads reply avatar & thumbnail", async () => {
    const snapshotDir = await mkdtemp(path.join(os.tmpdir(), "rewind-enrich-reply-"));
    tempDirs.push(snapshotDir);

    const freshReplyMsg: APIMessage = {
      id: "1",
      type: MessageType.Reply,
      channel_id: "100",
      author: {
        id: "u1",
        username: "alice",
        global_name: "Alice",
        discriminator: "0",
        avatar: "a1",
      },
      content: "Great shot!",
      timestamp: "2026-06-01T00:00:00.000Z",
      edited_timestamp: null,
      tts: false,
      mention_everyone: false,
      mentions: [],
      mention_roles: [],
      attachments: [],
      embeds: [],
      pinned: false,
      message_reference: { message_id: "90", channel_id: "100", guild_id: "g1" },
      referenced_message: {
        id: "90",
        type: MessageType.Default,
        channel_id: "100",
        author: {
          id: "u2",
          username: "bob",
          global_name: "Bob",
          discriminator: "0",
          avatar: "b2",
        },
        content: "Check <@333444555666777888> <:wave:777888999000111222>",
        timestamp: "2026-05-31T23:00:00.000Z",
        edited_timestamp: null,
        tts: false,
        mention_everyone: false,
        mentions: [],
        mention_roles: [],
        attachments: [
          {
            id: "att-90",
            filename: "reply-pic.png",
            size: 512,
            url: "https://cdn.discordapp.com/attachments/1/90/reply-pic.png",
            proxy_url: "https://media.discordapp.net/attachments/1/90/reply-pic.png",
            content_type: "image/png",
          },
        ],
        embeds: [],
        pinned: false,
      },
    };

    const mockRest = {
      get: vi.fn(async (route: string) => {
        if (route === "/channels/100/messages/1") {
          return freshReplyMsg;
        }
        if (route === "/guilds/g1/members/u2") {
          return { nick: "Bobby", user: { id: "u2", username: "bob", avatar: "b2" } };
        }
        if (route === "/guilds/g1/members/333444555666777888") {
          return {
            nick: "Charlie",
            user: { id: "333444555666777888", username: "charlie" },
          };
        }
        if (route === "/guilds/g1/members/u1") {
          return { nick: "AliceNick", user: { id: "u1", username: "alice", avatar: "a1" } };
        }
        throw new Error(`Unexpected route: ${route}`);
      }),
    } as unknown as REST;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      }),
    );

    const snapshot = createMinimalSnapshot();
    const warnings: string[] = [];

    await enrichAndDownloadWinningSnapshot(snapshot, {
      rest: mockRest,
      guildId: "g1",
      channelId: "100",
      token: "tok123",
      snapshotDir,
      mediaMaxBytes: 5 * 1024 * 1024,
      warnings,
    });

    const cat = snapshot.categories[0];
    expect(cat?.kind).toBe("ranked-messages");
    if (cat?.kind === "ranked-messages") {
      const msg = cat.items[0]!.message;
      expect(msg.replyTo).toMatchObject({
        status: "ok",
        id: "90",
        authorId: "u2",
        authorName: "Bobby",
        authorAvatarUrl: "./data/rewinds/tok123/assets/avatars/u2.png",
        mediaKind: "image",
      });
      expect(msg.replyTo?.thumbnailLocalPath).toMatch(
        /^\.\/data\/rewinds\/tok123\/assets\/thumbs\/[a-f0-9]+\.png$/,
      );
    }
    expect(snapshot.resolvedMentions?.users["333444555666777888"]).toBe("Charlie");
    expect(snapshot.customEmojis?.["777888999000111222"]?.localPath).toBe(
      "./data/rewinds/tok123/assets/emojis/777888999000111222.png",
    );
  });

  it("downloads custom emojis and highlight message assets for emote-spotlight categories", async () => {
    const snapshotDir = await mkdtemp(path.join(os.tmpdir(), "rewind-enrich-emotes-"));
    tempDirs.push(snapshotDir);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      }),
    );

    const snapshot: RewindSnapshot = {
      version: 1,
      generatedAt: "2026-12-31T00:00:00.000Z",
      channelName: "general",
      year: 2026,
      timezone: "UTC",
      stats: {
        totalMessages: 1,
        uniqueSenders: 1,
        totalReactions: 12,
      },
      categories: [
        {
          id: "top-emotes",
          title: "Top 5 Emotes",
          description: "Top emotes",
          kind: "emote-spotlight",
          items: [
            {
              rank: 1,
              emoteKey: "custom:555666777888999000",
              emoji: ":shipit:",
              emojiId: "555666777888999000",
              animated: false,
              totalCount: 12,
              messageCount: 1,
              highlights: [
                {
                  id: "m1",
                  channelId: "100",
                  authorId: "u1",
                  authorName: "Alice",
                  authorAvatarUrl: "https://cdn.discordapp.com/avatars/u1/avatar.png",
                  authorIsBot: false,
                  content: "Shipped!",
                  timestamp: "2026-06-01T00:00:00.000Z",
                  reactionCount: 12,
                  reactions: [
                    {
                      emoji: ":shipit:",
                      count: 12,
                      emojiId: "555666777888999000",
                      animated: false,
                    },
                  ],
                  mediaType: "text",
                  mediaItems: [],
                  jumpUrl: "https://discord.com/channels/1/100/m1",
                },
              ],
            },
          ],
        },
      ],
    };

    await enrichAndDownloadWinningSnapshot(snapshot, {
      channelId: "100",
      token: "tok123",
      snapshotDir,
      mediaMaxBytes: 5 * 1024 * 1024,
      warnings: [],
    });

    const cat = snapshot.categories[0];
    expect(cat?.kind).toBe("emote-spotlight");
    if (cat?.kind === "emote-spotlight") {
      const emote = cat.items[0]!;
      expect(emote.localIconPath).toBe(
        "./data/rewinds/tok123/assets/emojis/555666777888999000.png",
      );
      expect(emote.highlights[0]?.authorAvatarUrl).toBe(
        "./data/rewinds/tok123/assets/avatars/u1.png",
      );
      expect(emote.highlights[0]?.reactions?.[0]?.localIconPath).toBe(
        "./data/rewinds/tok123/assets/emojis/555666777888999000.png",
      );
    }

    expect(snapshot.customEmojis?.["555666777888999000"]?.localPath).toBe(
      "./data/rewinds/tok123/assets/emojis/555666777888999000.png",
    );
    expect(await readdir(path.join(snapshotDir, "assets", "emojis"))).toEqual([
      "555666777888999000.png",
    ]);
  });

  it("resolves guild nicknames, local avatars, inline mentions, and custom emojis for context messages", async () => {
    const snapshotDir = await mkdtemp(path.join(os.tmpdir(), "rewind-enrich-context-"));
    tempDirs.push(snapshotDir);

    const mockRest = {
      get: vi.fn(async (route: string) => {
        if (route === "/guilds/g1/members/u1") {
          return { nick: "AliceNick", user: { id: "u1", username: "alice", avatar: "a1" } };
        }
        if (route === "/guilds/g1/members/u2") {
          return { nick: "Bobby", user: { id: "u2", username: "bob", avatar: "b2" } };
        }
        if (route === "/guilds/g1/members/u3") {
          return { nick: "CaraNick", user: { id: "u3", username: "cara", avatar: "c3" } };
        }
        if (route === "/guilds/g1/members/444555666777888999") {
          return {
            nick: "DanNick",
            user: { id: "444555666777888999", username: "dan" },
          };
        }
        throw new Error(`Unexpected route: ${route}`);
      }),
    } as unknown as REST;

    const fetchedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        fetchedUrls.push(String(input));
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      }),
    );

    const snapshot: RewindSnapshot = {
      version: 1,
      generatedAt: "2026-12-31T00:00:00.000Z",
      channelName: "general",
      year: 2026,
      timezone: "UTC",
      stats: { totalMessages: 3, uniqueSenders: 3, totalReactions: 10 },
      categories: [
        {
          id: "top-messages",
          title: "Top 10 Messages",
          description: "Top text messages",
          kind: "ranked-messages",
          items: [
            {
              rank: 1,
              message: {
                id: "m2",
                channelId: "100",
                authorId: "u1",
                authorName: "Alice",
                authorAvatarUrl: "https://cdn.discordapp.com/avatars/u1/a1.png",
                authorIsBot: false,
                content: "We shipped!",
                timestamp: "2026-06-01T12:02:00.000Z",
                reactionCount: 10,
                reactions: [],
                mediaType: "text",
                mediaItems: [],
                jumpUrl: "https://discord.com/channels/1/100/m2",
                replyTo: null,
                context: {
                  before: {
                    id: "m1",
                    authorId: "u2",
                    authorName: "Bob",
                    authorAvatarUrl: "https://cdn.discordapp.com/avatars/u2/b2.png",
                    content: "Hey <@444555666777888999>, ready?",
                    timestamp: "2026-06-01T12:00:00.000Z",
                    mediaKind: "image",
                  },
                  after: {
                    id: "m3",
                    authorId: "u3",
                    authorName: "Cara",
                    authorAvatarUrl: "https://cdn.discordapp.com/avatars/u3/c3.png",
                    content: "Nice <:cheer:888999000111222333>",
                    timestamp: "2026-06-01T12:05:00.000Z",
                  },
                },
              },
            },
          ],
        },
      ],
    };

    await enrichAndDownloadWinningSnapshot(snapshot, {
      rest: mockRest,
      guildId: "g1",
      channelId: "100",
      token: "tok123",
      snapshotDir,
      mediaMaxBytes: 5 * 1024 * 1024,
      warnings: [],
    });

    const cat = snapshot.categories[0];
    expect(cat?.kind).toBe("ranked-messages");
    if (cat?.kind === "ranked-messages") {
      const msg = cat.items[0]!.message;
      expect(msg.context?.before).toMatchObject({
        id: "m1",
        authorId: "u2",
        authorName: "Bobby",
        authorAvatarUrl: "./data/rewinds/tok123/assets/avatars/u2.png",
        mediaKind: "image",
      });
      expect(msg.context?.after).toMatchObject({
        id: "m3",
        authorId: "u3",
        authorName: "CaraNick",
        authorAvatarUrl: "./data/rewinds/tok123/assets/avatars/u3.png",
      });
    }

    expect(snapshot.resolvedMentions?.users["444555666777888999"]).toBe("DanNick");
    expect(snapshot.customEmojis?.["888999000111222333"]?.localPath).toBe(
      "./data/rewinds/tok123/assets/emojis/888999000111222333.png",
    );
    expect((await readdir(path.join(snapshotDir, "assets"))).sort()).toEqual(["avatars", "emojis"]);
    expect(fetchedUrls.some((url) => url.includes("/avatars/u2/"))).toBe(true);
    expect(fetchedUrls.some((url) => url.includes("/avatars/u3/"))).toBe(true);
    expect(fetchedUrls.some((url) => url.includes("/emojis/888999000111222333"))).toBe(true);
  });

  it("clears context.before when legacy replyTo backfill populates a non-null reply", async () => {
    const snapshotDir = await mkdtemp(path.join(os.tmpdir(), "rewind-enrich-reply-ctx-"));
    tempDirs.push(snapshotDir);

    const makeFreshReply = (id: string, refId: string): APIMessage => ({
      id,
      type: MessageType.Reply,
      channel_id: "100",
      author: { id: "u1", username: "alice", global_name: "Alice", discriminator: "0" },
      content: "Replying!",
      timestamp: "2026-06-01T12:02:00.000Z",
      edited_timestamp: null,
      tts: false,
      mention_everyone: false,
      mentions: [],
      mention_roles: [],
      attachments: [],
      embeds: [],
      pinned: false,
      message_reference: { message_id: refId, channel_id: "100", guild_id: "g1" },
      referenced_message: {
        id: refId,
        type: MessageType.Default,
        channel_id: "100",
        author: { id: "u2", username: "bob", global_name: "Bob", discriminator: "0", avatar: "b2" },
        content: "Original post",
        timestamp: "2026-06-01T11:00:00.000Z",
        edited_timestamp: null,
        tts: false,
        mention_everyone: false,
        mentions: [],
        mention_roles: [],
        attachments: [],
        embeds: [],
        pinned: false,
      },
    });

    const mockRest = {
      get: vi.fn(async (route: string) => {
        if (route === "/channels/100/messages/m-both") return makeFreshReply("m-both", "r1");
        if (route === "/channels/100/messages/m-before-only") {
          return makeFreshReply("m-before-only", "r2");
        }
        if (route.startsWith("/guilds/g1/members/")) {
          const err = Object.assign(new Error("not found"), { status: 404 });
          throw err;
        }
        throw new Error(`Unexpected route: ${route}`);
      }),
    } as unknown as REST;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not found", { status: 404 })),
    );

    const snapshot: RewindSnapshot = {
      version: 1,
      generatedAt: "2026-12-31T00:00:00.000Z",
      channelName: "general",
      year: 2026,
      timezone: "UTC",
      stats: { totalMessages: 2, uniqueSenders: 2, totalReactions: 20 },
      categories: [
        {
          id: "top-messages",
          title: "Top 10 Messages",
          description: "Top text messages",
          kind: "ranked-messages",
          items: [
            {
              rank: 1,
              message: {
                id: "m-both",
                channelId: "100",
                authorId: "u1",
                authorName: "Alice",
                authorIsBot: false,
                content: "Replying!",
                timestamp: "2026-06-01T12:02:00.000Z",
                reactionCount: 10,
                reactions: [],
                mediaType: "text",
                mediaItems: [],
                jumpUrl: "https://discord.com/channels/1/100/m-both",
                context: {
                  before: {
                    id: "b1",
                    authorId: "u2",
                    authorName: "Bob",
                    content: "Should be cleared",
                    timestamp: "2026-06-01T12:00:00.000Z",
                  },
                  after: {
                    id: "a1",
                    authorId: "u3",
                    authorName: "Cara",
                    content: "Should remain",
                    timestamp: "2026-06-01T12:04:00.000Z",
                  },
                },
              },
            },
            {
              rank: 2,
              message: {
                id: "m-before-only",
                channelId: "100",
                authorId: "u1",
                authorName: "Alice",
                authorIsBot: false,
                content: "Replying again!",
                timestamp: "2026-06-01T13:02:00.000Z",
                reactionCount: 9,
                reactions: [],
                mediaType: "text",
                mediaItems: [],
                jumpUrl: "https://discord.com/channels/1/100/m-before-only",
                context: {
                  before: {
                    id: "b2",
                    authorId: "u2",
                    authorName: "Bob",
                    content: "Only before context",
                    timestamp: "2026-06-01T13:00:00.000Z",
                  },
                },
              },
            },
          ],
        },
      ],
    };

    await enrichAndDownloadWinningSnapshot(snapshot, {
      rest: mockRest,
      guildId: "g1",
      channelId: "100",
      token: "tok123",
      snapshotDir,
      mediaMaxBytes: 5 * 1024 * 1024,
      warnings: [],
    });

    const cat = snapshot.categories[0];
    expect(cat?.kind).toBe("ranked-messages");
    if (cat?.kind === "ranked-messages") {
      const bothMsg = cat.items[0]!.message;
      expect(bothMsg.replyTo?.status).toBe("ok");
      expect(bothMsg.context?.before).toBeUndefined();
      expect(bothMsg.context?.after).toMatchObject({ id: "a1", content: "Should remain" });

      const beforeOnlyMsg = cat.items[1]!.message;
      expect(beforeOnlyMsg.replyTo?.status).toBe("ok");
      expect(beforeOnlyMsg.context).toBeUndefined();
    }
  });
});
