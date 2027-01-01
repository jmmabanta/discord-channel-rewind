import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { handleDiscordInteraction, verifyDiscordSignature } from "./interactions.js";

describe("verifyDiscordSignature", () => {
  it("accepts valid Ed25519 signatures and rejects tampered payloads", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const spkiDer = publicKey.export({ format: "der", type: "spki" });
    // Last 32 bytes of Ed25519 SPKI DER are the raw public key
    const publicKeyHex = spkiDer.subarray(spkiDer.length - 32).toString("hex");

    const timestamp = "1700000000";
    const body = JSON.stringify({ type: 1 });
    const sigHex = sign(null, Buffer.from(timestamp + body, "utf8"), privateKey).toString("hex");

    expect(verifyDiscordSignature(publicKeyHex, sigHex, timestamp, body)).toBe(true);
    expect(verifyDiscordSignature(publicKeyHex, sigHex, timestamp, '{"type":2}')).toBe(false);
    expect(verifyDiscordSignature(publicKeyHex, sigHex, "1700000001", body)).toBe(false);
    expect(verifyDiscordSignature("not-hex", sigHex, timestamp, body)).toBe(false);
  });
});

describe("handleDiscordInteraction", () => {
  const baseConfig = {
    rewindYear: 2026,
    includeThreads: true,
    defaultEphemeral: false,
    adminOnly: false,
    allowedRoleIds: [],
  };

  it("responds to PING with PONG", async () => {
    const res = await handleDiscordInteraction(
      { type: 1 },
      {
        config: baseConfig,
        acquireLock: vi.fn(),
        releaseLock: vi.fn(),
        triggerJob: vi.fn(),
      },
    );
    expect(res).toEqual({ status: 200, body: { type: 1 } });
  });

  it("enforces adminOnly permission check from member bitfield", async () => {
    const res = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-1",
        member: { permissions: "0", roles: [] },
        data: { name: "generate-rewind", options: [] },
      },
      {
        config: { ...baseConfig, adminOnly: true },
        acquireLock: vi.fn(),
        releaseLock: vi.fn(),
        triggerJob: vi.fn(),
      },
    );
    expect(res.body.type).toBe(4);
    expect((res.body.data as { flags?: number }).flags).toBe(64);
  });

  it("returns ephemeral notice when channel lock is already held", async () => {
    const triggerJob = vi.fn();
    const res = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-1",
        member: { permissions: "0", roles: [] },
        data: { name: "generate-rewind", options: [] },
      },
      {
        config: baseConfig,
        acquireLock: vi.fn().mockResolvedValue(false),
        releaseLock: vi.fn(),
        triggerJob,
      },
    );
    expect(triggerJob).not.toHaveBeenCalled();
    expect(res.body.type).toBe(4);
  });

  it("releases lock if triggering Cloud Run Job fails", async () => {
    const releaseLock = vi.fn().mockResolvedValue(undefined);
    const res = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-1",
        member: { permissions: "0", roles: [] },
        data: { name: "generate-rewind", options: [] },
      },
      {
        config: baseConfig,
        acquireLock: vi.fn().mockResolvedValue(true),
        releaseLock,
        triggerJob: vi.fn().mockRejectedValue(new Error("boom")),
      },
    );
    expect(releaseLock).toHaveBeenCalledWith("ch-1");
    expect(res.body.type).toBe(4);
  });

  it("triggers Cloud Run Job and returns deferred type 5 response on success", async () => {
    const triggerJob = vi.fn().mockResolvedValue(undefined);
    const res = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-1",
        member: { permissions: "8", roles: [] },
        data: {
          name: "generate-rewind",
          options: [
            { name: "year", type: 4, value: 2025 },
            { name: "refresh", type: 5, value: true },
            { name: "private", type: 5, value: true },
          ],
        },
      },
      {
        config: baseConfig,
        acquireLock: vi.fn().mockResolvedValue(true),
        releaseLock: vi.fn(),
        triggerJob,
      },
    );
    expect(triggerJob).toHaveBeenCalledWith({
      applicationId: "app-1",
      interactionToken: "tok-1",
      channelId: "ch-1",
      guildId: "guild-1",
      year: 2025,
      refresh: true,
      includeThreads: true,
      isPrivate: true,
    });
    expect(res).toEqual({
      status: 200,
      body: { type: 5, data: { flags: 64 } },
    });
  });

  it("targets a resolved GuildText channel when channel option is provided", async () => {
    const acquireLock = vi.fn().mockResolvedValue(true);
    const triggerJob = vi.fn().mockResolvedValue(undefined);
    const viewAndHistory = String((1n << 10n) | (1n << 16n));

    const res = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-bots",
        member: { permissions: "0", roles: [] },
        data: {
          name: "generate-rewind",
          options: [{ name: "channel", type: 7, value: "ch-general" }],
          resolved: {
            channels: {
              "ch-general": {
                id: "ch-general",
                name: "general",
                type: 0,
                permissions: viewAndHistory,
              },
            },
          },
        },
      },
      {
        config: baseConfig,
        acquireLock,
        releaseLock: vi.fn(),
        triggerJob,
      },
    );

    expect(acquireLock).toHaveBeenCalledWith("ch-general");
    expect(triggerJob).toHaveBeenCalledWith({
      applicationId: "app-1",
      interactionToken: "tok-1",
      channelId: "ch-general",
      channelName: "general",
      guildId: "guild-1",
      year: 2026,
      refresh: false,
      includeThreads: true,
      isPrivate: false,
    });
    expect(res).toEqual({ status: 200, body: { type: 5, data: {} } });
  });

  it("rejects target channel when user lacks ViewChannel or ReadMessageHistory", async () => {
    const triggerJob = vi.fn();
    const viewOnly = String(1n << 10n);

    const res = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-bots",
        member: { permissions: "0", roles: [] },
        data: {
          name: "generate-rewind",
          options: [{ name: "channel", type: 7, value: "ch-secret" }],
          resolved: {
            channels: {
              "ch-secret": {
                id: "ch-secret",
                name: "secret",
                type: 0,
                permissions: viewOnly,
              },
            },
          },
        },
      },
      {
        config: baseConfig,
        acquireLock: vi.fn(),
        releaseLock: vi.fn(),
        triggerJob,
      },
    );

    expect(triggerJob).not.toHaveBeenCalled();
    expect(res.body.type).toBe(4);
    expect((res.body.data as { content?: string; flags?: number }).flags).toBe(64);
    expect((res.body.data as { content?: string }).content).toContain("#secret");
  });

  it("rejects non-GuildText resolved channel types", async () => {
    const triggerJob = vi.fn();
    const viewAndHistory = String((1n << 10n) | (1n << 16n));

    const res = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-bots",
        member: { permissions: "0", roles: [] },
        data: {
          name: "generate-rewind",
          options: [{ name: "channel", type: 7, value: "ch-news" }],
          resolved: {
            channels: {
              "ch-news": {
                id: "ch-news",
                name: "announcements",
                type: 5,
                permissions: viewAndHistory,
              },
            },
          },
        },
      },
      {
        config: baseConfig,
        acquireLock: vi.fn(),
        releaseLock: vi.fn(),
        triggerJob,
      },
    );

    expect(triggerJob).not.toHaveBeenCalled();
    expect(res.body.type).toBe(4);
    expect((res.body.data as { flags?: number }).flags).toBe(64);
  });

  it("rejects channel option when missing from resolved channels", async () => {
    const triggerJob = vi.fn();

    const res = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-bots",
        member: { permissions: "0", roles: [] },
        data: {
          name: "generate-rewind",
          options: [{ name: "channel", type: 7, value: "ch-missing" }],
        },
      },
      {
        config: baseConfig,
        acquireLock: vi.fn(),
        releaseLock: vi.fn(),
        triggerJob,
      },
    );

    expect(triggerJob).not.toHaveBeenCalled();
    expect(res.body.type).toBe(4);
    expect((res.body.data as { flags?: number }).flags).toBe(64);
  });

  it("enforces adminOnly ManageChannels check on the target channel", async () => {
    const manageChannels = String(1n << 4n);
    const viewAndHistory = String((1n << 10n) | (1n << 16n));
    const viewHistoryAndManage = String((1n << 4n) | (1n << 10n) | (1n << 16n));

    const deniedTrigger = vi.fn();
    const denied = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-bots",
        member: { permissions: manageChannels, roles: [] },
        data: {
          name: "generate-rewind",
          options: [{ name: "channel", type: 7, value: "ch-general" }],
          resolved: {
            channels: {
              "ch-general": {
                id: "ch-general",
                name: "general",
                type: 0,
                permissions: viewAndHistory,
              },
            },
          },
        },
      },
      {
        config: { ...baseConfig, adminOnly: true },
        acquireLock: vi.fn(),
        releaseLock: vi.fn(),
        triggerJob: deniedTrigger,
      },
    );
    expect(deniedTrigger).not.toHaveBeenCalled();
    expect(denied.body.type).toBe(4);

    const allowedTrigger = vi.fn().mockResolvedValue(undefined);
    const allowed = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-bots",
        member: { permissions: "0", roles: [] },
        data: {
          name: "generate-rewind",
          options: [{ name: "channel", type: 7, value: "ch-general" }],
          resolved: {
            channels: {
              "ch-general": {
                id: "ch-general",
                name: "general",
                type: 0,
                permissions: viewHistoryAndManage,
              },
            },
          },
        },
      },
      {
        config: { ...baseConfig, adminOnly: true },
        acquireLock: vi.fn().mockResolvedValue(true),
        releaseLock: vi.fn(),
        triggerJob: allowedTrigger,
      },
    );
    expect(allowedTrigger).toHaveBeenCalledTimes(1);
    expect(allowed.body.type).toBe(5);
  });

  it("includes target channel name in lock-contention message", async () => {
    const viewAndHistory = String((1n << 10n) | (1n << 16n));
    const res = await handleDiscordInteraction(
      {
        type: 2,
        application_id: "app-1",
        token: "tok-1",
        guild_id: "guild-1",
        channel_id: "ch-bots",
        member: { permissions: "0", roles: [] },
        data: {
          name: "generate-rewind",
          options: [{ name: "channel", type: 7, value: "ch-general" }],
          resolved: {
            channels: {
              "ch-general": {
                id: "ch-general",
                name: "general",
                type: 0,
                permissions: viewAndHistory,
              },
            },
          },
        },
      },
      {
        config: baseConfig,
        acquireLock: vi.fn().mockResolvedValue(false),
        releaseLock: vi.fn(),
        triggerJob: vi.fn(),
      },
    );

    expect(res.body.type).toBe(4);
    expect((res.body.data as { content?: string }).content).toContain("**#general**");
  });
});
