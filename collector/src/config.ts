import { existsSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

export interface CollectorConfig {
  sampleMode: boolean;
  checkMode: boolean;
  refresh: boolean;
  fromCache: boolean;
  discordBotToken: string;
  discordChannelId: string;
  discordGuildId: string;
  rewindYear: number;
  rewindTimezone: string;
  includeThreads: boolean;
  mediaMaxBytes: number;
  outputDir: string;
  cacheDir: string;
  publicBaseUrl: string;
}

export function findWorkspaceRoot(startDir?: string): string {
  let current = path.resolve(startDir ?? process.env.INIT_CWD ?? process.cwd());
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(path.join(current, "pnpm-workspace.yaml"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return path.resolve(startDir ?? process.env.INIT_CWD ?? process.cwd());
}

export function loadRootEnv(startDir?: string): void {
  const rootDir = findWorkspaceRoot(startDir);
  const envPath = path.join(rootDir, ".env");
  if (existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

function readFlagValue(argv: readonly string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < argv.length) {
    const val = argv[idx + 1];
    if (val && !val.startsWith("--")) {
      return val;
    }
  }
  const prefix = `${flag}=`;
  const inline = argv.find((arg) => arg.startsWith(prefix));
  return inline ? inline.slice(prefix.length) : undefined;
}

export function validateTimezone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date(0));
  } catch {
    throw new Error(
      `Invalid REWIND_TIMEZONE: "${timeZone}". Expected a valid IANA timezone (e.g. UTC, America/Chicago).`,
    );
  }
}

export function loadConfig(argv: readonly string[], env: NodeJS.ProcessEnv): CollectorConfig {
  const sampleMode = argv.includes("--sample");
  const checkMode = argv.includes("--check");
  const refresh = argv.includes("--refresh");
  const fromCache = argv.includes("--from-cache");

  const discordBotToken = env.DISCORD_BOT_TOKEN?.trim() ?? "";
  const discordChannelId =
    readFlagValue(argv, "--channel")?.trim() || env.DISCORD_CHANNEL_ID?.trim() || "";
  const discordGuildId = env.DISCORD_GUILD_ID?.trim() ?? "";

  const yearRaw = readFlagValue(argv, "--year") ?? env.REWIND_YEAR ?? "2026";
  const rewindYear = Number.parseInt(yearRaw, 10);

  const rewindTimezone =
    readFlagValue(argv, "--timezone")?.trim() || env.REWIND_TIMEZONE?.trim() || "UTC";

  const includeThreads = argv.includes("--no-threads")
    ? false
    : (env.INCLUDE_THREADS ?? "true").toLowerCase() !== "false";

  const mediaMaxBytes = Number.parseInt(env.MEDIA_MAX_BYTES ?? "26214400", 10);
  const outputDir = env.OUTPUT_DIR?.trim() || "./web/public/data";
  const cacheDir = env.CACHE_DIR?.trim() || "./.cache";
  const publicBaseUrl = (env.PUBLIC_BASE_URL?.trim() || "http://localhost:5173").replace(
    /\/+$/,
    "",
  );

  if (!Number.isInteger(rewindYear) || rewindYear < 2015 || rewindYear > 2100) {
    throw new Error(`Invalid REWIND_YEAR: "${yearRaw}". Expected a 4-digit year (2015-2100).`);
  }

  validateTimezone(rewindTimezone);

  if (!Number.isInteger(mediaMaxBytes) || mediaMaxBytes <= 0) {
    throw new Error(`Invalid MEDIA_MAX_BYTES: "${env.MEDIA_MAX_BYTES ?? ""}".`);
  }

  if (!sampleMode) {
    const missing: string[] = [];
    if (!fromCache && !discordBotToken) missing.push("DISCORD_BOT_TOKEN");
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
    checkMode,
    refresh,
    fromCache,
    discordBotToken,
    discordChannelId,
    discordGuildId,
    rewindYear,
    rewindTimezone,
    includeThreads,
    mediaMaxBytes,
    outputDir,
    cacheDir,
    publicBaseUrl,
  };
}
