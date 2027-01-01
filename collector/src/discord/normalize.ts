import {
  classifyMediaItem,
  type MediaItem,
  type MediaType,
  type MessageReaction,
  type ReplyMediaKind,
  type RewindMessage,
  type RewindReplyReference,
} from "@rewind/core";
import { MessageType, type APIEmbed, type APIMessage } from "discord-api-types/v10";

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|avi|mkv)(?:$|\?)/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp)(?:$|\?)/i;

const EXTERNAL_VIDEO_HOSTS = [
  "youtube.com",
  "youtu.be",
  "tiktok.com",
  "twitter.com",
  "x.com",
  "fxtwitter.com",
  "vxtwitter.com",
  "fixupx.com",
  "fixvx.com",
  "vimeo.com",
  "twitch.tv",
  "clips.twitch.tv",
  "instagram.com",
  "reddit.com",
  "vxreddit.com",
  "rxddit.com",
  "v.redd.it",
  "streamable.com",
];

export function isEligibleDiscordMessage(raw: APIMessage): boolean {
  if (raw.author.bot === true || Boolean(raw.webhook_id)) {
    return false;
  }
  return raw.type === MessageType.Default || raw.type === MessageType.Reply;
}

export function buildUserAvatarUrl(
  userId: string,
  avatarHash: string | null | undefined,
  discriminator?: string,
): string {
  if (avatarHash) {
    const ext = avatarHash.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${userId}/${avatarHash}.${ext}?size=128`;
  }
  const index =
    discriminator && discriminator !== "0"
      ? Number.parseInt(discriminator, 10) % 5
      : Number((BigInt(userId) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${Number.isFinite(index) ? index : 0}.png`;
}

function inferProviderFromUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
    if (host.includes("youtube") || host === "youtu.be") return "YouTube";
    if (host.includes("tiktok")) return "TikTok";
    if (
      host.includes("twitter") ||
      host === "x.com" ||
      host === "fixupx.com" ||
      host === "fixvx.com"
    )
      return "X / Twitter";
    if (host.includes("twitch")) return "Twitch";
    if (host.includes("vimeo")) return "Vimeo";
    if (host.includes("instagram")) return "Instagram";
    if (host.includes("reddit") || host === "rxddit.com" || host === "v.redd.it") return "Reddit";
    if (host.includes("streamable")) return "Streamable";
    return host;
  } catch {
    return undefined;
  }
}

function isExternalVideoHost(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
    return EXTERNAL_VIDEO_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function extractEmbedMediaItem(embed: APIEmbed): { item?: MediaItem; sourceUrl?: string } {
  const embedType = embed.type?.toLowerCase();

  // Tenor / Giphy GIFV embeds -> Top Pictures (looping silent clip)
  if (embedType === "gifv") {
    const mediaUrl = embed.video?.url ?? embed.thumbnail?.url ?? embed.url;
    if (!mediaUrl) return {};
    return {
      item: {
        url: mediaUrl,
        kind: "gifv",
        contentType: embed.video?.url ? "video/mp4" : undefined,
        thumbnailUrl: embed.thumbnail?.url,
        providerName: embed.provider?.name,
        title: embed.title,
        externalUrl: embed.url,
        width: embed.video?.width ?? embed.thumbnail?.width,
        height: embed.video?.height ?? embed.thumbnail?.height,
      },
      sourceUrl: embed.url ?? mediaUrl,
    };
  }

  // External / direct video embeds
  if (embedType === "video" || Boolean(embed.video?.url)) {
    const videoUrl = embed.video?.url;
    const pageUrl = embed.url ?? videoUrl;
    if (!pageUrl) return {};

    const isDirectPlayable =
      Boolean(videoUrl) &&
      DIRECT_VIDEO_EXT_RE.test(videoUrl!) &&
      !isExternalVideoHost(embed.url) &&
      !isExternalVideoHost(videoUrl);

    if (isDirectPlayable && videoUrl) {
      return {
        item: {
          url: videoUrl,
          kind: "video",
          thumbnailUrl: embed.thumbnail?.url,
          providerName: embed.provider?.name,
          title: embed.title,
          externalUrl: embed.url,
          width: embed.video?.width,
          height: embed.video?.height,
        },
        sourceUrl: embed.url ?? videoUrl,
      };
    }

    return {
      item: {
        url: pageUrl,
        kind: "external-video",
        externalUrl: pageUrl,
        thumbnailUrl: embed.thumbnail?.url ?? embed.image?.url,
        providerName: embed.provider?.name ?? inferProviderFromUrl(pageUrl),
        title: embed.title ?? embed.description?.slice(0, 120),
        width: embed.thumbnail?.width ?? embed.video?.width,
        height: embed.thumbnail?.height ?? embed.video?.height,
      },
      sourceUrl: embed.url ?? pageUrl,
    };
  }

  // Direct image embeds
  if (embedType === "image" || Boolean(embed.image?.url)) {
    const imageUrl = embed.image?.url ?? embed.thumbnail?.url ?? embed.url;
    if (!imageUrl) return {};
    return {
      item: {
        url: imageUrl,
        kind: "image",
        thumbnailUrl: embed.thumbnail?.url,
        externalUrl: embed.url,
        width: embed.image?.width ?? embed.thumbnail?.width,
        height: embed.image?.height ?? embed.thumbnail?.height,
      },
      sourceUrl: embed.url ?? imageUrl,
    };
  }

  return {};
}

function extractMessageMediaAndContent(raw: APIMessage): {
  content: string;
  mediaItems: MediaItem[];
  mediaType: MediaType;
} {
  const mediaItems: MediaItem[] = [];
  const seenUrls = new Set<string>();
  const embedSourceUrls = new Set<string>();

  for (const attachment of raw.attachments ?? []) {
    const contentType = attachment.content_type?.toLowerCase() ?? "";
    const isVideo =
      contentType.startsWith("video/") ||
      DIRECT_VIDEO_EXT_RE.test(attachment.filename) ||
      DIRECT_VIDEO_EXT_RE.test(attachment.url);
    const isImage =
      !isVideo &&
      (contentType.startsWith("image/") ||
        IMAGE_EXT_RE.test(attachment.filename) ||
        IMAGE_EXT_RE.test(attachment.url));

    if (!isVideo && !isImage) {
      continue;
    }

    if (seenUrls.has(attachment.url)) {
      continue;
    }
    seenUrls.add(attachment.url);

    mediaItems.push({
      url: attachment.url,
      kind: isVideo ? "video" : "image",
      contentType: attachment.content_type ?? undefined,
      filename: attachment.filename,
      sizeBytes: attachment.size,
      width: attachment.width ?? undefined,
      height: attachment.height ?? undefined,
    });
  }

  for (const embed of raw.embeds ?? []) {
    const { item, sourceUrl } = extractEmbedMediaItem(embed);
    if (!item || !item.url || seenUrls.has(item.url)) {
      continue;
    }
    seenUrls.add(item.url);
    if (sourceUrl) {
      embedSourceUrls.add(sourceUrl.trim());
    }
    embedSourceUrls.add(item.url.trim());
    mediaItems.push(item);
  }

  let content = raw.content ?? "";
  const trimmedContent = content.trim();
  if (trimmedContent.length > 0 && embedSourceUrls.has(trimmedContent)) {
    content = "";
  }

  let mediaType: MediaType = "text";
  if (mediaItems.some((item) => classifyMediaItem(item) === "video")) {
    mediaType = "video";
  } else if (mediaItems.some((item) => classifyMediaItem(item) === "picture")) {
    mediaType = "picture";
  }

  return { content, mediaItems, mediaType };
}

export function extractReplyReference(
  raw: APIMessage,
  guildId: string | undefined,
  fallbackChannelId: string,
): RewindReplyReference | null {
  if (raw.type !== MessageType.Reply) {
    return null;
  }

  const refId = raw.message_reference?.message_id;
  const refChannelId = raw.message_reference?.channel_id ?? fallbackChannelId;
  const refGuildId = raw.message_reference?.guild_id ?? guildId;

  if (raw.referenced_message === null) {
    return {
      status: "deleted",
      ...(refId ? { id: refId } : {}),
      ...(refChannelId ? { channelId: refChannelId } : {}),
    };
  }

  if (raw.referenced_message === undefined) {
    return {
      status: "unavailable",
      ...(refId ? { id: refId } : {}),
      ...(refChannelId ? { channelId: refChannelId } : {}),
    };
  }

  const ref = raw.referenced_message;
  if (ref.author?.bot === true || Boolean(ref.webhook_id)) {
    return null;
  }

  const { content, mediaItems } = extractMessageMediaAndContent(ref);

  let mediaKind: ReplyMediaKind | undefined;
  let thumbnailUrl: string | undefined;

  const gifvItem = mediaItems.find((item) => item.kind === "gifv");
  const videoItem = mediaItems.find(
    (item) =>
      item.kind === "video" ||
      item.kind === "external-video" ||
      classifyMediaItem(item) === "video",
  );
  const pictureItem = mediaItems.find((item) => classifyMediaItem(item) === "picture");

  if (gifvItem) {
    mediaKind = "gif";
    thumbnailUrl =
      gifvItem.thumbnailUrl ??
      (!/\.(mp4|webm)(?:$|\?)/i.test(gifvItem.url) ? gifvItem.url : undefined);
  } else if (videoItem) {
    mediaKind = "video";
    thumbnailUrl = videoItem.thumbnailUrl;
  } else if (pictureItem) {
    mediaKind = "image";
    thumbnailUrl = pictureItem.thumbnailUrl ?? pictureItem.url;
  } else if ((ref.attachments?.length ?? 0) > 0 || (ref.sticker_items?.length ?? 0) > 0) {
    mediaKind = "attachment";
  }

  const targetChannelId = ref.channel_id ?? refChannelId;

  return {
    status: "ok",
    id: ref.id,
    channelId: targetChannelId,
    authorId: ref.author.id,
    authorName: ref.author.global_name ?? ref.author.username,
    authorAvatarUrl: buildUserAvatarUrl(ref.author.id, ref.author.avatar, ref.author.discriminator),
    content,
    ...(mediaKind ? { mediaKind } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    jumpUrl: `https://discord.com/channels/${refGuildId ?? "@me"}/${targetChannelId}/${ref.id}`,
  };
}

export function normalizeDiscordMessage(
  raw: APIMessage,
  guildId: string | undefined,
  channelId: string,
): RewindMessage {
  const { content, mediaItems, mediaType } = extractMessageMediaAndContent(raw);

  const reactions: MessageReaction[] = (raw.reactions ?? []).map((reaction) => {
    if (reaction.emoji.id) {
      return {
        emoji: `:${reaction.emoji.name ?? "emoji"}:`,
        count: reaction.count,
        emojiId: reaction.emoji.id,
        animated: Boolean(reaction.emoji.animated),
      };
    }
    return {
      emoji: reaction.emoji.name ?? "✨",
      count: reaction.count,
    };
  });

  const reactionCount = reactions.reduce((sum, r) => sum + r.count, 0);

  return {
    id: raw.id,
    channelId,
    authorId: raw.author.id,
    authorName: raw.author.global_name ?? raw.author.username,
    authorAvatarUrl: buildUserAvatarUrl(raw.author.id, raw.author.avatar, raw.author.discriminator),
    authorIsBot: Boolean(raw.author.bot),
    content,
    timestamp: raw.timestamp,
    reactionCount,
    reactions,
    mediaType,
    mediaItems,
    jumpUrl: `https://discord.com/channels/${guildId ?? "@me"}/${channelId}/${raw.id}`,
    replyTo: extractReplyReference(raw, guildId, channelId),
  };
}
