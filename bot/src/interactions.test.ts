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
});
