export type MediaType = "text" | "picture" | "video";

export type MediaItemKindHint = "image" | "gifv" | "video" | "external-video";

export interface MediaItem {
  url: string;
  localPath?: string;
  kind?: MediaItemKindHint;
  contentType?: string;
  filename?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  thumbnailUrl?: string;
  thumbnailLocalPath?: string;
  providerName?: string;
  title?: string;
  externalUrl?: string;
}

export interface MessageReaction {
  emoji: string;
  count: number;
  emojiId?: string;
  animated?: boolean;
  localIconPath?: string;
}

export interface CustomEmojiAsset {
  id: string;
  name: string;
  animated?: boolean;
  url: string;
  localPath?: string;
}

export interface ResolvedMentions {
  users: Record<string, string>;
  channels: Record<string, string>;
  roles: Record<string, string>;
}

export type ReplyMediaKind = "image" | "video" | "gif" | "attachment";

export interface RewindReplyReference {
  id?: string;
  channelId?: string;
  status: "ok" | "deleted" | "unavailable";
  authorId?: string;
  authorName?: string;
  authorAvatarUrl?: string;
  content?: string;
  mediaKind?: ReplyMediaKind;
  thumbnailUrl?: string;
  thumbnailLocalPath?: string;
  jumpUrl?: string;
}

export interface RewindContextMessage {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  content: string;
  timestamp: string;
  mediaKind?: ReplyMediaKind;
}

export interface RewindMessageContext {
  before?: RewindContextMessage;
  after?: RewindContextMessage;
}

export interface RewindMessage {
  id: string;
  channelId?: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  authorIsBot: boolean;
  content: string;
  timestamp: string;
  reactionCount: number;
  reactions?: MessageReaction[];
  mediaType: MediaType;
  mediaItems: MediaItem[];
  jumpUrl: string;
  replyTo?: RewindReplyReference | null;
  context?: RewindMessageContext;
}

export interface RankedMessageItem {
  rank: number;
  message: RewindMessage;
}

export interface SenderSpotlightItem {
  rank: number;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  messageCount: number;
  highlights: RewindMessage[];
}

export interface EmoteSpotlightItem {
  rank: number;
  emoteKey: string;
  emoji: string;
  emojiId?: string;
  animated?: boolean;
  localIconPath?: string;
  totalCount: number;
  messageCount: number;
  highlights: RewindMessage[];
}

export type CategoryResult =
  | {
      id: string;
      title: string;
      description: string;
      kind: "ranked-messages";
      items: RankedMessageItem[];
    }
  | {
      id: string;
      title: string;
      description: string;
      kind: "sender-spotlight";
      items: SenderSpotlightItem[];
    }
  | {
      id: string;
      title: string;
      description: string;
      kind: "emote-spotlight";
      items: EmoteSpotlightItem[];
    };

export interface CategoryContext {
  year: number;
  timezone: string;
  channelName: string;
}

export interface CategoryDefinition {
  id: string;
  title: string;
  description: string;
  compute(messages: readonly RewindMessage[], context: CategoryContext): CategoryResult;
}

export interface RewindSnapshot {
  version: 1;
  generatedAt: string;
  channelName: string;
  year: number;
  timezone: string;
  stats: {
    totalMessages: number;
    uniqueSenders: number;
    totalReactions: number;
  };
  categories: CategoryResult[];
  customEmojis?: Record<string, CustomEmojiAsset>;
  resolvedMentions?: ResolvedMentions;
}
