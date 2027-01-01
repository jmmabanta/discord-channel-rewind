import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("parses CLI flags and defaults cleanly in sample mode", () => {
    const config = loadConfig(["--sample", "--year", "2025", "--timezone", "America/Chicago"], {});
    expect(config.sampleMode).toBe(true);
    expect(config.rewindYear).toBe(2025);
    expect(config.rewindTimezone).toBe("America/Chicago");
    expect(config.publicBaseUrl).toBe("http://localhost:5173");
  });

  it("allows --from-cache without DISCORD_BOT_TOKEN when channel ID is set", () => {
    const config = loadConfig(["--from-cache", "--channel", "123456"], {});
    expect(config.fromCache).toBe(true);
    expect(config.discordChannelId).toBe("123456");
  });

  it("rejects invalid IANA timezones", () => {
    expect(() => loadConfig(["--sample", "--timezone", "Not/A_Zone"], {})).toThrow(
      /Invalid REWIND_TIMEZONE/,
    );
  });
});
