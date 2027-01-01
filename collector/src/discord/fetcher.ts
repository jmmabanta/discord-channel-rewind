import { REST } from "@discordjs/rest";
import {
  Routes,
  type APIChannel,
  type APIMessage,
  type APIUser,
  type RESTGetAPIChannelThreadsArchivedPublicResult,
  type RESTGetAPIGuildThreadsResult,
} from "discord-api-types/v10";
import {
  appendCachedMessages,
  getMainStreamPath,
  getThreadStreamPath,
  readCacheMeta,
  resetCacheStreams,
  writeCacheMeta,
  type ChannelCacheMeta,
  type StreamCursor,
} from "./cache.js";
import { isEligibleDiscordMessage, normalizeDiscordMessage } from "./normalize.js";
import { getYearWindowUtcMs, snowflakeToTimestamp } from "./snowflake.js";

export interface CollectionProgress {
  phase: "channel" | "threads" | "ranking" | "enriching" | "writing";
  fetchedMessages: number;
  pages: number;
  threadsDone: number;
  threadsTotal: number;
  currentThreadName?: string;
}

export interface BotPreflightReport {
  ok: boolean;
  botTag: string;
  channelId: string;
  channelName?: string;
  guildId?: string;
  canReadHistory: boolean;
  messageContentIntentWarning: boolean;
  publicThreadsOk?: boolean;
  privateThreadsOk?: boolean;
  warnings: string[];
  errors: string[];
}

export function createDiscordRestClient(token: string): REST {
  return new REST({ version: "10" }).setToken(token);
}

function getHttpStatus(err: unknown): number | undefined {
  if (err && typeof err === "object" && "status" in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number") {
      return status;
    }
  }
  return undefined;
}

export async function withTransientRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const status = getHttpStatus(err);
      if (status !== undefined && status >= 400 && status < 500 && status !== 429) {
        throw err;
      }
      if (attempt < maxAttempts) {
        const delayMs = 500 * 2 ** (attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastErr;
}

export async function verifyBotAccess(options: {
  discordBotToken: string;
  discordChannelId: string;
  includeThreads: boolean;
}): Promise<BotPreflightReport> {
  const rest = createDiscordRestClient(options.discordBotToken);
  const warnings: string[] = [];
  const errors: string[] = [];
  let botTag = "unknown";
  let channelName: string | undefined;
  let guildId: string | undefined;
  let canReadHistory = false;
  let messageContentIntentWarning = false;
  let publicThreadsOk: boolean | undefined;
  let privateThreadsOk: boolean | undefined;

  try {
    const me = (await withTransientRetry(() => rest.get(Routes.user("@me")))) as APIUser;
    botTag =
      me.discriminator && me.discriminator !== "0"
        ? `${me.username}#${me.discriminator}`
        : me.username;
  } catch (err) {
    errors.push(
      `Invalid DISCORD_BOT_TOKEN or network error while authenticating: ${err instanceof Error ? err.message : String(err)}`,
    );
    return {
      ok: false,
      botTag,
      channelId: options.discordChannelId,
      canReadHistory,
      messageContentIntentWarning,
      warnings,
      errors,
    };
  }

  try {
    const channel = (await withTransientRetry(() =>
      rest.get(Routes.channel(options.discordChannelId)),
    )) as APIChannel;
    channelName =
      "name" in channel && typeof channel.name === "string"
        ? channel.name
        : options.discordChannelId;
    guildId =
      "guild_id" in channel && typeof channel.guild_id === "string" ? channel.guild_id : undefined;
  } catch (err) {
    errors.push(
      `Cannot access channel ${options.discordChannelId} (check DISCORD_CHANNEL_ID and Bot "View Channels" permission): ${err instanceof Error ? err.message : String(err)}`,
    );
    return {
      ok: false,
      botTag,
      channelId: options.discordChannelId,
      canReadHistory,
      messageContentIntentWarning,
      warnings,
      errors,
    };
  }

  try {
    const sample = (await withTransientRetry(() =>
      rest.get(Routes.channelMessages(options.discordChannelId), {
        query: new URLSearchParams({ limit: "10" }),
      }),
    )) as APIMessage[];
    canReadHistory = true;

    const humanMsgs = sample.filter(isEligibleDiscordMessage);
    if (humanMsgs.length > 0) {
      const anyPopulated = humanMsgs.some(
        (m) =>
          (m.content?.trim().length ?? 0) > 0 ||
          (m.attachments?.length ?? 0) > 0 ||
          (m.embeds?.length ?? 0) > 0,
      );
      if (!anyPopulated) {
        messageContentIntentWarning = true;
        warnings.push(
          'All recent human messages returned empty content/attachments/embeds. Enable "Message Content Intent" in the Discord Developer Portal -> Bot -> Privileged Gateway Intents.',
        );
      }
    } else {
      warnings.push(
        "No recent human messages were found in the last 10 messages to verify Message Content Intent.",
      );
    }
  } catch (err) {
    errors.push(
      `Cannot read message history in #${channelName ?? options.discordChannelId} (grant "Read Message History" permission): ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (options.includeThreads && canReadHistory) {
    try {
      await withTransientRetry(() =>
        rest.get(Routes.channelThreads(options.discordChannelId, "public"), {
          query: new URLSearchParams({ limit: "1" }),
        }),
      );
      publicThreadsOk = true;
    } catch (err) {
      publicThreadsOk = false;
      warnings.push(
        `Could not list public archived threads: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    try {
      await withTransientRetry(() =>
        rest.get(Routes.channelThreads(options.discordChannelId, "private"), {
          query: new URLSearchParams({ limit: "1" }),
        }),
      );
      privateThreadsOk = true;
    } catch {
      privateThreadsOk = false;
      warnings.push(
        "Private archived threads are not accessible (requires Manage Threads); they will be skipped gracefully.",
      );
    }
  }

  return {
    ok: errors.length === 0,
    botTag,
    channelId: options.discordChannelId,
    channelName,
    guildId,
    canReadHistory,
    messageContentIntentWarning,
    publicThreadsOk,
    privateThreadsOk,
    warnings,
    errors,
  };
}

interface DiscoveredThread {
  id: string;
  name: string;
}

async function discoverChannelThreads(
  rest: REST,
  guildId: string,
  channelId: string,
  startMs: number,
  warnings: string[],
): Promise<DiscoveredThread[]> {
  const byId = new Map<string, DiscoveredThread>();

  // 1. Active guild threads
  try {
    const active = (await withTransientRetry(() =>
      rest.get(Routes.guildActiveThreads(guildId)),
    )) as RESTGetAPIGuildThreadsResult;
    for (const thread of active.threads ?? []) {
      const threadId = thread.id;
      const parentId = "parent_id" in thread ? thread.parent_id : undefined;
      const threadName =
        "name" in thread && typeof thread.name === "string" ? thread.name : threadId;
      if (parentId === channelId) {
        byId.set(threadId, {
          id: threadId,
          name: threadName,
        });
      }
    }
  } catch (err) {
    warnings.push(
      `Could not list active guild threads: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // 2. Public archived threads
  const fetchArchived = async (type: "public" | "private"): Promise<void> => {
    let beforeIso: string | undefined;
    for (let page = 0; page < 50; page += 1) {
      const query = new URLSearchParams({ limit: "100" });
      if (beforeIso) {
        query.set("before", beforeIso);
      }
      const res = (await withTransientRetry(() =>
        rest.get(Routes.channelThreads(channelId, type), { query }),
      )) as RESTGetAPIChannelThreadsArchivedPublicResult;

      const threads = res.threads ?? [];
      if (threads.length === 0) {
        break;
      }

      let oldestArchiveMs = Number.POSITIVE_INFINITY;
      for (const thread of threads) {
        byId.set(thread.id, {
          id: thread.id,
          name: "name" in thread && typeof thread.name === "string" ? thread.name : thread.id,
        });
        const archiveTs =
          "thread_metadata" in thread && thread.thread_metadata?.archive_timestamp
            ? Date.parse(thread.thread_metadata.archive_timestamp)
            : Number.NaN;
        if (Number.isFinite(archiveTs) && archiveTs < oldestArchiveMs) {
          oldestArchiveMs = archiveTs;
        }
      }

      if (!res.has_more || oldestArchiveMs < startMs) {
        break;
      }
      const lastThread = threads[threads.length - 1];
      const nextBefore =
        lastThread && "thread_metadata" in lastThread
          ? lastThread.thread_metadata?.archive_timestamp
          : undefined;
      if (!nextBefore || nextBefore === beforeIso) {
        break;
      }
      beforeIso = nextBefore;
    }
  };

  try {
    await fetchArchived("public");
  } catch (err) {
    warnings.push(
      `Could not list public archived threads: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  try {
    await fetchArchived("private");
  } catch (err) {
    const status = getHttpStatus(err);
    if (status === 403 || status === 401) {
      warnings.push("Skipped private archived threads (Bot lacks Manage Threads permission).");
    } else {
      warnings.push(
        `Could not list private archived threads: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return Array.from(byId.values());
}

function updateCursorBounds(cursor: StreamCursor, batch: readonly APIMessage[]): void {
  for (const msg of batch) {
    const msgIdBig = BigInt(msg.id);
    if (!cursor.oldestFetchedId || msgIdBig < BigInt(cursor.oldestFetchedId)) {
      cursor.oldestFetchedId = msg.id;
    }
    if (!cursor.newestFetchedId || msgIdBig > BigInt(cursor.newestFetchedId)) {
      cursor.newestFetchedId = msg.id;
    }
  }
}

async function paginateStream(options: {
  rest: REST;
  guildId: string | undefined;
  streamChannelId: string;
  streamFilePath: string;
  cursor: StreamCursor;
  startMs: number;
  endMs: number;
  startSnowflake: string;
  endSnowflake: string;
  refresh: boolean;
  onPage: (addedCount: number) => Promise<void>;
}): Promise<void> {
  const {
    rest,
    guildId,
    streamChannelId,
    streamFilePath,
    cursor,
    startMs,
    endMs,
    startSnowflake,
    endSnowflake,
    refresh,
    onPage,
  } = options;

  // Mode 1: Initial / Resumable backward pagination
  if (cursor.status !== "complete" || refresh) {
    let before = cursor.oldestFetchedId ?? endSnowflake;
    while (true) {
      const batch = (await withTransientRetry(() =>
        rest.get(Routes.channelMessages(streamChannelId), {
          query: new URLSearchParams({ limit: "100", before }),
        }),
      )) as APIMessage[];

      if (batch.length === 0) {
        cursor.status = "complete";
        await onPage(0);
        break;
      }

      const inWindow = batch.filter((msg) => {
        const ts = Date.parse(msg.timestamp);
        return Number.isFinite(ts) && ts >= startMs && ts < endMs;
      });
      const eligible = inWindow
        .filter(isEligibleDiscordMessage)
        .map((raw) => normalizeDiscordMessage(raw, guildId, streamChannelId));

      await appendCachedMessages(streamFilePath, eligible);
      updateCursorBounds(cursor, batch);
      cursor.fetchedCount += eligible.length;

      const oldestInBatch = batch[batch.length - 1]!;
      const crossedStart = snowflakeToTimestamp(oldestInBatch.id) < startMs;
      if (batch.length < 100 || crossedStart) {
        cursor.status = "complete";
        await onPage(eligible.length);
        break;
      }

      await onPage(eligible.length);
      before = oldestInBatch.id;
    }
    return;
  }

  // Mode 2: Incremental forward top-up when already complete
  let after = cursor.newestFetchedId ?? startSnowflake;
  while (true) {
    const batch = (await withTransientRetry(() =>
      rest.get(Routes.channelMessages(streamChannelId), {
        query: new URLSearchParams({ limit: "100", after }),
      }),
    )) as APIMessage[];

    if (batch.length === 0) {
      break;
    }

    const inWindow = batch.filter((msg) => {
      const ts = Date.parse(msg.timestamp);
      return Number.isFinite(ts) && ts >= startMs && ts < endMs;
    });
    const eligible = inWindow
      .filter(isEligibleDiscordMessage)
      .map((raw) => normalizeDiscordMessage(raw, guildId, streamChannelId));

    await appendCachedMessages(streamFilePath, eligible);
    updateCursorBounds(cursor, batch);
    cursor.fetchedCount += eligible.length;

    // Discord returns `after` results newest-first; highest ID is index 0
    const newestInBatch = batch.reduce((max, msg) => (BigInt(msg.id) > BigInt(max.id) ? msg : max));
    const crossedEnd = snowflakeToTimestamp(newestInBatch.id) >= endMs;
    await onPage(eligible.length);

    if (batch.length < 100 || crossedEnd) {
      break;
    }
    after = newestInBatch.id;
  }
}

export async function fetchAndCacheChannelYear(options: {
  rest: REST;
  channelId: string;
  year: number;
  timezone: string;
  includeThreads: boolean;
  refresh: boolean;
  cacheChannelDir: string;
  onProgress?: (progress: CollectionProgress) => void;
}): Promise<{ meta: ChannelCacheMeta; warnings: string[] }> {
  const { rest, channelId, year, timezone, includeThreads, refresh, cacheChannelDir, onProgress } =
    options;
  const warnings: string[] = [];

  const channel = (await withTransientRetry(() =>
    rest.get(Routes.channel(channelId)),
  )) as APIChannel;
  const channelName =
    "name" in channel && typeof channel.name === "string" ? channel.name : channelId;
  const guildId =
    "guild_id" in channel && typeof channel.guild_id === "string" ? channel.guild_id : undefined;

  const { startMs, endMs, startSnowflake, endSnowflake } = getYearWindowUtcMs(year, timezone);

  if (refresh) {
    await resetCacheStreams(cacheChannelDir);
  }

  let meta = await readCacheMeta(cacheChannelDir);
  if (!meta || meta.timezone !== timezone) {
    if (meta && meta.timezone !== timezone) {
      await resetCacheStreams(cacheChannelDir);
    }
    meta = {
      version: 1,
      channelId,
      guildId,
      channelName,
      year,
      timezone,
      main: { status: "in-progress", fetchedCount: 0 },
      threads: {},
      updatedAt: new Date().toISOString(),
    };
    await writeCacheMeta(cacheChannelDir, meta);
  } else {
    meta.channelName = channelName;
    if (guildId) meta.guildId = guildId;
  }

  let pages = 0;
  let totalFetched = meta.main.fetchedCount;
  for (const t of Object.values(meta.threads)) {
    totalFetched += t.fetchedCount;
  }

  await paginateStream({
    rest,
    guildId,
    streamChannelId: channelId,
    streamFilePath: getMainStreamPath(cacheChannelDir),
    cursor: meta.main,
    startMs,
    endMs,
    startSnowflake,
    endSnowflake,
    refresh,
    onPage: async (added) => {
      pages += 1;
      totalFetched += added;
      await writeCacheMeta(cacheChannelDir, meta);
      onProgress?.({
        phase: "channel",
        fetchedMessages: totalFetched,
        pages,
        threadsDone: 0,
        threadsTotal: 0,
      });
    },
  });

  if (includeThreads && guildId) {
    const discovered = await discoverChannelThreads(rest, guildId, channelId, startMs, warnings);
    let threadsDone = 0;
    for (const thread of discovered) {
      if (!meta.threads[thread.id]) {
        meta.threads[thread.id] = {
          id: thread.id,
          name: thread.name,
          status: "in-progress",
          fetchedCount: 0,
        };
      } else {
        meta.threads[thread.id]!.name = thread.name;
      }

      const threadCursor = meta.threads[thread.id]!;
      try {
        await paginateStream({
          rest,
          guildId,
          streamChannelId: thread.id,
          streamFilePath: getThreadStreamPath(cacheChannelDir, thread.id),
          cursor: threadCursor,
          startMs,
          endMs,
          startSnowflake,
          endSnowflake,
          refresh,
          onPage: async (added) => {
            pages += 1;
            totalFetched += added;
            await writeCacheMeta(cacheChannelDir, meta);
            onProgress?.({
              phase: "threads",
              fetchedMessages: totalFetched,
              pages,
              threadsDone,
              threadsTotal: discovered.length,
              currentThreadName: thread.name,
            });
          },
        });
      } catch (err) {
        warnings.push(
          `Skipped thread "${thread.name}" (${thread.id}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      threadsDone += 1;
      onProgress?.({
        phase: "threads",
        fetchedMessages: totalFetched,
        pages,
        threadsDone,
        threadsTotal: discovered.length,
        currentThreadName: thread.name,
      });
    }
  }

  await writeCacheMeta(cacheChannelDir, meta);
  return { meta, warnings };
}
