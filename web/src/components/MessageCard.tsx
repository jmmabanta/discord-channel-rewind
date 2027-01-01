import { useState } from "react";
import {
  classifyMediaItem,
  type MediaItem,
  type MessageReaction,
  type RewindMessage,
} from "@rewind/core";
import { getPlayableVideoSrc } from "../story/storyEngine";
import { DiscordText } from "./DiscordText";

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

export function ReactionPill({
  reaction,
  className = "reaction-pill",
}: {
  reaction: MessageReaction;
  className?: string;
}) {
  const [iconFailed, setIconFailed] = useState(false);

  return (
    <span className={className}>
      {reaction.localIconPath && !iconFailed ? (
        <img
          className="reaction-emoji-img"
          src={reaction.localIconPath}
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

export function ExternalVideoCard({
  item,
  compact = false,
}: {
  item: MediaItem;
  compact?: boolean;
}) {
  const thumb = item.thumbnailLocalPath ?? item.thumbnailUrl;
  const href = item.externalUrl ?? item.url;
  const provider = item.providerName ?? "External Video";

  return (
    <div
      className={`external-video-card${compact ? " external-video-card-compact" : ""}`}
      data-story-interactive="true"
    >
      {thumb && (
        <img
          className="external-video-thumb"
          src={thumb}
          alt={item.title ?? `${provider} video thumbnail`}
        />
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
  size?: "sm" | "md" | "lg";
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
}: {
  message: RewindMessage;
  rank?: number;
  compact?: boolean;
}) {
  const [failedVideos, setFailedVideos] = useState<Set<number>>(() => new Set());
  const reactions = message.reactions ?? [];
  const mediaCountAttr =
    message.mediaItems.length <= 1 ? "1" : message.mediaItems.length === 2 ? "2" : "many";

  return (
    <article className={`message-card${compact ? " message-card-compact" : ""}`}>
      <header className="message-header">
        <div className="message-author-group">
          {rank !== undefined && <span className={getRankClass(rank)}>#{rank}</span>}
          <AuthorAvatar
            name={message.authorName}
            avatarUrl={message.authorAvatarUrl}
            size={compact ? "sm" : "md"}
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
            if (item.kind === "external-video") {
              return (
                <ExternalVideoCard
                  key={`${message.id}-extvid-${idx}`}
                  item={item}
                  compact={compact}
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
                  />
                </a>
              );
            }

            if (isVideo) {
              const playableSrc = failedVideos.has(idx) ? undefined : getPlayableVideoSrc(item);
              if (playableSrc) {
                return (
                  <video
                    key={`${message.id}-video-${idx}`}
                    className="media-video"
                    controls
                    preload="metadata"
                    src={playableSrc}
                    data-story-interactive="true"
                    onError={() => {
                      setFailedVideos((prev) => {
                        const next = new Set(prev);
                        next.add(idx);
                        return next;
                      });
                    }}
                  />
                );
              }
              return (
                <div key={`${message.id}-video-${idx}`} className="media-video-placeholder">
                  <span className="video-play-icon" aria-hidden="true">
                    ▶
                  </span>
                  <div className="video-meta">
                    <span className="video-filename">{item.filename ?? "video-clip.mp4"}</span>
                    <span className="video-subtitle">
                      Video link expired or unavailable — re-run /generate-rewind to refresh, or
                      open in Discord ↗
                    </span>
                  </div>
                </div>
              );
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
    </article>
  );
}
