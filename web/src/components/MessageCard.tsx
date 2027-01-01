import { useCallback, useEffect, useRef, useState } from "react";
import {
  classifyMediaItem,
  getReactionEmoteKey,
  type CustomEmojiAsset,
  type MediaItem,
  type MessageReaction,
  type RewindMessage,
} from "@rewind/core";
import { getInitialBrokenMediaIndices, getPlayableVideoSrc } from "../story/storyEngine";
import { resolveExternalVideoEmbed } from "../story/externalVideoEmbed";
import { DiscordText } from "./DiscordText";
import { resolveVisibleMessageContext } from "./MessageContext";
import { ReplyPreview } from "./ReplyPreview";
import { useSnapshotAssets } from "./SnapshotAssetsContext";
import { SyncedExternalVideoPlayer } from "./SyncedExternalVideoPlayer";
import { TwitterEmbedPlayer } from "./TwitterEmbedPlayer";
import { InlineCompactCard } from "./context/InlineCompactCard";

const TIMESTAMP_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return TIMESTAMP_FORMATTER.format(date);
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function getRankClass(rank: number): string {
  if (rank === 1) return "rank-badge rank-gold";
  if (rank === 2) return "rank-badge rank-silver";
  if (rank === 3) return "rank-badge rank-bronze";
  return "rank-badge";
}

export function isImageItem(item: MediaItem, mediaType: RewindMessage["mediaType"]): boolean {
  const kind = classifyMediaItem(item);
  if (kind === "picture") return true;
  if (kind === "video") return false;
  return mediaType === "picture";
}

export function isLoopingGifvVideo(item: MediaItem, src: string): boolean {
  if (item.kind !== "gifv") return false;
  return (
    (item.contentType?.toLowerCase().startsWith("video/") ?? false) ||
    /\.(mp4|webm)(?:$|\?)/i.test(src)
  );
}

export function resolveCustomEmojiSrc(
  emojiId: string | undefined,
  animated: boolean | undefined,
  localIconPath: string | undefined,
  customEmojis?: Record<string, CustomEmojiAsset>,
): string | undefined {
  if (localIconPath) {
    return localIconPath;
  }
  if (!emojiId) {
    return undefined;
  }
  const asset = customEmojis?.[emojiId];
  if (asset?.localPath) {
    return asset.localPath;
  }
  if (asset?.url) {
    return asset.url;
  }
  return `https://cdn.discordapp.com/emojis/${emojiId}.${animated ? "gif" : "webp"}?size=128`;
}

export function ReactionPill({
  reaction,
  className = "reaction-pill",
  highlighted = false,
}: {
  reaction: MessageReaction;
  className?: string;
  highlighted?: boolean;
}) {
  const { customEmojis } = useSnapshotAssets();
  const [iconFailed, setIconFailed] = useState(false);
  const iconSrc = resolveCustomEmojiSrc(
    reaction.emojiId,
    reaction.animated,
    reaction.localIconPath,
    customEmojis,
  );
  const fullClassName = highlighted ? `${className} reaction-pill-highlighted` : className;

  return (
    <span className={fullClassName} data-highlighted={highlighted ? "true" : undefined}>
      {iconSrc && !iconFailed ? (
        <img
          className="reaction-emoji-img"
          src={iconSrc}
          alt={reaction.emoji}
          title={reaction.emoji}
          onError={() => setIconFailed(true)}
        />
      ) : (
        <span className="reaction-emoji">{reaction.emoji}</span>
      )}
      <span className="reaction-count">{reaction.count}</span>
    </span>
  );
}

export function UnavailableMediaWarning({
  jumpUrl,
  compact = false,
}: {
  jumpUrl?: string;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <div className="media-warning-compact" role="status" aria-label="Attachment unavailable">
        <span className="media-warning-compact-icon" aria-hidden="true">
          ⚠
        </span>
        <div className="video-meta">
          <span className="video-filename">Attachment unavailable</span>
          <span className="video-subtitle">
            This link or embed could not be loaded and may no longer be accessible.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="story-media-warning" role="status" aria-label="Attachment unavailable">
      <span className="story-media-warning-icon" aria-hidden="true">
        ⚠
      </span>
      <p className="story-media-warning-title">Attachment unavailable</p>
      <p className="story-media-warning-sub">
        This link or embed could not be loaded and may no longer be accessible.
      </p>
      {jumpUrl && (
        <a
          className="external-video-link"
          href={jumpUrl}
          target="_blank"
          rel="noreferrer"
          data-story-interactive="true"
        >
          Open in Discord ↗
        </a>
      )}
    </div>
  );
}

export function ExternalVideoCard({
  item,
  compact = false,
  featured = false,
  autoPlay = false,
  isActive = true,
  isPaused = false,
  isMuted = false,
  volume = 1,
  onPlay,
  onAutoplayMutedFallback,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
  onEmbedError,
  onClosePreview,
}: {
  item: MediaItem;
  compact?: boolean;
  featured?: boolean;
  autoPlay?: boolean;
  isActive?: boolean;
  isPaused?: boolean;
  isMuted?: boolean;
  volume?: number;
  onPlay?: () => void;
  onAutoplayMutedFallback?: () => void;
  onVideoProgress?: (ratio: number) => void;
  onVideoEnded?: () => void;
  onVideoError?: () => void;
  onEmbedError?: () => void;
  onClosePreview?: () => void;
}) {
  const href = item.externalUrl ?? item.url;
  const initialMutedRef = useRef(isMuted);
  const embed = resolveExternalVideoEmbed(href, { muted: initialMutedRef.current });
  const thumb = item.thumbnailLocalPath ?? item.thumbnailUrl ?? embed?.fallbackThumbnailUrl;
  const provider = item.providerName ?? embed?.provider ?? "External Video";
  const [isPlaying, setIsPlaying] = useState(() =>
    Boolean(embed && (autoPlay || (!thumb && !compact))),
  );
  const [thumbFailed, setThumbFailed] = useState(false);
  const [embedFailed, setEmbedFailed] = useState(false);

  const canSyncPlayback = Boolean(
    embed?.supportsPlaybackSync &&
    onAutoplayMutedFallback &&
    onVideoProgress &&
    onVideoEnded &&
    onVideoError,
  );

  const isUnresolvableBroken = !embed && (!thumb || thumbFailed);

  const handleEmbedError = useCallback(() => {
    setEmbedFailed(true);
    onEmbedError?.();
  }, [onEmbedError]);

  const handleSyncedVideoError = useCallback(() => {
    setEmbedFailed(true);
    if (onEmbedError) {
      onEmbedError();
    } else {
      onVideoError?.();
    }
  }, [onEmbedError, onVideoError]);

  useEffect(() => {
    if (isUnresolvableBroken) {
      onEmbedError?.();
    }
  }, [isUnresolvableBroken, onEmbedError]);

  const startPlayback = () => {
    if (!embed) return;
    setIsPlaying(true);
    onPlay?.();
  };

  if (embedFailed || isUnresolvableBroken) {
    return <UnavailableMediaWarning compact={compact} />;
  }

  if (embed && isPlaying) {
    return (
      <div
        className={`external-video-card external-video-card-playing${compact ? " external-video-card-compact" : ""}${featured ? " external-video-card-hero" : ""}`}
        data-aspect={embed.aspect}
        data-story-interactive="true"
      >
        <div className="external-video-frame-wrap">
          {embed.playerKind === "twitter" && embed.videoId ? (
            <TwitterEmbedPlayer tweetId={embed.videoId} onError={handleEmbedError} />
          ) : canSyncPlayback &&
            onAutoplayMutedFallback &&
            onVideoProgress &&
            onVideoEnded &&
            onVideoError ? (
            <SyncedExternalVideoPlayer
              embed={embed}
              title={item.title ?? `${provider} video preview`}
              isActive={isActive}
              isPaused={isPaused}
              isMuted={isMuted}
              volume={volume}
              onAutoplayMutedFallback={onAutoplayMutedFallback}
              onVideoProgress={onVideoProgress}
              onVideoEnded={onVideoEnded}
              onVideoError={handleSyncedVideoError}
            />
          ) : (
            <iframe
              className="external-video-iframe"
              src={embed.embedUrl}
              title={item.title ?? `${provider} video preview`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              data-story-interactive="true"
              onError={handleEmbedError}
            />
          )}
        </div>
        <div className="external-video-toolbar">
          <div className="external-video-toolbar-meta">
            <span className="external-video-provider">{provider}</span>
            {item.title && <span className="external-video-toolbar-title">{item.title}</span>}
          </div>
          <div className="external-video-toolbar-actions">
            <a
              className="external-video-link"
              href={href}
              target="_blank"
              rel="noreferrer"
              data-story-interactive="true"
            >
              Open on {provider} ↗
            </a>
            <button
              type="button"
              className="external-video-close-btn"
              onClick={() => {
                setIsPlaying(false);
                onClosePreview?.();
              }}
              aria-label="Close video preview"
              title="Close preview"
              data-story-interactive="true"
            >
              ✕
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`external-video-card${embed ? " external-video-card-playable" : ""}${compact ? " external-video-card-compact" : ""}${featured ? " external-video-card-hero" : ""}`}
      data-aspect={embed?.aspect}
      data-story-interactive="true"
      onClick={embed ? startPlayback : undefined}
    >
      {thumb && !thumbFailed && (
        <img
          className="external-video-thumb"
          src={thumb}
          alt={item.title ?? `${provider} video thumbnail`}
          onError={() => setThumbFailed(true)}
        />
      )}
      {embed && (
        <button
          type="button"
          className="external-video-play-btn"
          aria-label={`Play ${provider} video preview`}
          data-story-interactive="true"
          onClick={(event) => {
            event.stopPropagation();
            startPlayback();
          }}
        >
          <span aria-hidden="true">▶</span>
        </button>
      )}
      <div className="external-video-overlay">
        <span className="external-video-provider">{provider}</span>
        {item.title && <p className="external-video-title">{item.title}</p>}
        <a
          className="external-video-link"
          href={href}
          target="_blank"
          rel="noreferrer"
          data-story-interactive="true"
          onClick={(event) => event.stopPropagation()}
        >
          Open on {provider} ↗
        </a>
      </div>
    </div>
  );
}

export function AuthorAvatar({
  name,
  avatarUrl,
  size = "md",
}: {
  name: string;
  avatarUrl?: string;
  size?: "xs" | "sm" | "md" | "lg";
}) {
  const [failed, setFailed] = useState(false);

  if (avatarUrl && !failed) {
    return (
      <img
        className={`avatar avatar-${size}`}
        src={avatarUrl}
        alt={`${name}'s avatar`}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span className={`avatar avatar-fallback avatar-${size}`} aria-hidden="true">
      {getInitials(name) || "?"}
    </span>
  );
}

export function MessageCard({
  message,
  rank,
  compact = false,
  featured = false,
  highlightEmoteKey,
  onExternalVideoPlay,
}: {
  message: RewindMessage;
  rank?: number;
  compact?: boolean;
  featured?: boolean;
  highlightEmoteKey?: string;
  onExternalVideoPlay?: () => void;
}) {
  const [failedMediaIndices, setFailedMediaIndices] = useState<Set<number>>(() =>
    getInitialBrokenMediaIndices(message),
  );
  const markFailed = useCallback((idx: number) => {
    setFailedMediaIndices((prev) => {
      if (prev.has(idx)) return prev;
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  }, []);
  const rawReactions = message.reactions ?? [];
  const reactions = highlightEmoteKey
    ? [
        ...rawReactions.filter((r) => getReactionEmoteKey(r) === highlightEmoteKey),
        ...rawReactions.filter((r) => getReactionEmoteKey(r) !== highlightEmoteKey),
      ]
    : rawReactions;
  const mediaCountAttr =
    message.mediaItems.length <= 1 ? "1" : message.mediaItems.length === 2 ? "2" : "many";

  const { before: beforeContext, after: afterContext } = resolveVisibleMessageContext(message);

  return (
    <InlineCompactCard
      message={message}
      before={beforeContext}
      after={afterContext}
      compact={compact}
      featured={featured}
    >
      <ReplyPreview replyTo={message.replyTo} variant="compact" />
      <header className="message-header">
        <div className="message-author-group">
          {rank !== undefined && <span className={getRankClass(rank)}>#{rank}</span>}
          <AuthorAvatar
            name={message.authorName}
            avatarUrl={message.authorAvatarUrl}
            size={featured || !compact ? "md" : "sm"}
          />
          <div className="message-author-meta">
            <span className="message-author-name">{message.authorName}</span>
            <time className="message-timestamp" dateTime={message.timestamp}>
              {formatTimestamp(message.timestamp)}
            </time>
          </div>
        </div>
        <a
          className="message-jump-link"
          href={message.jumpUrl}
          target="_blank"
          rel="noreferrer"
          title="Open original message in Discord"
          data-story-interactive="true"
        >
          Jump ↗
        </a>
      </header>

      {message.content.trim().length > 0 && (
        <DiscordText content={message.content} className="message-content" />
      )}

      {message.mediaItems.length > 0 && (
        <div className="message-media-list" data-count={mediaCountAttr}>
          {message.mediaItems.map((item, idx) => {
            if (failedMediaIndices.has(idx)) {
              return <UnavailableMediaWarning key={`${message.id}-missing-${idx}`} compact />;
            }

            if (item.kind === "external-video") {
              return (
                <ExternalVideoCard
                  key={`${message.id}-extvid-${idx}`}
                  item={item}
                  compact={compact}
                  featured={featured}
                  onPlay={onExternalVideoPlay}
                  onEmbedError={() => markFailed(idx)}
                />
              );
            }

            const kind = classifyMediaItem(item);
            const isPicture =
              kind === "picture" || (kind === "other" && message.mediaType === "picture");
            const isVideo = kind === "video" || (kind === "other" && message.mediaType === "video");
            const src = item.localPath ?? item.url;

            if (isPicture) {
              if (isLoopingGifvVideo(item, src)) {
                return (
                  <video
                    key={`${message.id}-gifv-${idx}`}
                    className="media-image"
                    src={src}
                    autoPlay
                    loop
                    muted
                    playsInline
                    onError={() => markFailed(idx)}
                  />
                );
              }
              return (
                <a
                  key={`${message.id}-media-${idx}`}
                  className="media-image-link"
                  href={src}
                  target="_blank"
                  rel="noreferrer"
                  data-story-interactive="true"
                >
                  <img
                    className="media-image"
                    src={src}
                    alt={item.filename ?? message.content ?? "Shared picture"}
                    onError={() => markFailed(idx)}
                  />
                </a>
              );
            }

            if (isVideo) {
              const playableSrc = getPlayableVideoSrc(item);
              if (playableSrc) {
                return (
                  <video
                    key={`${message.id}-video-${idx}`}
                    className="media-video"
                    controls
                    preload="metadata"
                    src={playableSrc}
                    data-story-interactive="true"
                    onError={() => markFailed(idx)}
                  />
                );
              }
              return <UnavailableMediaWarning key={`${message.id}-video-${idx}`} compact />;
            }

            return null;
          })}
        </div>
      )}

      <footer className="message-reactions" aria-label="Reactions">
        {reactions.length > 0 ? (
          reactions.map((reaction) => (
            <ReactionPill
              key={`${reaction.emojiId ?? reaction.emoji}`}
              reaction={reaction}
              className="reaction-pill"
              highlighted={
                highlightEmoteKey !== undefined &&
                getReactionEmoteKey(reaction) === highlightEmoteKey
              }
            />
          ))
        ) : message.reactionCount > 0 ? (
          <span className="reaction-pill">
            <span className="reaction-emoji">✨</span>
            <span className="reaction-count">{message.reactionCount}</span>
          </span>
        ) : (
          <span className="reaction-empty">No reactions</span>
        )}
      </footer>
    </InlineCompactCard>
  );
}
