import path from "node:path";
import { buildRewindSnapshot, type RewindSnapshot } from "@rewind/core";
import { findWorkspaceRoot, loadConfig, loadRootEnv, type CollectorConfig } from "./config.js";
import {
  getChannelCacheDir,
  getOrCreateRewindToken,
  loadCachedMessages,
  readCacheMeta,
  writeJsonAtomic,
} from "./discord/cache.js";
import { enrichAndDownloadWinningSnapshot } from "./discord/enrich.js";
import {
  createDiscordRestClient,
  fetchAndCacheChannelYear,
  verifyBotAccess,
  type BotPreflightReport,
  type CollectionProgress,
} from "./discord/fetcher.js";
import { getYearWindowUtcMs } from "./discord/snowflake.js";
import { createSampleCustomEmojis, createSampleMessages } from "./sample.js";

export { loadConfig, loadRootEnv, verifyBotAccess };
export type { BotPreflightReport, CollectionProgress, CollectorConfig };

export interface SampleSnapshotResult {
  token: "sample";
  snapshotFile: string;
  url: string;
  snapshot: RewindSnapshot;
}

export async function writeSampleSnapshot(options: {
  outputDir: string;
  rewindYear: number;
  rewindTimezone: string;
  publicBaseUrl: string;
  baseDir?: string;
}): Promise<SampleSnapshotResult> {
  const snapshot = buildRewindSnapshot(createSampleMessages(options.rewindYear), {
    year: options.rewindYear,
    timezone: options.rewindTimezone,
    channelName: "sample-channel",
  });
  snapshot.customEmojis = createSampleCustomEmojis();

  const baseDir = options.baseDir ?? findWorkspaceRoot();
  const snapshotDir = path.resolve(baseDir, options.outputDir, "rewinds", "sample");
  const snapshotFile = path.join(snapshotDir, "rewind.json");
  await writeJsonAtomic(snapshotFile, snapshot);

  const baseUrl = options.publicBaseUrl.replace(/\/+$/, "");
  return {
    token: "sample",
    snapshotFile,
    url: `${baseUrl}/?r=sample`,
    snapshot,
  };
}

export interface RunChannelCollectionOptions {
  discordBotToken?: string;
  channelId: string;
  year: number;
  timezone: string;
  includeThreads: boolean;
  refresh?: boolean;
  fromCache?: boolean;
  mediaMaxBytes: number;
  outputDir: string;
  cacheDir: string;
  publicBaseUrl: string;
  publicDataBaseUrl?: string;
  baseDir?: string;
  onProgress?: (progress: CollectionProgress) => void;
}

export interface RunChannelCollectionResult {
  token: string;
  snapshotDir: string;
  snapshotFile: string;
  url: string;
  snapshot: RewindSnapshot;
  warnings: string[];
}

export async function runChannelCollection(
  options: RunChannelCollectionOptions,
): Promise<RunChannelCollectionResult> {
  const baseDir = options.baseDir ?? findWorkspaceRoot();
  const resolvedCacheDir = path.resolve(baseDir, options.cacheDir);
  const resolvedOutputDir = path.resolve(baseDir, options.outputDir);
  const cacheChannelDir = getChannelCacheDir(resolvedCacheDir, options.channelId, options.year);
  const warnings: string[] = [];

  const rest = options.discordBotToken
    ? createDiscordRestClient(options.discordBotToken)
    : undefined;

  let channelName = options.channelId;
  let guildId: string | undefined;

  if (options.fromCache) {
    const existingMeta = await readCacheMeta(cacheChannelDir);
    if (!existingMeta) {
      throw new Error(
        `No local cache found for channel ${options.channelId} (${options.year}) at ${cacheChannelDir}. Run without --from-cache first.`,
      );
    }
    channelName = existingMeta.channelName;
    guildId = existingMeta.guildId;
  } else {
    if (!rest) {
      throw new Error("DISCORD_BOT_TOKEN is required for live Discord REST collection.");
    }
    const fetched = await fetchAndCacheChannelYear({
      rest,
      channelId: options.channelId,
      year: options.year,
      timezone: options.timezone,
      includeThreads: options.includeThreads,
      refresh: Boolean(options.refresh),
      cacheChannelDir,
      onProgress: options.onProgress,
    });
    channelName = fetched.meta.channelName;
    guildId = fetched.meta.guildId;
    warnings.push(...fetched.warnings);
  }

  const { startMs, endMs } = getYearWindowUtcMs(options.year, options.timezone);
  const messages = await loadCachedMessages(
    cacheChannelDir,
    options.includeThreads,
    startMs,
    endMs,
  );

  options.onProgress?.({
    phase: "ranking",
    fetchedMessages: messages.length,
    pages: 0,
    threadsDone: 0,
    threadsTotal: 0,
  });

  const snapshot = buildRewindSnapshot(messages, {
    year: options.year,
    timezone: options.timezone,
    channelName,
  });

  const token = await getOrCreateRewindToken(resolvedCacheDir, options.channelId, options.year);
  const snapshotDir = path.join(resolvedOutputDir, "rewinds", token);

  options.onProgress?.({
    phase: "enriching",
    fetchedMessages: messages.length,
    pages: 0,
    threadsDone: 0,
    threadsTotal: 0,
  });

  await enrichAndDownloadWinningSnapshot(snapshot, {
    rest,
    guildId,
    channelId: options.channelId,
    token,
    snapshotDir,
    publicDataBaseUrl: options.publicDataBaseUrl,
    mediaMaxBytes: options.mediaMaxBytes,
    warnings,
  });

  options.onProgress?.({
    phase: "writing",
    fetchedMessages: messages.length,
    pages: 0,
    threadsDone: 0,
    threadsTotal: 0,
  });

  const snapshotFile = path.join(snapshotDir, "rewind.json");
  await writeJsonAtomic(snapshotFile, snapshot);

  const baseUrl = options.publicBaseUrl.replace(/\/+$/, "");
  return {
    token,
    snapshotDir,
    snapshotFile,
    url: `${baseUrl}/?r=${token}`,
    snapshot,
    warnings,
  };
}
