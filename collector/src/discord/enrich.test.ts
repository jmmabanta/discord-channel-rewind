import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { RewindSnapshot } from "@rewind/core";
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
});
