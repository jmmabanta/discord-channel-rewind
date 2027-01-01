import { describe, expect, it } from "vitest";
import {
  getYearWindowUtcMs,
  isDiscordCdnUrl,
  isDiscordCdnUrlExpiring,
  snowflakeToTimestamp,
  timestampToSnowflake,
} from "./snowflake.js";

describe("snowflake utilities", () => {
  it("round-trips timestamps to Discord snowflakes", () => {
    const ms = Date.UTC(2026, 5, 15, 12, 30, 0);
    const sf = timestampToSnowflake(ms);
    expect(snowflakeToTimestamp(sf)).toBe(ms);
  });

  it("computes accurate IANA timezone year boundaries", () => {
    const utc = getYearWindowUtcMs(2026, "UTC");
    expect(utc.startMs).toBe(Date.UTC(2026, 0, 1, 0, 0, 0));
    expect(utc.endMs).toBe(Date.UTC(2027, 0, 1, 0, 0, 0));

    // America/Chicago is UTC-6 on Jan 1
    const chicago = getYearWindowUtcMs(2026, "America/Chicago");
    expect(chicago.startMs).toBe(Date.UTC(2026, 0, 1, 6, 0, 0));
    expect(chicago.endMs).toBe(Date.UTC(2027, 0, 1, 6, 0, 0));

    // Asia/Tokyo is UTC+9 on Jan 1
    const tokyo = getYearWindowUtcMs(2026, "Asia/Tokyo");
    expect(tokyo.startMs).toBe(Date.UTC(2025, 11, 31, 15, 0, 0));
    expect(tokyo.endMs).toBe(Date.UTC(2026, 11, 31, 15, 0, 0));
  });

  it("detects expiring Discord CDN URLs via hex ex parameter", () => {
    const nowMs = 1_700_000_000_000;
    const farFutureHex = Math.floor((nowMs + 86_400_000) / 1000).toString(16);
    const soonHex = Math.floor((nowMs + 1_800_000) / 1000).toString(16);

    const freshUrl = `https://cdn.discordapp.com/attachments/1/2/vid.mp4?ex=${farFutureHex}&is=0&hm=abc`;
    const expiringUrl = `https://cdn.discordapp.com/attachments/1/2/vid.mp4?ex=${soonHex}&is=0&hm=abc`;
    const missingExUrl = "https://cdn.discordapp.com/attachments/1/2/vid.mp4";
    const externalUrl = "https://assets.mixkit.co/videos/1173/1173-720.mp4";

    expect(isDiscordCdnUrl(freshUrl)).toBe(true);
    expect(isDiscordCdnUrl(externalUrl)).toBe(false);
    expect(isDiscordCdnUrlExpiring(freshUrl, 7200, nowMs)).toBe(false);
    expect(isDiscordCdnUrlExpiring(expiringUrl, 7200, nowMs)).toBe(true);
    expect(isDiscordCdnUrlExpiring(missingExUrl, 7200, nowMs)).toBe(true);
    expect(isDiscordCdnUrlExpiring(externalUrl, 7200, nowMs)).toBe(false);
  });
});
