import { createHash } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { REST } from "@discordjs/rest";
import {
  classifyMediaItem,
  type CustomEmojiAsset,
  type ResolvedMentions,
  type RewindContextMessage,
  type RewindMessage,
  type RewindSnapshot,
} from "@rewind/core";
import {
  Routes,
  type APIChannel,
  type APIGuildMember,
  type APIMessage,
  type APIRole,
} from "discord-api-types/v10";
import { withTransientRetry } from "./fetcher.js";
import { extractReplyReference } from "./normalize.js";
import { isDiscordCdnUrlExpiring } from "./snowflake.js";

const USER_MENTION_RE = /<@!?(\d{15,22})>/g;
const CHANNEL_MENTION_RE = /<#(\d{15,22})>/g;
const ROLE_MENTION_RE = /<@&(\d{15,22})>/g;
const CUSTOM_EMOJI_RE = /<(a?):([a-zA-Z0-9_]+):(\d{15,22})>/g;

function collectWinningMessages(snapshot: RewindSnapshot): RewindMessage[] {
  const list: RewindMessage[] = [];
  for (const cat of snapshot.categories) {
    if (cat.kind === "ranked-messages") {
      for (const entry of cat.items) {
        list.push(entry.message);
      }
    } else {
      for (const entry of cat.items) {
        for (const highlight of entry.highlights) {
          list.push(highlight);
        }
      }
    }
  }
  return list;
}

function getContextMessages(msg: RewindMessage): RewindContextMessage[] {
  return [msg.context?.before, msg.context?.after].filter((c): c is RewindContextMessage =>
    Boolean(c),
  );
}

function inferExtension(url: string, contentType?: string, fallback = "bin"): string {
  const ct = contentType?.toLowerCase().split(";")[0]?.trim() ?? "";
  if (ct === "image/jpeg" || ct === "image/jpg") return "jpg";
  if (ct === "image/png") return "png";
  if (ct === "image/gif") return "gif";
  if (ct === "image/webp") return "webp";
  if (ct === "image/avif") return "avif";
  if (ct === "video/mp4") return "mp4";
  if (ct === "video/webm") return "webm";

  try {
    const pathname = new URL(url).pathname;
    const match = /\.([a-zA-Z0-9]{2,5})$/.exec(pathname);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  } catch {
    // ignore
  }
  return fallback;
}

const ASSET_SUBDIRS = ["avatars", "emojis", "thumbs", "media"] as const;

function isRejectedNonMediaContentType(contentType?: string): boolean {
  const ct = contentType?.toLowerCase().split(";")[0]?.trim() ?? "";
  if (!ct) return false;
  return (
    ct.startsWith("text/") ||
    ct === "application/json" ||
    ct === "application/xhtml+xml" ||
    ct === "application/xml"
  );
}

async function writeFileAtomic(
  destDir: string,
  filename: string,
  data: Uint8Array,
): Promise<string> {
  await mkdir(destDir, { recursive: true });
  const finalPath = path.join(destDir, filename);
  const tmpPath = path.join(
    destDir,
    `${filename}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  try {
    await writeFile(tmpPath, data);
    await rename(tmpPath, finalPath);
    return finalPath;
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

export async function pruneStaleAssets(
  assetsRootDir: string,
  keptFiles: ReadonlySet<string>,
): Promise<void> {
  for (const subdir of ASSET_SUBDIRS) {
    const dirPath = path.join(assetsRootDir, subdir);
    let entries;
    try {
      entries = await readdir(dirPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.resolve(dirPath, entry.name);
      if (!keptFiles.has(fullPath)) {
        await rm(fullPath, { force: true });
      }
    }
  }
}

async function downloadAsset(
  url: string,
  destDir: string,
  baseName: string,
  maxBytes: number,
  fallbackExt: string,
): Promise<{ filename: string; filePath: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return null;
    }

    const contentLengthHeader = res.headers.get("content-length");
    if (contentLengthHeader) {
      const expected = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(expected) && expected > maxBytes) {
        return null;
      }
    }

    const contentType = res.headers.get("content-type") ?? undefined;
    if (isRejectedNonMediaContentType(contentType)) {
      return null;
    }

    const ext = inferExtension(url, contentType, fallbackExt);
    const filename = `${baseName}.${ext}`;

    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = res.body?.getReader();
    if (!reader) {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > maxBytes) return null;
      const filePath = await writeFileAtomic(destDir, filename, buf);
      return { filename, filePath };
    }

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    }

    const combined = Buffer.concat(chunks);
    const filePath = await writeFileAtomic(destDir, filename, combined);
    return { filename, filePath };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function hashUrl(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 16);
}

export interface EnrichSnapshotOptions {
  rest?: REST;
  guildId?: string;
  channelId: string;
  token: string;
  snapshotDir: string;
  publicDataBaseUrl?: string;
  mediaMaxBytes: number;
  warnings: string[];
}

export async function enrichAndDownloadWinningSnapshot(
  snapshot: RewindSnapshot,
  options: EnrichSnapshotOptions,
): Promise<RewindSnapshot> {
  const { rest, guildId, channelId, token, snapshotDir, mediaMaxBytes, warnings } = options;
  const winningMessages = collectWinningMessages(snapshot);
  const dataBase = (options.publicDataBaseUrl?.trim() || "./data").replace(/\/+$/, "");
  const publicAssetsBase = `${dataBase}/rewinds/${token}/assets`;
  const assetsRootDir = path.join(snapshotDir, "assets");

  // Ensure assets root exists without deleting it (prevents watcher/serving races during live refresh)
  await mkdir(assetsRootDir, { recursive: true });

  // Step A: Refresh expiring Discord CDN video URLs, backfill legacy replyTo, and refresh expiring reply thumbnails
  if (rest) {
    const messagesToFetch = new Map<
      string,
      {
        channelId: string;
        needsVideoRefresh: boolean;
        needsReplyBackfill: boolean;
        needsReplyThumbRefresh: boolean;
      }
    >();

    for (const msg of winningMessages) {
      const hasExpiringVideo = msg.mediaItems.some(
        (item) =>
          (item.kind === "video" ||
            (classifyMediaItem(item) === "video" && item.kind !== "external-video")) &&
          isDiscordCdnUrlExpiring(item.url),
      );
      const needsReplyBackfill = msg.replyTo === undefined;
      const needsReplyThumbRefresh =
        msg.replyTo?.status === "ok" &&
        Boolean(msg.replyTo.thumbnailUrl) &&
        isDiscordCdnUrlExpiring(msg.replyTo.thumbnailUrl!);

      if (hasExpiringVideo || needsReplyBackfill || needsReplyThumbRefresh) {
        const existing = messagesToFetch.get(msg.id);
        if (existing) {
          existing.needsVideoRefresh ||= hasExpiringVideo;
          existing.needsReplyBackfill ||= needsReplyBackfill;
          existing.needsReplyThumbRefresh ||= needsReplyThumbRefresh;
        } else {
          messagesToFetch.set(msg.id, {
            channelId: msg.channelId ?? channelId,
            needsVideoRefresh: hasExpiringVideo,
            needsReplyBackfill,
            needsReplyThumbRefresh,
          });
        }
      }
    }

    for (const [msgId, fetchInfo] of messagesToFetch.entries()) {
      try {
        const fresh = (await withTransientRetry(() =>
          rest.get(Routes.channelMessage(fetchInfo.channelId, msgId)),
        )) as APIMessage;
        const freshAttachments = fresh.attachments ?? [];
        const extractedReply =
          fetchInfo.needsReplyBackfill || fetchInfo.needsReplyThumbRefresh
            ? extractReplyReference(fresh, guildId, fetchInfo.channelId)
            : undefined;

        for (const msg of winningMessages) {
          if (msg.id !== msgId) continue;
          if (fetchInfo.needsVideoRefresh && freshAttachments.length > 0) {
            for (const item of msg.mediaItems) {
              if (item.kind === "external-video") continue;
              const match =
                freshAttachments.find((a) => item.filename && a.filename === item.filename) ??
                freshAttachments.find((a) => a.content_type === item.contentType);
              if (match?.url) {
                item.url = match.url;
              }
            }
          }
          if (fetchInfo.needsReplyBackfill || fetchInfo.needsReplyThumbRefresh) {
            msg.replyTo = extractedReply;
            if (fetchInfo.needsReplyBackfill && extractedReply && msg.context?.before) {
              delete msg.context.before;
              if (!msg.context.after) {
                delete msg.context;
              }
            }
          }
        }
      } catch {
        if (fetchInfo.needsVideoRefresh) {
          warnings.push(
            `Could not refresh video URL for message ${msgId} (may have been deleted).`,
          );
        }
      }
    }
  }

  // Step B: Resolve server nicknames, guild avatars, and mentions for winning messages
  const userIds = new Set<string>();
  const channelIds = new Set<string>();
  const roleIds = new Set<string>();
  const customEmojisMap: Record<string, CustomEmojiAsset> = {};

  for (const cat of snapshot.categories) {
    if (cat.kind === "sender-spotlight") {
      for (const sender of cat.items) {
        userIds.add(sender.authorId);
      }
    } else if (cat.kind === "emote-spotlight") {
      for (const emote of cat.items) {
        if (emote.emojiId && !customEmojisMap[emote.emojiId]) {
          const animated = Boolean(emote.animated);
          customEmojisMap[emote.emojiId] = {
            id: emote.emojiId,
            name: emote.emoji.replace(/^:|:$/g, "") || "emoji",
            animated,
            url: `https://cdn.discordapp.com/emojis/${emote.emojiId}.${animated ? "gif" : "webp"}?size=128`,
          };
        }
      }
    }
  }

  const scanContentTokens = (content: string) => {
    for (const match of content.matchAll(USER_MENTION_RE)) {
      if (match[1]) userIds.add(match[1]);
    }
    for (const match of content.matchAll(CHANNEL_MENTION_RE)) {
      if (match[1]) channelIds.add(match[1]);
    }
    for (const match of content.matchAll(ROLE_MENTION_RE)) {
      if (match[1]) roleIds.add(match[1]);
    }
    for (const match of content.matchAll(CUSTOM_EMOJI_RE)) {
      const animated = match[1] === "a";
      const name = match[2] ?? "emoji";
      const id = match[3];
      if (id && !customEmojisMap[id]) {
        customEmojisMap[id] = {
          id,
          name,
          animated,
          url: `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "webp"}?size=128`,
        };
      }
    }
  };

  for (const msg of winningMessages) {
    userIds.add(msg.authorId);
    scanContentTokens(msg.content);
    if (msg.replyTo?.status === "ok") {
      if (msg.replyTo.authorId) {
        userIds.add(msg.replyTo.authorId);
      }
      if (msg.replyTo.content) {
        scanContentTokens(msg.replyTo.content);
      }
    }
    for (const ctx of getContextMessages(msg)) {
      userIds.add(ctx.authorId);
      scanContentTokens(ctx.content);
    }
    for (const reaction of msg.reactions ?? []) {
      if (reaction.emojiId && !customEmojisMap[reaction.emojiId]) {
        const animated = Boolean(reaction.animated);
        customEmojisMap[reaction.emojiId] = {
          id: reaction.emojiId,
          name: reaction.emoji.replace(/^:|:$/g, "") || "emoji",
          animated,
          url: `https://cdn.discordapp.com/emojis/${reaction.emojiId}.${animated ? "gif" : "webp"}?size=128`,
        };
      }
    }
  }

  const resolvedMentions: ResolvedMentions = {
    users: {},
    channels: {},
    roles: {},
  };

  // Pre-seed user names from known winning authors & replied-to authors
  for (const msg of winningMessages) {
    if (!resolvedMentions.users[msg.authorId]) {
      resolvedMentions.users[msg.authorId] = msg.authorName;
    }
    if (msg.replyTo?.status === "ok" && msg.replyTo.authorId && msg.replyTo.authorName) {
      if (!resolvedMentions.users[msg.replyTo.authorId]) {
        resolvedMentions.users[msg.replyTo.authorId] = msg.replyTo.authorName;
      }
    }
    for (const ctx of getContextMessages(msg)) {
      if (!resolvedMentions.users[ctx.authorId]) {
        resolvedMentions.users[ctx.authorId] = ctx.authorName;
      }
    }
  }

  const preferredAvatars = new Map<string, string>();
  for (const msg of winningMessages) {
    if (msg.authorAvatarUrl && !preferredAvatars.has(msg.authorId)) {
      preferredAvatars.set(msg.authorId, msg.authorAvatarUrl);
    }
    if (msg.replyTo?.status === "ok" && msg.replyTo.authorId && msg.replyTo.authorAvatarUrl) {
      if (!preferredAvatars.has(msg.replyTo.authorId)) {
        preferredAvatars.set(msg.replyTo.authorId, msg.replyTo.authorAvatarUrl);
      }
    }
    for (const ctx of getContextMessages(msg)) {
      if (ctx.authorAvatarUrl && !preferredAvatars.has(ctx.authorId)) {
        preferredAvatars.set(ctx.authorId, ctx.authorAvatarUrl);
      }
    }
  }

  if (rest && guildId) {
    if (channelIds.size > 0) {
      try {
        const guildChannels = (await withTransientRetry(() =>
          rest.get(Routes.guildChannels(guildId)),
        )) as APIChannel[];
        for (const ch of guildChannels) {
          if (channelIds.has(ch.id) && "name" in ch && typeof ch.name === "string") {
            resolvedMentions.channels[ch.id] = ch.name;
          }
        }
      } catch {
        warnings.push("Could not resolve guild channel mentions.");
      }
    }

    if (roleIds.size > 0) {
      try {
        const guildRoles = (await withTransientRetry(() =>
          rest.get(Routes.guildRoles(guildId)),
        )) as APIRole[];
        for (const role of guildRoles) {
          if (roleIds.has(role.id)) {
            resolvedMentions.roles[role.id] = role.name;
          }
        }
      } catch {
        warnings.push("Could not resolve guild role mentions.");
      }
    }

    // Lookup guild members for winning authors & mentioned users (no Server Members Intent needed)
    const userIdList = Array.from(userIds);
    const concurrency = 4;
    for (let i = 0; i < userIdList.length; i += concurrency) {
      const slice = userIdList.slice(i, i + concurrency);
      await Promise.all(
        slice.map(async (uid) => {
          try {
            const member = (await withTransientRetry(() =>
              rest.get(Routes.guildMember(guildId, uid)),
            )) as APIGuildMember;
            const displayName = member.nick ?? member.user?.global_name ?? member.user?.username;
            if (displayName) {
              resolvedMentions.users[uid] = displayName;
            }
            if (member.avatar) {
              const ext = member.avatar.startsWith("a_") ? "gif" : "png";
              preferredAvatars.set(
                uid,
                `https://cdn.discordapp.com/guilds/${guildId}/users/${uid}/avatars/${member.avatar}.${ext}?size=128`,
              );
            } else if (member.user?.avatar) {
              const ext = member.user.avatar.startsWith("a_") ? "gif" : "png";
              preferredAvatars.set(
                uid,
                `https://cdn.discordapp.com/avatars/${uid}/${member.user.avatar}.${ext}?size=128`,
              );
            }
          } catch {
            // User may have left the server; keep fallback global_name/username
          }
        }),
      );
    }

    // Apply resolved server nicknames back to winning messages, replies, & sender spotlights
    for (const msg of winningMessages) {
      const resolved = resolvedMentions.users[msg.authorId];
      if (resolved) {
        msg.authorName = resolved;
      }
      if (msg.replyTo?.status === "ok" && msg.replyTo.authorId) {
        const resolvedReplyAuthor = resolvedMentions.users[msg.replyTo.authorId];
        if (resolvedReplyAuthor) {
          msg.replyTo.authorName = resolvedReplyAuthor;
        }
      }
      for (const ctx of getContextMessages(msg)) {
        const resolvedCtxAuthor = resolvedMentions.users[ctx.authorId];
        if (resolvedCtxAuthor) {
          ctx.authorName = resolvedCtxAuthor;
        }
      }
    }
    for (const cat of snapshot.categories) {
      if (cat.kind === "sender-spotlight") {
        for (const sender of cat.items) {
          const resolved = resolvedMentions.users[sender.authorId];
          if (resolved) {
            sender.authorName = resolved;
          }
        }
      }
    }
  }

  // Step C: Download small local assets (pictures, gifv clips, external video thumbs, avatars, emojis)
  const downloadedMedia = new Map<string, string>();
  const downloadedThumbs = new Map<string, string>();
  const downloadedAvatars = new Map<string, string>();
  const keptFiles = new Set<string>();

  // 1. Avatars
  for (const [uid, avatarUrl] of preferredAvatars.entries()) {
    const result = await downloadAsset(
      avatarUrl,
      path.join(assetsRootDir, "avatars"),
      uid,
      mediaMaxBytes,
      "png",
    );
    if (result) {
      keptFiles.add(path.resolve(result.filePath));
      downloadedAvatars.set(uid, `${publicAssetsBase}/avatars/${result.filename}`);
    }
  }

  for (const msg of winningMessages) {
    const localAvatar = downloadedAvatars.get(msg.authorId);
    if (localAvatar) {
      msg.authorAvatarUrl = localAvatar;
    }
    if (msg.replyTo?.status === "ok" && msg.replyTo.authorId) {
      const localReplyAvatar = downloadedAvatars.get(msg.replyTo.authorId);
      if (localReplyAvatar) {
        msg.replyTo.authorAvatarUrl = localReplyAvatar;
      }
    }
    for (const ctx of getContextMessages(msg)) {
      const localCtxAvatar = downloadedAvatars.get(ctx.authorId);
      if (localCtxAvatar) {
        ctx.authorAvatarUrl = localCtxAvatar;
      }
    }
  }
  for (const cat of snapshot.categories) {
    if (cat.kind === "sender-spotlight") {
      for (const sender of cat.items) {
        const localAvatar = downloadedAvatars.get(sender.authorId);
        if (localAvatar) {
          sender.authorAvatarUrl = localAvatar;
        }
      }
    }
  }

  // 2. Custom emojis (reactions + inline text)
  for (const emojiAsset of Object.values(customEmojisMap)) {
    const result = await downloadAsset(
      emojiAsset.url,
      path.join(assetsRootDir, "emojis"),
      emojiAsset.id,
      mediaMaxBytes,
      emojiAsset.animated ? "gif" : "webp",
    );
    if (result) {
      keptFiles.add(path.resolve(result.filePath));
      emojiAsset.localPath = `${publicAssetsBase}/emojis/${result.filename}`;
    }
  }

  for (const msg of winningMessages) {
    for (const reaction of msg.reactions ?? []) {
      if (reaction.emojiId) {
        const asset = customEmojisMap[reaction.emojiId];
        if (asset?.localPath) {
          reaction.localIconPath = asset.localPath;
        }
      }
    }
  }

  for (const cat of snapshot.categories) {
    if (cat.kind === "emote-spotlight") {
      for (const emote of cat.items) {
        if (emote.emojiId) {
          const asset = customEmojisMap[emote.emojiId];
          if (asset?.localPath) {
            emote.localIconPath = asset.localPath;
          }
        }
      }
    }
  }

  // 3. Winning pictures, gifv clips, and external video thumbnails (NEVER native videos)
  for (const msg of winningMessages) {
    for (const item of msg.mediaItems) {
      const kind = classifyMediaItem(item);

      if (item.kind === "external-video") {
        if (item.thumbnailUrl) {
          let localThumb = downloadedThumbs.get(item.thumbnailUrl);
          if (!localThumb) {
            const result = await downloadAsset(
              item.thumbnailUrl,
              path.join(assetsRootDir, "thumbs"),
              hashUrl(item.thumbnailUrl),
              mediaMaxBytes,
              "jpg",
            );
            if (result) {
              keptFiles.add(path.resolve(result.filePath));
              localThumb = `${publicAssetsBase}/thumbs/${result.filename}`;
              downloadedThumbs.set(item.thumbnailUrl, localThumb);
            }
          }
          if (localThumb) {
            item.thumbnailLocalPath = localThumb;
          }
        }
        continue;
      }

      if (kind === "picture") {
        let localPath = downloadedMedia.get(item.url);
        if (!localPath) {
          const fallbackExt = item.kind === "gifv" ? "mp4" : "jpg";
          const result = await downloadAsset(
            item.url,
            path.join(assetsRootDir, "media"),
            hashUrl(item.url),
            mediaMaxBytes,
            fallbackExt,
          );
          if (result) {
            keptFiles.add(path.resolve(result.filePath));
            localPath = `${publicAssetsBase}/media/${result.filename}`;
            downloadedMedia.set(item.url, localPath);
          }
        }
        if (localPath) {
          item.localPath = localPath;
        }
      }
    }

    if (msg.replyTo?.status === "ok" && msg.replyTo.thumbnailUrl) {
      let localThumb = downloadedThumbs.get(msg.replyTo.thumbnailUrl);
      if (!localThumb) {
        const result = await downloadAsset(
          msg.replyTo.thumbnailUrl,
          path.join(assetsRootDir, "thumbs"),
          hashUrl(msg.replyTo.thumbnailUrl),
          mediaMaxBytes,
          "jpg",
        );
        if (result) {
          keptFiles.add(path.resolve(result.filePath));
          localThumb = `${publicAssetsBase}/thumbs/${result.filename}`;
          downloadedThumbs.set(msg.replyTo.thumbnailUrl, localThumb);
        }
      }
      if (localThumb) {
        msg.replyTo.thumbnailLocalPath = localThumb;
      }
    }
  }

  await pruneStaleAssets(assetsRootDir, keptFiles);

  snapshot.resolvedMentions = resolvedMentions;
  snapshot.customEmojis = customEmojisMap;
  return snapshot;
}
