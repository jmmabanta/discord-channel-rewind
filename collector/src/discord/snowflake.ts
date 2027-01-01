export const DISCORD_EPOCH_MS = 1420070400000n;

export function timestampToSnowflake(ms: number): string {
  const bigMs = BigInt(Math.trunc(ms));
  if (bigMs <= DISCORD_EPOCH_MS) {
    return "0";
  }
  return ((bigMs - DISCORD_EPOCH_MS) << 22n).toString();
}

export function snowflakeToTimestamp(id: string): number {
  const snowflake = BigInt(id);
  return Number((snowflake >> 22n) + DISCORD_EPOCH_MS);
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = Number.parseInt(part.value, 10);
    }
  }
  const asUtc = Date.UTC(
    map.year ?? 1970,
    (map.month ?? 1) - 1,
    map.day ?? 1,
    map.hour ?? 0,
    map.minute ?? 0,
    map.second ?? 0,
  );
  return asUtc - utcMs;
}

/**
 * Resolves YYYY-01-01 00:00:00.000 in the given IANA timezone to a UTC epoch timestamp in ms.
 */
export function resolveLocalYearStartUtcMs(year: number, timeZone: string): number {
  const nominalUtc = Date.UTC(year, 0, 1, 0, 0, 0, 0);
  let guess = nominalUtc;
  for (let i = 0; i < 3; i += 1) {
    const offset = getTimeZoneOffsetMs(guess, timeZone);
    const next = nominalUtc - offset;
    if (next === guess) {
      break;
    }
    guess = next;
  }
  return guess;
}

export interface YearWindow {
  startMs: number;
  endMs: number;
  startSnowflake: string;
  endSnowflake: string;
}

export function getYearWindowUtcMs(year: number, timeZone: string): YearWindow {
  const startMs = resolveLocalYearStartUtcMs(year, timeZone);
  const endMs = resolveLocalYearStartUtcMs(year + 1, timeZone);
  return {
    startMs,
    endMs,
    startSnowflake: timestampToSnowflake(startMs),
    endSnowflake: timestampToSnowflake(endMs),
  };
}

export function isDiscordCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return host === "cdn.discordapp.com" || host === "media.discordapp.net";
  } catch {
    return false;
  }
}

export function isDiscordCdnUrlExpiring(
  rawUrl: string,
  bufferSeconds = 7200,
  nowMs = Date.now(),
): boolean {
  if (!isDiscordCdnUrl(rawUrl)) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    const exHex = parsed.searchParams.get("ex");
    if (!exHex || !/^[0-9a-f]+$/i.test(exHex)) {
      return true;
    }
    const exSeconds = Number.parseInt(exHex, 16);
    if (!Number.isFinite(exSeconds)) {
      return true;
    }
    return exSeconds * 1000 <= nowMs + bufferSeconds * 1000;
  } catch {
    return true;
  }
}
