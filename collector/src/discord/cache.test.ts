import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { RewindMessage } from "@rewind/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  appendCachedMessages,
  getChannelCacheDir,
  getMainStreamPath,
  getOrCreateRewindToken,
  getThreadStreamPath,
  loadCachedMessages,
} from "./cache.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "rewind-cache-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

function makeMsg(id: string, timestamp: string, reactionCount = 1): RewindMessage {
  return {
    id,
    channelId: "ch1",
    authorId: "u1",
    authorName: "Alice",
    authorIsBot: false,
    content: `msg ${id}`,
    timestamp,
    reactionCount,
    mediaType: "text",
    mediaItems: [],
    jumpUrl: `https://discord.com/channels/g1/ch1/${id}`,
  };
}

describe("cache persistence", () => {
  it("persists stable unlisted tokens per channel and year", async () => {
    const cacheDir = await makeTempDir();
    const token1 = await getOrCreateRewindToken(cacheDir, "123", 2026);
    const token2 = await getOrCreateRewindToken(cacheDir, "123", 2026);
    const otherYear = await getOrCreateRewindToken(cacheDir, "123", 2025);

    expect(token1).toBe(token2);
    expect(token1).not.toBe(otherYear);
    expect(token1).toMatch(/^[A-Za-z0-9_-]{12,32}$/);
  });

  it("appends NDJSON streams, deduplicates latest records, and filters by window & threads", async () => {
    const cacheDir = await makeTempDir();
    const channelDir = getChannelCacheDir(cacheDir, "ch1", 2026);

    await appendCachedMessages(getMainStreamPath(channelDir), [
      makeMsg("1", "2026-03-01T00:00:00.000Z", 2),
      makeMsg("2", "2025-12-31T23:59:59.000Z", 99),
    ]);
    // Updated reaction count for message 1
    await appendCachedMessages(getMainStreamPath(channelDir), [
      makeMsg("1", "2026-03-01T00:00:00.000Z", 7),
    ]);
    await appendCachedMessages(getThreadStreamPath(channelDir, "th1"), [
      makeMsg("3", "2026-06-01T00:00:00.000Z", 4),
    ]);

    const startMs = Date.UTC(2026, 0, 1);
    const endMs = Date.UTC(2027, 0, 1);

    const withThreads = await loadCachedMessages(channelDir, true, startMs, endMs);
    expect(withThreads.map((m) => m.id).sort()).toEqual(["1", "3"]);
    expect(withThreads.find((m) => m.id === "1")?.reactionCount).toBe(7);

    const withoutThreads = await loadCachedMessages(channelDir, false, startMs, endMs);
    expect(withoutThreads.map((m) => m.id)).toEqual(["1"]);
  });
});
