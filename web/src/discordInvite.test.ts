import { describe, expect, it } from "vitest";
import { buildDiscordBotInviteUrl, DISCORD_BOT_PERMISSIONS } from "./discordInvite";

describe("buildDiscordBotInviteUrl", () => {
  it("computes the expected BigInt permissions bitmask without 32-bit overflow", () => {
    expect(DISCORD_BOT_PERMISSIONS).toBe("17179954176");
  });

  it("builds a valid Discord OAuth2 authorize URL for a snowflake application ID", () => {
    const url = buildDiscordBotInviteUrl("123456789012345678");
    expect(url).toBe(
      "https://discord.com/oauth2/authorize?client_id=123456789012345678&permissions=17179954176&scope=bot+applications.commands",
    );

    const parsed = new URL(url!);
    expect(parsed.searchParams.get("client_id")).toBe("123456789012345678");
    expect(parsed.searchParams.get("permissions")).toBe("17179954176");
    expect(parsed.searchParams.get("scope")).toBe("bot applications.commands");
  });

  it("trims surrounding whitespace on valid snowflake IDs", () => {
    expect(buildDiscordBotInviteUrl("  12345678901234567890 \n")).toBe(
      "https://discord.com/oauth2/authorize?client_id=12345678901234567890&permissions=17179954176&scope=bot+applications.commands",
    );
  });

  it("returns null for missing, empty, or invalid application IDs", () => {
    expect(buildDiscordBotInviteUrl(undefined)).toBeNull();
    expect(buildDiscordBotInviteUrl("")).toBeNull();
    expect(buildDiscordBotInviteUrl("   ")).toBeNull();
    expect(buildDiscordBotInviteUrl("your-app-id")).toBeNull();
    expect(buildDiscordBotInviteUrl("1234567890123456")).toBeNull();
    expect(buildDiscordBotInviteUrl("123456789012345678901")).toBeNull();
  });
});
