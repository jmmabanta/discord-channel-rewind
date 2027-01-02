import { describe, expect, it } from "vitest";
import {
  buildDiscordBotInviteUrl,
  DEFAULT_DISCORD_BOT_INVITE_URL,
  DISCORD_BOT_PERMISSIONS,
  resolveDiscordBotInviteUrl,
} from "./discordInvite";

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

describe("resolveDiscordBotInviteUrl", () => {
  it("overrides the default invite URL when given a valid snowflake application ID", () => {
    expect(resolveDiscordBotInviteUrl("123456789012345678")).toBe(
      "https://discord.com/oauth2/authorize?client_id=123456789012345678&permissions=17179954176&scope=bot+applications.commands",
    );
    expect(resolveDiscordBotInviteUrl("  12345678901234567890 \n")).toBe(
      "https://discord.com/oauth2/authorize?client_id=12345678901234567890&permissions=17179954176&scope=bot+applications.commands",
    );
  });

  it("falls back to the default hosted bot invite URL when unset, blank, or invalid", () => {
    expect(resolveDiscordBotInviteUrl(undefined)).toBe(DEFAULT_DISCORD_BOT_INVITE_URL);
    expect(resolveDiscordBotInviteUrl("")).toBe(DEFAULT_DISCORD_BOT_INVITE_URL);
    expect(resolveDiscordBotInviteUrl("   \n")).toBe(DEFAULT_DISCORD_BOT_INVITE_URL);
    expect(resolveDiscordBotInviteUrl("invalid-id")).toBe(DEFAULT_DISCORD_BOT_INVITE_URL);
    expect(resolveDiscordBotInviteUrl("1234567890123456")).toBe(DEFAULT_DISCORD_BOT_INVITE_URL);
  });
});
