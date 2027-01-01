import type { CollectionProgress, RunChannelCollectionResult } from "@rewind/collector";
import { SlashCommandBuilder } from "discord.js";

export interface BotConfig {
  discordBotToken: string;
  discordGuildId: string;
  publicBaseUrl: string;
  rewindYear: number;
  rewindTimezone: string;
  includeThreads: boolean;
  mediaMaxBytes: number;
  outputDir: string;
  cacheDir: string;
  defaultEphemeral: boolean;
  adminOnly: boolean;
  allowedRoleIds: string[];
}

export function loadBotConfig(env: NodeJS.ProcessEnv): BotConfig {
  const discordBotToken = env.DISCORD_BOT_TOKEN?.trim() ?? "";
  if (!discordBotToken) {
    throw new Error("Missing DISCORD_BOT_TOKEN in .env. Set it before starting @rewind/bot.");
  }

  const rewindYear = Number.parseInt(env.REWIND_YEAR ?? "2026", 10);
  if (!Number.isInteger(rewindYear) || rewindYear < 2015 || rewindYear > 2100) {
    throw new Error(`Invalid REWIND_YEAR: "${env.REWIND_YEAR ?? ""}".`);
  }

  const mediaMaxBytes = Number.parseInt(env.MEDIA_MAX_BYTES ?? "26214400", 10);
  if (!Number.isInteger(mediaMaxBytes) || mediaMaxBytes <= 0) {
    throw new Error(`Invalid MEDIA_MAX_BYTES: "${env.MEDIA_MAX_BYTES ?? ""}".`);
  }

  const allowedRoleIds = (env.BOT_ALLOWED_ROLE_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return {
    discordBotToken,
    discordGuildId: env.DISCORD_GUILD_ID?.trim() ?? "",
    publicBaseUrl: (env.PUBLIC_BASE_URL?.trim() || "http://localhost:5173").replace(/\/+$/, ""),
    rewindYear,
    rewindTimezone: env.REWIND_TIMEZONE?.trim() || "UTC",
    includeThreads: (env.INCLUDE_THREADS ?? "true").toLowerCase() !== "false",
    mediaMaxBytes,
    outputDir: env.OUTPUT_DIR?.trim() || "./web/public/data",
    cacheDir: env.CACHE_DIR?.trim() || "./.cache",
    defaultEphemeral: (env.BOT_DEFAULT_EPHEMERAL ?? "false").toLowerCase() === "true",
    adminOnly: (env.BOT_ADMIN_ONLY ?? "false").toLowerCase() === "true",
    allowedRoleIds,
  };
}

export function buildGenerateRewindCommand() {
  return new SlashCommandBuilder()
    .setName("generate-rewind")
    .setDescription("Generate an unlisted Channel Rewind link for this channel")
    .addIntegerOption((opt) =>
      opt
        .setName("year")
        .setDescription("Calendar year to summarize (defaults to configured year)")
        .setMinValue(2015)
        .setMaxValue(2100)
        .setRequired(false),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("refresh")
        .setDescription("Re-scan the entire year to refresh older reaction counts")
        .setRequired(false),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("include_threads")
        .setDescription("Include threads under this channel")
        .setRequired(false),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("private")
        .setDescription("Only show the generated Rewind link to you")
        .setRequired(false),
    );
}

export interface InvocationPermissions {
  isAdmin: boolean;
  hasManageChannel: boolean;
  roleIds: readonly string[];
}

export function canInvokeGenerateRewind(
  perms: InvocationPermissions,
  config: Pick<BotConfig, "adminOnly" | "allowedRoleIds">,
): { allowed: boolean; reason?: string } {
  if (config.adminOnly) {
    if (perms.isAdmin || perms.hasManageChannel) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: "Only server administrators or members with Manage Channel can run /generate-rewind.",
    };
  }

  if (config.allowedRoleIds.length > 0) {
    if (perms.isAdmin || perms.roleIds.some((id) => config.allowedRoleIds.includes(id))) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: "You do not have a role permitted to run /generate-rewind in this server.",
    };
  }

  return { allowed: true };
}

export class ChannelRunLock {
  private readonly active = new Set<string>();

  tryAcquire(channelId: string): boolean {
    if (this.active.has(channelId)) {
      return false;
    }
    this.active.add(channelId);
    return true;
  }

  release(channelId: string): void {
    this.active.delete(channelId);
  }

  isRunning(channelId: string): boolean {
    return this.active.has(channelId);
  }
}

export function formatProgressMessage(
  channelName: string,
  year: number,
  progress: CollectionProgress,
): string {
  switch (progress.phase) {
    case "channel":
      return `Generating **${year} Rewind** for **#${channelName}**… fetched **${progress.fetchedMessages.toLocaleString()}** messages (${progress.pages} pages).`;
    case "threads":
      return `Generating **${year} Rewind** for **#${channelName}**… fetched **${progress.fetchedMessages.toLocaleString()}** messages (thread ${progress.threadsDone}/${progress.threadsTotal}).`;
    case "ranking":
      return `Ranking **${progress.fetchedMessages.toLocaleString()}** messages for **#${channelName} (${year})**…`;
    case "enriching":
      return `Resolving nicknames, custom emojis, and winning media for **#${channelName} (${year})**…`;
    case "writing":
      return `Writing unlisted Rewind snapshot for **#${channelName} (${year})**…`;
  }
}

export function formatSuccessSummary(result: RunChannelCollectionResult): string {
  const { snapshot, url } = result;
  return (
    `Your **${snapshot.year} Rewind** for **#${snapshot.channelName}** is ready!\n` +
    `**Link:** ${url}\n` +
    `**Stats:** ${snapshot.stats.totalMessages.toLocaleString()} messages · ` +
    `${snapshot.stats.uniqueSenders.toLocaleString()} senders · ` +
    `${snapshot.stats.totalReactions.toLocaleString()} reactions`
  );
}
