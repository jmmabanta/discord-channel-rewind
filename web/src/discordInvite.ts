const DISCORD_SNOWFLAKE_RE = /^\d{17,20}$/;

const VIEW_CHANNEL = 1n << 10n;
const SEND_MESSAGES = 1n << 11n;
const EMBED_LINKS = 1n << 14n;
const READ_MESSAGE_HISTORY = 1n << 16n;
const MANAGE_THREADS = 1n << 34n;

/**
 * Discord API v10 bot permissions bitmask:
 * View Channels | Send Messages | Embed Links | Read Message History | Manage Threads
 */
export const DISCORD_BOT_PERMISSIONS = (
  VIEW_CHANNEL |
  SEND_MESSAGES |
  EMBED_LINKS |
  READ_MESSAGE_HISTORY |
  MANAGE_THREADS
).toString();

export const DEFAULT_DISCORD_BOT_INVITE_URL =
  "https://discord.com/oauth2/authorize?client_id=1588354736342569052&permissions=17179954176&scope=bot+applications.commands";

export function buildDiscordBotInviteUrl(applicationId: string | undefined): string | null {
  const clientId = applicationId?.trim() ?? "";
  if (!DISCORD_SNOWFLAKE_RE.test(clientId)) {
    return null;
  }

  const params = new URLSearchParams({
    client_id: clientId,
    permissions: DISCORD_BOT_PERMISSIONS,
    scope: "bot applications.commands",
  });

  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export function resolveDiscordBotInviteUrl(applicationId: string | undefined): string {
  return buildDiscordBotInviteUrl(applicationId) ?? DEFAULT_DISCORD_BOT_INVITE_URL;
}
