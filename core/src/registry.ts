import type {
  CategoryContext,
  CategoryDefinition,
  CategoryResult,
  MediaItem,
  MediaType,
  RewindMessage,
  RewindSnapshot,
  SenderSpotlightItem,
} from "./types.js";

export interface RawAttachmentLike {
  content_type?: string | null;
  filename?: string | null;
  url?: string | null;
}

export interface RawEmbedLike {
  type?: string | null;
  video?: { url?: string | null } | null;
  image?: { url?: string | null } | null;
  thumbnail?: { url?: string | null } | null;
}

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|avi|mkv)(?:$|\?)/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp)(?:$|\?)/i;

export type MediaItemKind = "picture" | "video" | "other";

export function classifyMediaItem(
  item: Pick<MediaItem, "kind" | "contentType" | "filename" | "url">,
): MediaItemKind {
  if (item.kind === "image" || item.kind === "gifv") {
    return "picture";
  }
  if (item.kind === "video" || item.kind === "external-video") {
    return "video";
  }

  const contentType = item.contentType?.toLowerCase() ?? "";
  if (
    contentType.startsWith("video/") ||
    VIDEO_EXT_RE.test(item.filename ?? "") ||
    VIDEO_EXT_RE.test(item.url ?? "")
  ) {
    return "video";
  }

  if (
    contentType.startsWith("image/") ||
    IMAGE_EXT_RE.test(item.filename ?? "") ||
    IMAGE_EXT_RE.test(item.url ?? "")
  ) {
    return "picture";
  }

  return "other";
}

/**
 * Exclusive primary media classification:
 * video > picture > text
 */
export function classifyMessageMedia(
  attachments: readonly RawAttachmentLike[],
  embeds: readonly RawEmbedLike[],
): MediaType {
  const hasVideoAttachment = attachments.some(
    (a) =>
      (a.content_type?.toLowerCase().startsWith("video/") ?? false) ||
      VIDEO_EXT_RE.test(a.filename ?? "") ||
      VIDEO_EXT_RE.test(a.url ?? ""),
  );
  const hasVideoEmbed = embeds.some(
    (e) => e.type !== "gifv" && (e.type === "video" || Boolean(e.video?.url)),
  );
  if (hasVideoAttachment || hasVideoEmbed) {
    return "video";
  }

  const hasImageAttachment = attachments.some(
    (a) =>
      (a.content_type?.toLowerCase().startsWith("image/") ?? false) ||
      IMAGE_EXT_RE.test(a.filename ?? "") ||
      IMAGE_EXT_RE.test(a.url ?? ""),
  );
  const hasImageEmbed = embeds.some(
    (e) => e.type === "image" || e.type === "gifv" || Boolean(e.image?.url),
  );
  if (hasImageAttachment || hasImageEmbed) {
    return "picture";
  }

  return "text";
}

/**
 * Sort by reaction count descending; break ties (or 0 reactions) by oldest message first.
 */
export function compareByReactionsThenOldest(a: RewindMessage, b: RewindMessage): number {
  if (b.reactionCount !== a.reactionCount) {
    return b.reactionCount - a.reactionCount;
  }
  const timeDiff = Date.parse(a.timestamp) - Date.parse(b.timestamp);
  if (timeDiff !== 0) {
    return timeDiff;
  }
  return a.id.localeCompare(b.id);
}

export class CategoryRegistry {
  private readonly categories = new Map<string, CategoryDefinition>();

  register(category: CategoryDefinition): this {
    if (this.categories.has(category.id)) {
      throw new Error(`Category "${category.id}" is already registered.`);
    }
    this.categories.set(category.id, category);
    return this;
  }

  list(): CategoryDefinition[] {
    return Array.from(this.categories.values());
  }

  runAll(messages: readonly RewindMessage[], context: CategoryContext): CategoryResult[] {
    const humanMessages = messages.filter((m) => !m.authorIsBot);
    return this.list().map((category) => category.compute(humanMessages, context));
  }
}

function buildTopMediaCategory(
  id: string,
  title: string,
  description: string,
  mediaType: MediaType,
  limit = 10,
): CategoryDefinition {
  return {
    id,
    title,
    description,
    compute(messages) {
      const projected: RewindMessage[] = [];

      for (const message of messages) {
        if (mediaType === "text") {
          const hasMediaAttachment = message.mediaItems.some((item) => {
            const kind = classifyMediaItem(item);
            return kind === "picture" || kind === "video";
          });
          const isTextOnly =
            message.mediaItems.length === 0 ? message.mediaType === "text" : !hasMediaAttachment;
          if (isTextOnly && message.content.trim().length > 0) {
            projected.push(message);
          }
          continue;
        }

        const matchingItems = message.mediaItems.filter(
          (item) => classifyMediaItem(item) === mediaType,
        );
        if (matchingItems.length > 0) {
          projected.push({
            ...message,
            mediaType,
            mediaItems: matchingItems,
          });
        } else if (message.mediaItems.length === 0 && message.mediaType === mediaType) {
          projected.push(message);
        }
      }

      const filtered = projected.sort(compareByReactionsThenOldest).slice(0, limit);

      return {
        id,
        title,
        description,
        kind: "ranked-messages",
        items: filtered.map((message, idx) => ({
          rank: idx + 1,
          message,
        })),
      };
    },
  };
}

function buildSenderSpotlightCategory(
  id: string,
  title: string,
  description: string,
  order: "most" | "least",
  senderLimit = 3,
  highlightsPerSender = 5,
): CategoryDefinition {
  return {
    id,
    title,
    description,
    compute(messages) {
      const byAuthor = new Map<string, RewindMessage[]>();
      for (const message of messages) {
        const list = byAuthor.get(message.authorId);
        if (list) {
          list.push(message);
        } else {
          byAuthor.set(message.authorId, [message]);
        }
      }

      const grouped = Array.from(byAuthor.entries())
        .filter(([, msgs]) => msgs.length >= 1)
        .map(([authorId, msgs]) => {
          const sortedHighlights = [...msgs].sort(compareByReactionsThenOldest);
          const oldestTimestamp = Math.min(...msgs.map((m) => Date.parse(m.timestamp)));
          const first = msgs[0]!;
          return {
            authorId,
            authorName: first.authorName,
            authorAvatarUrl: first.authorAvatarUrl,
            messageCount: msgs.length,
            oldestTimestamp,
            highlights: sortedHighlights.slice(0, highlightsPerSender),
          };
        })
        .sort((a, b) => {
          const countDiff =
            order === "most" ? b.messageCount - a.messageCount : a.messageCount - b.messageCount;
          if (countDiff !== 0) {
            return countDiff;
          }
          return a.oldestTimestamp - b.oldestTimestamp;
        })
        .slice(0, senderLimit);

      const items: SenderSpotlightItem[] = grouped.map((entry, idx) => ({
        rank: idx + 1,
        authorId: entry.authorId,
        authorName: entry.authorName,
        authorAvatarUrl: entry.authorAvatarUrl,
        messageCount: entry.messageCount,
        highlights: entry.highlights,
      }));

      return {
        id,
        title,
        description,
        kind: "sender-spotlight",
        items,
      };
    },
  };
}

export function createDefaultRegistry(): CategoryRegistry {
  return new CategoryRegistry()
    .register(
      buildTopMediaCategory(
        "top-messages",
        "Top 10 Messages",
        "The most-reacted text messages of the year (ties broken by oldest).",
        "text",
        10,
      ),
    )
    .register(
      buildTopMediaCategory(
        "top-pictures",
        "Top 10 Pictures",
        "The most-reacted pictures and GIFs of the year (ties broken by oldest).",
        "picture",
        10,
      ),
    )
    .register(
      buildTopMediaCategory(
        "top-videos",
        "Top 10 Videos",
        "The most-reacted videos of the year (ties broken by oldest).",
        "video",
        10,
      ),
    )
    .register(
      buildSenderSpotlightCategory(
        "top-prolific-senders",
        "Top 3 Most Prolific Senders",
        "The 3 most active members and their top 5 most-reacted messages.",
        "most",
        3,
        5,
      ),
    )
    .register(
      buildSenderSpotlightCategory(
        "bottom-senders",
        "Bottom 3 Message Senders",
        "The 3 quietest active members (at least 1 post) and their top 5 messages.",
        "least",
        3,
        5,
      ),
    );
}

export function buildRewindSnapshot(
  messages: readonly RewindMessage[],
  context: CategoryContext,
  registry: CategoryRegistry = createDefaultRegistry(),
): RewindSnapshot {
  const humanMessages = messages.filter((m) => !m.authorIsBot);
  const uniqueSenders = new Set(humanMessages.map((m) => m.authorId)).size;
  const totalReactions = humanMessages.reduce((sum, m) => sum + m.reactionCount, 0);

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    channelName: context.channelName,
    year: context.year,
    timezone: context.timezone,
    stats: {
      totalMessages: humanMessages.length,
      uniqueSenders,
      totalReactions,
    },
    categories: registry.runAll(humanMessages, context),
  };
}
