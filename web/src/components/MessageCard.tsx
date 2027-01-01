import { useState } from "react";
import { classifyMediaItem, type MediaItem, type RewindMessage } from "@rewind/core";
import { getPlayableVideoSrc } from "../story/storyEngine";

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

      {message.content.trim().length > 0 && <p className="message-content">{message.content}</p>}

      {message.mediaItems.length > 0 && (
        <div className="message-media-list" data-count={mediaCountAttr}>
          {message.mediaItems.map((item, idx) => {
            const kind = classifyMediaItem(item);
            const isPicture =
              kind === "picture" || (kind === "other" && message.mediaType === "picture");
            const isVideo = kind === "video" || (kind === "other" && message.mediaType === "video");
            const src = item.localPath ?? item.url;

            if (isPicture) {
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
                      Video clip (downloaded locally when running live collector)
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
            <span key={reaction.emoji} className="reaction-pill">
              <span className="reaction-emoji">{reaction.emoji}</span>
              <span className="reaction-count">{reaction.count}</span>
            </span>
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
