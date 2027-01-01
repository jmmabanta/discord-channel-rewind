import { randomBytes } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { RewindMessage } from "@rewind/core";

export interface StreamCursor {
  status: "in-progress" | "complete";
  oldestFetchedId?: string;
  newestFetchedId?: string;
  fetchedCount: number;
}

export interface ThreadStreamCursor extends StreamCursor {
  id: string;
  name: string;
}

export interface ChannelCacheMeta {
  version: 1;
  channelId: string;
  guildId?: string;
  channelName: string;
  year: number;
  timezone: string;
  main: StreamCursor;
  threads: Record<string, ThreadStreamCursor>;
  updatedAt: string;
}

export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(tmpPath, filePath);
}

export async function getOrCreateRewindToken(
  cacheDir: string,
  channelId: string,
  year: number,
): Promise<string> {
  const tokensFile = path.join(cacheDir, "tokens.json");
  let map: Record<string, string> = {};
  try {
    const raw = await readFile(tokensFile, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      map = parsed as Record<string, string>;
    }
  } catch {
    // First run
  }

  const key = `${channelId}:${year}`;
  const existing = map[key];
  if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) {
    return existing;
  }

  const token = randomBytes(12).toString("base64url");
  map[key] = token;
  await writeJsonAtomic(tokensFile, map);
  return token;
}

export function getChannelCacheDir(cacheDir: string, channelId: string, year: number): string {
  return path.join(cacheDir, "channels", `${channelId}-${year}`);
}

export function getMainStreamPath(cacheChannelDir: string): string {
  return path.join(cacheChannelDir, "main.ndjson");
}

export function getThreadStreamPath(cacheChannelDir: string, threadId: string): string {
  return path.join(cacheChannelDir, "threads", `${threadId}.ndjson`);
}

export async function readCacheMeta(cacheChannelDir: string): Promise<ChannelCacheMeta | null> {
  try {
    const raw = await readFile(path.join(cacheChannelDir, "meta.json"), "utf8");
    const parsed = JSON.parse(raw) as ChannelCacheMeta;
    if (parsed && parsed.version === 1) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function writeCacheMeta(
  cacheChannelDir: string,
  meta: ChannelCacheMeta,
): Promise<void> {
  await writeJsonAtomic(path.join(cacheChannelDir, "meta.json"), {
    ...meta,
    updatedAt: new Date().toISOString(),
  });
}

export async function appendCachedMessages(
  streamFilePath: string,
  messages: readonly RewindMessage[],
): Promise<void> {
  if (messages.length === 0) {
    return;
  }
  await mkdir(path.dirname(streamFilePath), { recursive: true });
  const payload = `${messages.map((m) => JSON.stringify(m)).join("\n")}\n`;
  await appendFile(streamFilePath, payload, "utf8");
}

export async function resetCacheStreams(cacheChannelDir: string): Promise<void> {
  await rm(getMainStreamPath(cacheChannelDir), { force: true });
  await rm(path.join(cacheChannelDir, "threads"), { recursive: true, force: true });
  await rm(path.join(cacheChannelDir, "meta.json"), { force: true });
}

async function readNdjsonFile(filePath: string, byId: Map<string, RewindMessage>): Promise<void> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch {
    return;
  }
  const lines = raw.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const msg = JSON.parse(trimmed) as RewindMessage;
      if (msg && typeof msg.id === "string") {
        byId.set(msg.id, msg);
      }
    } catch {
      // Skip partial trailing line if a previous run was killed mid-write
    }
  }
}

export async function loadCachedMessages(
  cacheChannelDir: string,
  includeThreads: boolean,
  startMs: number,
  endMs: number,
): Promise<RewindMessage[]> {
  const byId = new Map<string, RewindMessage>();
  await readNdjsonFile(getMainStreamPath(cacheChannelDir), byId);

  if (includeThreads) {
    const threadsDir = path.join(cacheChannelDir, "threads");
    try {
      const entries = await readdir(threadsDir);
      for (const entry of entries) {
        if (entry.endsWith(".ndjson")) {
          await readNdjsonFile(path.join(threadsDir, entry), byId);
        }
      }
    } catch {
      // No threads directory
    }
  }

  const filtered: RewindMessage[] = [];
  for (const msg of byId.values()) {
    const ts = Date.parse(msg.timestamp);
    if (Number.isFinite(ts) && ts >= startMs && ts < endMs) {
      filtered.push(msg);
    }
  }
  return filtered;
}
