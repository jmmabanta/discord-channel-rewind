import { createPublicKey, verify } from "node:crypto";
import { canInvokeGenerateRewind, type BotConfig } from "./config.js";

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const ADMIN_BIT = 1n << 3n;
const MANAGE_CHANNELS_BIT = 1n << 4n;
const VIEW_CHANNEL_BIT = 1n << 10n;
const READ_MESSAGE_HISTORY_BIT = 1n << 16n;
const GUILD_TEXT_CHANNEL_TYPE = 0;
const EPHEMERAL_FLAG = 64;

export function verifyDiscordSignature(
  publicKeyHex: string,
  signatureHex: string,
  timestamp: string,
  rawBody: Buffer | string,
): boolean {
  if (
    !publicKeyHex ||
    !signatureHex ||
    !timestamp ||
    !/^[0-9a-f]{64}$/i.test(publicKeyHex) ||
    !/^[0-9a-f]{128}$/i.test(signatureHex)
  ) {
    return false;
  }

  try {
    const keyDer = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, "hex")]);
    const keyObject = createPublicKey({ key: keyDer, format: "der", type: "spki" });
    const message = Buffer.concat([
      Buffer.from(timestamp, "utf8"),
      typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody,
    ]);
    const signature = Buffer.from(signatureHex, "hex");
    return verify(null, message, keyObject, signature);
  } catch {
    return false;
  }
}

export interface DiscordCommandOption {
  name: string;
  type: number;
  value?: string | number | boolean;
}

export interface DiscordResolvedChannel {
  id: string;
  name?: string;
  type?: number;
  permissions?: string;
}

export interface DiscordInteractionPayload {
  type: number;
  id?: string;
  application_id?: string;
  token?: string;
  guild_id?: string;
  channel_id?: string;
  channel?: {
    id?: string;
    name?: string;
    type?: number;
  };
  member?: {
    permissions?: string;
    roles?: string[];
  };
  data?: {
    name?: string;
    options?: DiscordCommandOption[];
    resolved?: {
      channels?: Record<string, DiscordResolvedChannel>;
    };
  };
}

export interface JobDispatchParams {
  applicationId: string;
  interactionToken: string;
  channelId: string;
  channelName?: string;
  guildId: string;
  year: number;
  refresh: boolean;
  includeThreads: boolean;
  isPrivate: boolean;
}

export interface InteractionHandlerDeps {
  config: Pick<
    BotConfig,
    "rewindYear" | "includeThreads" | "defaultEphemeral" | "adminOnly" | "allowedRoleIds"
  >;
  acquireLock: (channelId: string) => Promise<boolean>;
  releaseLock: (channelId: string) => Promise<void>;
  triggerJob: (params: JobDispatchParams) => Promise<void>;
}

function ephemeralMessage(content: string): { status: number; body: Record<string, unknown> } {
  return {
    status: 200,
    body: {
      type: 4,
      data: {
        content,
        flags: EPHEMERAL_FLAG,
      },
    },
  };
}

function readOption<T extends string | number | boolean>(
  options: readonly DiscordCommandOption[] | undefined,
  name: string,
): T | undefined {
  const found = options?.find((opt) => opt.name === name);
  return found?.value as T | undefined;
}

function parsePermissionBits(raw?: string): bigint {
  if (!raw) return 0n;
  try {
    return BigInt(raw);
  } catch {
    return 0n;
  }
}

export async function handleDiscordInteraction(
  payload: DiscordInteractionPayload,
  deps: InteractionHandlerDeps,
): Promise<{ status: number; body: Record<string, unknown> }> {
  // PING -> PONG
  if (payload.type === 1) {
    return { status: 200, body: { type: 1 } };
  }

  // APPLICATION_COMMAND
  if (payload.type !== 2) {
    return { status: 400, body: { error: "Unsupported interaction type" } };
  }

  if (payload.data?.name !== "generate-rewind") {
    return ephemeralMessage("Unknown command.");
  }

  if (!payload.guild_id || !payload.channel_id || !payload.application_id || !payload.token) {
    return ephemeralMessage("Please run `/generate-rewind` inside a server text channel.");
  }

  const memberPermBits = parsePermissionBits(payload.member?.permissions);
  const channelOptionId = readOption<string>(payload.data.options, "channel");

  let targetChannelId = payload.channel_id;
  let targetChannelName = payload.channel?.name;
  let effectivePermBits = memberPermBits;

  if (channelOptionId) {
    const resolvedChannel = payload.data.resolved?.channels?.[channelOptionId];
    if (!resolvedChannel) {
      return ephemeralMessage(
        "Could not resolve the selected channel. Please pick a text channel from this server.",
      );
    }
    if (resolvedChannel.type !== GUILD_TEXT_CHANNEL_TYPE) {
      return ephemeralMessage("Please select a standard server text channel.");
    }

    const targetPermBits = parsePermissionBits(resolvedChannel.permissions);
    const isTargetAdmin = (targetPermBits & ADMIN_BIT) !== 0n;
    const canViewTarget =
      isTargetAdmin ||
      ((targetPermBits & VIEW_CHANNEL_BIT) !== 0n &&
        (targetPermBits & READ_MESSAGE_HISTORY_BIT) !== 0n);
    if (!canViewTarget) {
      const label = resolvedChannel.name ? `**#${resolvedChannel.name}**` : "that channel";
      return ephemeralMessage(`You do not have permission to view message history in ${label}.`);
    }

    targetChannelId = resolvedChannel.id;
    targetChannelName = resolvedChannel.name;
    effectivePermBits = targetPermBits;
  }

  const auth = canInvokeGenerateRewind(
    {
      isAdmin: (memberPermBits & ADMIN_BIT) !== 0n || (effectivePermBits & ADMIN_BIT) !== 0n,
      hasManageChannel: (effectivePermBits & MANAGE_CHANNELS_BIT) !== 0n,
      roleIds: payload.member?.roles ?? [],
    },
    deps.config,
  );
  if (!auth.allowed) {
    return ephemeralMessage(auth.reason ?? "You are not permitted to run `/generate-rewind`.");
  }

  const yearRaw = readOption<number>(payload.data.options, "year");
  const year =
    typeof yearRaw === "number" && Number.isInteger(yearRaw) && yearRaw >= 2015 && yearRaw <= 2100
      ? yearRaw
      : deps.config.rewindYear;
  const refresh = readOption<boolean>(payload.data.options, "refresh") ?? false;
  const includeThreads =
    readOption<boolean>(payload.data.options, "include_threads") ?? deps.config.includeThreads;
  const isPrivate =
    readOption<boolean>(payload.data.options, "private") ?? deps.config.defaultEphemeral;

  const acquired = await deps.acquireLock(targetChannelId);
  if (!acquired) {
    const channelLabel = targetChannelName ? `**#${targetChannelName}**` : "this channel";
    return ephemeralMessage(
      `A Rewind generation is already running for ${channelLabel}. Please wait for it to finish.`,
    );
  }

  try {
    await deps.triggerJob({
      applicationId: payload.application_id,
      interactionToken: payload.token,
      channelId: targetChannelId,
      ...(targetChannelName ? { channelName: targetChannelName } : {}),
      guildId: payload.guild_id,
      year,
      refresh,
      includeThreads,
      isPrivate,
    });
  } catch (err) {
    await deps.releaseLock(targetChannelId).catch(() => {});
    const message = err instanceof Error ? err.message : "Failed to start collection job.";
    return ephemeralMessage(`Could not start Rewind generation: ${message}`);
  }

  return {
    status: 200,
    body: {
      type: 5,
      data: isPrivate ? { flags: EPHEMERAL_FLAG } : {},
    },
  };
}
