import { useEffect, useRef } from "react";
import type { MediaItem, RewindMessage } from "@rewind/core";
import { getCategoryDisplayMeta, type StorySlide } from "../story/storyEngine";
import {
  AuthorAvatar,
  formatTimestamp,
  getRankClass,
  isImageItem,
  MessageCard,
} from "./MessageCard";

interface StorySlideViewProps {
  slide: StorySlide;
  isPaused: boolean;
  isMuted: boolean;
  onAutoplayMutedFallback: () => void;
  onVideoProgress: (ratio: number) => void;
  onVideoEnded: () => void;
  onVideoError: () => void;
}

function StoryReactions({ message }: { message: RewindMessage }) {
  const reactions = message.reactions ?? [];

  if (reactions.length > 0) {
    return (
      <div className="story-reactions" aria-label="Reactions">
        {reactions.map((reaction) => (
          <span key={reaction.emoji} className="story-reaction-pill">
            <span className="reaction-emoji">{reaction.emoji}</span>
            <span className="reaction-count">{reaction.count}</span>
          </span>
        ))}
      </div>
    );
  }

  if (message.reactionCount > 0) {
    return (
      <div className="story-reactions" aria-label="Reactions">
        <span className="story-reaction-pill">
          <span className="reaction-emoji">✨</span>
          <span className="reaction-count">{message.reactionCount}</span>
        </span>
      </div>
    );
  }

  return null;
}

interface StoryVideoPlayerProps {
  src: string;
  isPaused: boolean;
  isMuted: boolean;
  isPrimary: boolean;
  onAutoplayMutedFallback: () => void;
  onVideoProgress: (ratio: number) => void;
  onVideoEnded: () => void;
  onVideoError: () => void;
}

function StoryVideoPlayer({
  src,
  isPaused,
  isMuted,
  isPrimary,
  onAutoplayMutedFallback,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
}: StoryVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
  }, [isMuted]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (isPaused) {
      video.pause();
      return;
    }

    const playPromise = video.play();
    if (playPromise !== undefined) {
      void playPromise.catch(() => {
        if (!video.muted) {
          video.muted = true;
          onAutoplayMutedFallback();
          void video.play().catch(() => {
            if (isPrimary) {
              onVideoError();
            }
          });
        } else if (isPrimary) {
          onVideoError();
        }
      });
    }
  }, [isPaused, isPrimary, onAutoplayMutedFallback, onVideoError, src]);

  return (
    <video
      ref={videoRef}
      className="story-media-video"
      src={src}
      playsInline
      autoPlay
      muted={isMuted}
      controls={false}
      onTimeUpdate={(event) => {
        if (!isPrimary) return;
        const el = event.currentTarget;
        if (Number.isFinite(el.duration) && el.duration > 0) {
          onVideoProgress(Math.min(1, Math.max(0, el.currentTime / el.duration)));
        }
      }}
      onEnded={() => {
        if (isPrimary) {
          onVideoProgress(1);
          onVideoEnded();
        }
      }}
      onError={() => {
        if (isPrimary) {
          onVideoError();
        }
      }}
    />
  );
}

function getTextSizeClass(content: string): string {
  const len = content.trim().length;
  if (len <= 80) return "story-quote-text story-quote-lg";
  if (len <= 220) return "story-quote-text story-quote-md";
  return "story-quote-text story-quote-sm";
}

function getMediaGridCountAttr(count: number): "1" | "2" | "many" {
  if (count <= 1) return "1";
  if (count === 2) return "2";
  return "many";
}

function findPrimaryPictureUrl(
  items: readonly MediaItem[],
  mediaType: RewindMessage["mediaType"],
): string | undefined {
  for (const item of items) {
    if (isImageItem(item, mediaType)) {
      return item.localPath ?? item.url;
    }
  }
  return undefined;
}

export function StorySlideView({
  slide,
  isPaused,
  isMuted,
  onAutoplayMutedFallback,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
}: StorySlideViewProps) {
  const meta = getCategoryDisplayMeta(slide.category);

  if (slide.kind === "category-intro") {
    return (
      <div className={`story-slide story-slide-intro ${meta.themeClass}`}>
        <div className="story-intro-content">
          <span className="story-intro-icon" aria-hidden="true">
            {meta.icon}
          </span>
          <h2 className="story-intro-title">{slide.category.title}</h2>
          <p className="story-intro-desc">{slide.category.description}</p>
          {slide.itemCount > 1 && (
            <span className="story-intro-pill">Counting down #{slide.itemCount} → #1</span>
          )}
        </div>
      </div>
    );
  }

  if (slide.kind === "empty-category") {
    return (
      <div className={`story-slide story-slide-intro ${meta.themeClass}`}>
        <div className="story-intro-content">
          <span className="story-intro-icon" aria-hidden="true">
            {meta.icon}
          </span>
          <h2 className="story-intro-title">{meta.shortTitle}</h2>
          <p className="story-intro-desc">No entries were found for this category this year.</p>
        </div>
      </div>
    );
  }

  if (slide.kind === "sender-spotlight") {
    const { item } = slide;
    return (
      <div className={`story-slide story-slide-sender ${meta.themeClass}`}>
        <div className="story-sender-container" data-story-interactive="true">
          <header className="story-sender-header">
            <div className="story-sender-identity">
              <span className={getRankClass(item.rank)}>#{item.rank}</span>
              <AuthorAvatar name={item.authorName} avatarUrl={item.authorAvatarUrl} size="lg" />
              <div>
                <h2 className="story-sender-name">{item.authorName}</h2>
                <p className="story-sender-sub">Top highlights from the year</p>
              </div>
            </div>
            <span className="spotlight-count-badge">
              {item.messageCount.toLocaleString()}{" "}
              {item.messageCount === 1 ? "message" : "messages"}
            </span>
          </header>

          <div className="story-sender-highlights">
            {item.highlights.map((msg) => (
              <MessageCard key={msg.id} message={msg} compact />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const { item } = slide;
  const { message } = item;
  const isMediaSlide =
    (message.mediaType === "picture" || message.mediaType === "video") &&
    message.mediaItems.length > 0;

  if (!isMediaSlide) {
    return (
      <div className={`story-slide story-slide-text ${meta.themeClass}`}>
        <article className="story-quote-card">
          <header className="story-quote-header">
            <div className="story-author-group">
              <span className={getRankClass(item.rank)}>#{item.rank}</span>
              <AuthorAvatar
                name={message.authorName}
                avatarUrl={message.authorAvatarUrl}
                size="md"
              />
              <div className="message-author-meta">
                <span className="message-author-name">{message.authorName}</span>
                <time className="message-timestamp" dateTime={message.timestamp}>
                  {formatTimestamp(message.timestamp)}
                </time>
              </div>
            </div>
            <a
              className="story-jump-link"
              href={message.jumpUrl}
              target="_blank"
              rel="noreferrer"
              data-story-interactive="true"
            >
              Jump ↗
            </a>
          </header>

          <div className="story-quote-body" data-story-interactive="true">
            <p className={getTextSizeClass(message.content)}>{message.content}</p>
          </div>

          <footer className="story-quote-footer">
            <StoryReactions message={message} />
          </footer>
        </article>
      </div>
    );
  }

  const ambientImageUrl = findPrimaryPictureUrl(message.mediaItems, message.mediaType);
  const firstLocalVideoIdx = message.mediaItems.findIndex(
    (m) => message.mediaType === "video" && Boolean(m.localPath),
  );

  return (
    <div className={`story-slide story-slide-media ${meta.themeClass}`}>
      {ambientImageUrl && (
        <img className="story-ambient-backdrop" src={ambientImageUrl} alt="" aria-hidden="true" />
      )}

      <div
        className="story-media-stage"
        data-count={getMediaGridCountAttr(message.mediaItems.length)}
        data-media-type={message.mediaType}
      >
        {message.mediaItems.map((mediaItem, idx) => {
          const src = mediaItem.localPath ?? mediaItem.url;
          if (isImageItem(mediaItem, message.mediaType)) {
            return (
              <div key={`${message.id}-media-${idx}`} className="story-media-cell">
                <img
                  className="story-media-image"
                  src={src}
                  alt={mediaItem.filename ?? message.content ?? "Shared picture"}
                />
              </div>
            );
          }

          if (message.mediaType === "video") {
            if (mediaItem.localPath) {
              return (
                <div key={`${message.id}-video-${idx}`} className="story-media-cell">
                  <StoryVideoPlayer
                    src={mediaItem.localPath}
                    isPaused={isPaused}
                    isMuted={isMuted}
                    isPrimary={idx === firstLocalVideoIdx}
                    onAutoplayMutedFallback={onAutoplayMutedFallback}
                    onVideoProgress={onVideoProgress}
                    onVideoEnded={onVideoEnded}
                    onVideoError={onVideoError}
                  />
                </div>
              );
            }

            return (
              <div key={`${message.id}-placeholder-${idx}`} className="story-video-placeholder">
                <span className="story-video-placeholder-icon" aria-hidden="true">
                  ▶
                </span>
                <p className="story-video-placeholder-name">
                  {mediaItem.filename ?? "video-clip.mp4"}
                </p>
                <p className="story-video-placeholder-sub">
                  Video clip (downloaded locally when running the live collector)
                </p>
              </div>
            );
          }

          return null;
        })}
      </div>

      <div className="story-bottom-overlay">
        <div className="story-overlay-inner">
          <div className="story-overlay-meta">
            <div className="story-author-group">
              <span className={getRankClass(item.rank)}>#{item.rank}</span>
              <AuthorAvatar
                name={message.authorName}
                avatarUrl={message.authorAvatarUrl}
                size="md"
              />
              <div className="message-author-meta">
                <span className="message-author-name">{message.authorName}</span>
                <time className="message-timestamp" dateTime={message.timestamp}>
                  {formatTimestamp(message.timestamp)}
                </time>
              </div>
            </div>

            <a
              className="story-jump-link"
              href={message.jumpUrl}
              target="_blank"
              rel="noreferrer"
              data-story-interactive="true"
            >
              Jump ↗
            </a>
          </div>

          {message.content.trim().length > 0 && (
            <p className="story-overlay-caption">{message.content}</p>
          )}

          <StoryReactions message={message} />
        </div>
      </div>
    </div>
  );
}
