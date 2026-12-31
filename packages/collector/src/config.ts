export interface CollectorConfig {
  sampleMode: boolean;
  discordBotToken: string;
  discordChannelId: string;
  rewindYear: number;
  rewindTimezone: string;
  includeThreads: boolean;
  mediaMaxBytes: number;
  outputDir: string;
}

export function loadConfig(argv: readonly string[], env: NodeJS.ProcessEnv): CollectorConfig {
  const sampleMode = argv.includes("--sample");
  const discordBotToken = env.DISCORD_BOT_TOKEN?.trim() ?? "";
  const discordChannelId = env.DISCORD_CHANNEL_ID?.trim() ?? "";
  const rewindYear = Number.parseInt(env.REWIND_YEAR ?? "2026", 10);
  const rewindTimezone = env.REWIND_TIMEZONE?.trim() || "UTC";
  const includeThreads = (env.INCLUDE_THREADS ?? "true").toLowerCase() !== "false";
  const mediaMaxBytes = Number.parseInt(env.MEDIA_MAX_BYTES ?? "26214400", 10);
  const outputDir = env.OUTPUT_DIR?.trim() || "./packages/web/public/data";

  if (!Number.isInteger(rewindYear) || rewindYear < 2015 || rewindYear > 2100) {
    throw new Error(`Invalid REWIND_YEAR: "${env.REWIND_YEAR ?? ""}". Expected a 4-digit year.`);
  }

  if (!Number.isInteger(mediaMaxBytes) || mediaMaxBytes <= 0) {
    throw new Error(`Invalid MEDIA_MAX_BYTES: "${env.MEDIA_MAX_BYTES ?? ""}".`);
  }

  if (!sampleMode) {
    const missing: string[] = [];
    if (!discordBotToken) missing.push("DISCORD_BOT_TOKEN");
    if (!discordChannelId) missing.push("DISCORD_CHANNEL_ID");
    if (missing.length > 0) {
      throw new Error(
        `Missing required environment variable(s) for live Discord REST fetch: ${missing.join(", ")}. ` +
          `Set them in .env or run with --sample to generate a sample snapshot.`,
      );
    }
  }

  return {
    sampleMode,
    discordBotToken,
    discordChannelId,
    rewindYear,
    rewindTimezone,
    includeThreads,
    mediaMaxBytes,
    outputDir,
  };
}
