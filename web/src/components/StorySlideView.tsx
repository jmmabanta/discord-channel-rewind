import { useCallback, useEffect, useRef, useState } from "react";
import {
  classifyMediaItem,
  type EmoteSpotlightItem,
  type MediaItem,
  type RewindMessage,
} from "@rewind/core";
import {
  computeVideoSequenceProgress,
  getCategoryDisplayMeta,
  getInitialBrokenMediaIndices,
  getPlayableVideoSrc,
  resolveMediaAvailabilityState,
  type StorySlide,
} from "../story/storyEngine";
import { resolveExternalVideoEmbed } from "../story/externalVideoEmbed";
import {
  AuthorAvatar,
  ExternalVideoCard,
  formatTimestamp,
  getRankClass,
  isImageItem,
  isLoopingGifvVideo,
  MessageCard,
  ReactionPill,
  resolveCustomEmojiSrc,
  UnavailableMediaWarning,
} from "./MessageCard";
import { DiscordText } from "./DiscordText";
import { ReplyPreview } from "./ReplyPreview";
import { useSnapshotAssets } from "./SnapshotAssetsContext";

interface StorySlideViewProps {
  slide: StorySlide;
  isPaused: boolean;
  isMuted: boolean;
  volume: number;
  onAutoplayMutedFallback: () => void;
  onVideoProgress: (ratio: number) => void;
  onVideoEnded: () => void;
  onVideoError: () => void;
  onAllMediaUnavailable: () => void;
  onVideoSelect?: () => void;
  onTogglePause?: () => void;
  onExternalVideoPlay?: () => void;
}

function StoryReactions({ message }: { message: RewindMessage }) {
  const reactions = message.reactions ?? [];

  if (reactions.length > 0) {
    return (
      <div className="story-reactions" aria-label="Reactions">
        {reactions.map((reaction) => (
          <ReactionPill
            key={`${reaction.emojiId ?? reaction.emoji}`}
            reaction={reaction}
            className="story-reaction-pill"
          />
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
  volume: number;
  isActive: boolean;
  onAutoplayMutedFallback: () => void;
  onVideoProgress: (ratio: number) => void;
  onVideoEnded: () => void;
  onVideoError: () => void;
}

function StoryVideoPlayer({
  src,
  isPaused,
  isMuted,
  volume,
  isActive,
  onAutoplayMutedFallback,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
}: StoryVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const prevActiveRef = useRef(isActive);
  const onVideoProgressRef = useRef(onVideoProgress);

  useEffect(() => {
    onVideoProgressRef.current = onVideoProgress;
  }, [onVideoProgress]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    video.volume = Math.max(0, Math.min(1, volume));
  }, [isMuted, volume]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const newlyActivated = isActive && !prevActiveRef.current;
    prevActiveRef.current = isActive;

    if (!isActive || isPaused) {
      video.pause();
      return;
    }

    if (video.ended) {
      video.currentTime = 0;
    }

    if (newlyActivated) {
      const ratio =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(1, Math.max(0, video.currentTime / video.duration))
          : 0;
      onVideoProgressRef.current(ratio);
    }

    const isAbortError = (err: unknown): boolean =>
      err instanceof DOMException && err.name === "AbortError";

    const playPromise = video.play();
    if (playPromise !== undefined) {
      void playPromise.catch((err: unknown) => {
        if (isAbortError(err)) {
          return;
        }
        if (!video.muted) {
          video.muted = true;
          onAutoplayMutedFallback();
          void video.play().catch((mutedErr: unknown) => {
            if (!isAbortError(mutedErr)) {
              onVideoError();
            }
          });
        } else {
          onVideoError();
        }
      });
    }
  }, [isActive, isPaused, onAutoplayMutedFallback, onVideoError, src]);

  return (
    <video
      ref={videoRef}
      className="story-media-video"
      src={src}
      playsInline
      preload="metadata"
      muted={isMuted}
      controls={false}
      onTimeUpdate={(event) => {
        if (!isActive) return;
        const el = event.currentTarget;
        if (Number.isFinite(el.duration) && el.duration > 0) {
          onVideoProgress(Math.min(1, Math.max(0, el.currentTime / el.duration)));
        }
      }}
      onEnded={() => {
        if (isActive) {
          onVideoEnded();
        }
      }}
      onError={() => {
        onVideoError();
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
  brokenIndices: ReadonlySet<number>,
): string | undefined {
  for (let idx = 0; idx < items.length; idx += 1) {
    if (brokenIndices.has(idx)) {
      continue;
    }
    const item = items[idx];
    if (!item) continue;
    if (item.kind === "external-video") {
      const thumb =
        item.thumbnailLocalPath ??
        item.thumbnailUrl ??
        resolveExternalVideoEmbed(item.externalUrl ?? item.url)?.fallbackThumbnailUrl;
      if (thumb) {
        return thumb;
      }
      continue;
    }
    if (item.kind === "gifv") {
      if (item.thumbnailLocalPath ?? item.thumbnailUrl) {
        return item.thumbnailLocalPath ?? item.thumbnailUrl;
      }
      continue;
    }
    if (isImageItem(item, mediaType)) {
      return item.localPath ?? item.url;
    }
  }
  return undefined;
}

function EmoteHeroIcon({ item }: { item: EmoteSpotlightItem }) {
  const { customEmojis } = useSnapshotAssets();
  const [iconFailed, setIconFailed] = useState(false);
  const iconSrc = resolveCustomEmojiSrc(
    item.emojiId,
    item.animated,
    item.localIconPath,
    customEmojis,
  );

  if (iconSrc && !iconFailed) {
    return (
      <span className="story-emote-hero">
        <img
          className="story-emote-hero-img"
          src={iconSrc}
          alt={item.emoji}
          title={item.emoji}
          onError={() => setIconFailed(true)}
        />
      </span>
    );
  }

  if (item.emojiId) {
    return (
      <span className="story-emote-hero story-emote-hero-fallback" title={item.emoji}>
        {item.emoji}
      </span>
    );
  }

  return (
    <span className="story-emote-hero" role="img" aria-label={item.emoji}>
      <span className="story-emote-hero-unicode">{item.emoji}</span>
    </span>
  );
}

export function StorySlideView({
  slide,
  isPaused,
  isMuted,
  volume,
  onAutoplayMutedFallback,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
  onAllMediaUnavailable,
  onVideoSelect,
  onTogglePause,
  onExternalVideoPlay,
}: StorySlideViewProps) {
  const [activeVideoPos, setActiveVideoPos] = useState(0);
  const [brokenIndices, setBrokenIndices] = useState<Set<number>>(() =>
    slide.kind === "ranked-message" ? getInitialBrokenMediaIndices(slide.item.message) : new Set(),
  );
  const [closedVideoIndices, setClosedVideoIndices] = useState<Set<number>>(() => new Set());
  const [backdropFailed, setBackdropFailed] = useState(false);
  const meta = getCategoryDisplayMeta(slide.category);

  const mediaItemsCount =
    slide.kind === "ranked-message" &&
    (slide.item.message.mediaType === "picture" || slide.item.message.mediaType === "video")
      ? slide.item.message.mediaItems.length
      : 0;
  const availability = resolveMediaAvailabilityState(mediaItemsCount, brokenIndices.size);

  useEffect(() => {
    if (availability.allMissing) {
      onAllMediaUnavailable();
    }
  }, [availability.allMissing, onAllMediaUnavailable]);

  if (slide.kind === "category-intro") {
    return (
      <div className="story-slide story-slide-intro">
        <div className="story-intro-content">
          <span className="story-intro-icon" aria-hidden="true">
            {meta.icon}
          </span>
          <h2 className="story-intro-title">{slide.category.title}</h2>
        </div>
      </div>
    );
  }

  if (slide.kind === "empty-category") {
    return (
      <div className="story-slide story-slide-intro">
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
      <div className="story-slide story-slide-sender">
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
              <MessageCard
                key={msg.id}
                message={msg}
                compact
                onExternalVideoPlay={onExternalVideoPlay}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (slide.kind === "emote-spotlight") {
    const { item } = slide;
    const messageSummary = `Used across ${item.messageCount.toLocaleString()} ${item.messageCount === 1 ? "message" : "messages"}`;
    return (
      <div className="story-slide story-slide-sender story-slide-emote">
        <div className="story-sender-container story-emote-container" data-story-interactive="true">
          <header className="story-sender-header story-emote-header">
            <div className="story-sender-identity">
              <span className={getRankClass(item.rank)}>#{item.rank}</span>
              <EmoteHeroIcon item={item} />
              <div>
                <h2 className="story-sender-name">{item.emojiId ? item.emoji : messageSummary}</h2>
                <p className="story-sender-sub">
                  {item.emojiId ? messageSummary : "Top messages with this reaction"}
                </p>
              </div>
            </div>
            <span className="spotlight-count-badge">
              {item.totalCount.toLocaleString()} {item.totalCount === 1 ? "reaction" : "reactions"}
            </span>
          </header>

          <div className="story-sender-highlights">
            {item.highlights.map((msg) => (
              <MessageCard
                key={msg.id}
                message={msg}
                compact
                highlightEmoteKey={item.emoteKey}
                onExternalVideoPlay={onExternalVideoPlay}
              />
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
      <div className="story-slide story-slide-text">
        <article className="story-quote-card">
          <div className="story-quote-top">
            <ReplyPreview replyTo={message.replyTo} variant="quote" />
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
          </div>

          <div className="story-quote-body" data-story-interactive="true">
            <DiscordText content={message.content} className={getTextSizeClass(message.content)} />
          </div>

          <footer className="story-quote-footer">
            <StoryReactions message={message} />
          </footer>
        </article>
      </div>
    );
  }

  const ambientImageUrl = availability.allMissing
    ? undefined
    : findPrimaryPictureUrl(message.mediaItems, message.mediaType, brokenIndices);
  const playableVideoIndices: number[] = [];
  if (message.mediaType === "video") {
    message.mediaItems.forEach((m, idx) => {
      if (brokenIndices.has(idx) || closedVideoIndices.has(idx)) {
        return;
      }
      if (m.kind === "external-video") {
        if (resolveExternalVideoEmbed(m.externalUrl ?? m.url)?.supportsPlaybackSync) {
          playableVideoIndices.push(idx);
        }
        return;
      }
      const kind = classifyMediaItem(m);
      const isVid = kind === "video" || kind === "other";
      if (isVid && getPlayableVideoSrc(m)) {
        playableVideoIndices.push(idx);
      }
    });
  }

  const totalPlayable = playableVideoIndices.length;
  const clampedPos = totalPlayable > 0 ? Math.min(activeVideoPos, totalPlayable - 1) : -1;
  const activeItemIdx = clampedPos >= 0 ? playableVideoIndices[clampedPos] : -1;

  const handleSequenceProgress = (ratio: number) => {
    if (totalPlayable <= 0 || clampedPos < 0) return;
    onVideoProgress(computeVideoSequenceProgress(clampedPos, ratio, totalPlayable));
  };

  const handleSequenceEnded = () => {
    if (totalPlayable <= 0 || clampedPos < 0) return;
    if (clampedPos + 1 < totalPlayable) {
      const nextPos = clampedPos + 1;
      setActiveVideoPos(nextPos);
      onVideoProgress(computeVideoSequenceProgress(nextPos, 0, totalPlayable));
    } else {
      onVideoProgress(1);
      onVideoEnded();
    }
  };

  const handleSelectVideo = (targetPos: number) => {
    if (totalPlayable <= 1 || targetPos < 0 || targetPos >= totalPlayable) return;
    setActiveVideoPos(targetPos);
    onVideoSelect?.();
  };

  const handleVideoCellActivate = (isActive: boolean, playablePos: number) => {
    if (isActive) {
      onTogglePause?.();
    } else if (totalPlayable > 1 && playablePos >= 0) {
      handleSelectVideo(playablePos);
    }
  };

  const markItemBroken = useCallback(
    (itemIdx: number) => {
      setBrokenIndices((prev) => {
        if (prev.has(itemIdx)) return prev;
        const next = new Set(prev);
        next.add(itemIdx);
        if (message.mediaType === "video") {
          const remaining = playableVideoIndices.filter(
            (i) => !next.has(i) && !closedVideoIndices.has(i),
          );
          if (remaining.length === 0) {
            onVideoError();
          }
        }
        return next;
      });
    },
    [closedVideoIndices, message.mediaType, onVideoError, playableVideoIndices],
  );

  const handleCloseSyncedPreview = useCallback(
    (itemIdx: number) => {
      setClosedVideoIndices((prev) => {
        if (prev.has(itemIdx)) return prev;
        const next = new Set(prev);
        next.add(itemIdx);
        const remaining = playableVideoIndices.filter((i) => !brokenIndices.has(i) && !next.has(i));
        if (remaining.length === 0) {
          onVideoError();
        }
        return next;
      });
    },
    [brokenIndices, onVideoError, playableVideoIndices],
  );

  const hasExternalEmbed = message.mediaItems.some(
    (mediaItem, idx) => !brokenIndices.has(idx) && mediaItem.kind === "external-video",
  );

  return (
    <div className={`story-slide story-slide-media ${meta.themeClass}`}>
      {ambientImageUrl && !backdropFailed && (
        <img
          className="story-ambient-backdrop"
          src={ambientImageUrl}
          alt=""
          aria-hidden="true"
          onError={() => setBackdropFailed(true)}
        />
      )}

      {availability.allMissing ? (
        <div className="story-media-stage" data-count="1" data-media-type={message.mediaType}>
          <div className="story-media-cell">
            <UnavailableMediaWarning jumpUrl={message.jumpUrl} />
          </div>
        </div>
      ) : (
        <div
          className="story-media-stage"
          data-count={getMediaGridCountAttr(message.mediaItems.length)}
          data-media-type={message.mediaType}
          data-has-external-embed={hasExternalEmbed ? "true" : undefined}
        >
          {message.mediaItems.map((mediaItem, idx) => {
            if (brokenIndices.has(idx)) {
              return (
                <div key={`${message.id}-missing-${idx}`} className="story-media-cell">
                  <UnavailableMediaWarning jumpUrl={message.jumpUrl} />
                </div>
              );
            }

            if (mediaItem.kind === "external-video") {
              const embed = resolveExternalVideoEmbed(mediaItem.externalUrl ?? mediaItem.url);
              const isSynced =
                Boolean(embed?.supportsPlaybackSync) &&
                !brokenIndices.has(idx) &&
                !closedVideoIndices.has(idx);
              const isActive = isSynced ? idx === activeItemIdx : true;
              return (
                <div key={`${message.id}-extvid-${idx}`} className="story-media-cell">
                  <ExternalVideoCard
                    item={mediaItem}
                    autoPlay
                    isActive={isActive}
                    isPaused={isPaused}
                    isMuted={isMuted}
                    volume={volume}
                    onPlay={isSynced ? undefined : onExternalVideoPlay}
                    onAutoplayMutedFallback={onAutoplayMutedFallback}
                    onVideoProgress={isSynced ? handleSequenceProgress : undefined}
                    onVideoEnded={isSynced ? handleSequenceEnded : undefined}
                    onVideoError={isSynced ? () => markItemBroken(idx) : undefined}
                    onEmbedError={() => markItemBroken(idx)}
                    onClosePreview={isSynced ? () => handleCloseSyncedPreview(idx) : undefined}
                  />
                </div>
              );
            }

            const src = mediaItem.localPath ?? mediaItem.url;
            if (isImageItem(mediaItem, message.mediaType)) {
              if (isLoopingGifvVideo(mediaItem, src)) {
                return (
                  <div key={`${message.id}-gifv-${idx}`} className="story-media-cell">
                    <video
                      className="story-media-image"
                      src={src}
                      autoPlay
                      loop
                      muted
                      playsInline
                      onError={() => markItemBroken(idx)}
                    />
                  </div>
                );
              }
              return (
                <div key={`${message.id}-media-${idx}`} className="story-media-cell">
                  <img
                    className="story-media-image"
                    src={src}
                    alt={mediaItem.filename ?? message.content ?? "Shared picture"}
                    onError={() => markItemBroken(idx)}
                  />
                </div>
              );
            }

            if (message.mediaType === "video") {
              const playableSrc = getPlayableVideoSrc(mediaItem);
              if (playableSrc) {
                const isActive = idx === activeItemIdx;
                const playablePos = playableVideoIndices.indexOf(idx);
                const isSelectable = totalPlayable > 1 && playablePos >= 0;
                return (
                  <div
                    key={`${message.id}-video-${idx}`}
                    className="story-media-cell"
                    data-video-playable="true"
                    data-video-active={isSelectable ? String(isActive) : undefined}
                    data-story-interactive="true"
                    role="button"
                    tabIndex={0}
                    aria-label={
                      isActive
                        ? isPaused
                          ? "Play video"
                          : "Pause video"
                        : `Play video ${playablePos + 1} of ${totalPlayable}`
                    }
                    onClick={() => handleVideoCellActivate(isActive, playablePos)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleVideoCellActivate(isActive, playablePos);
                      }
                    }}
                  >
                    <StoryVideoPlayer
                      src={playableSrc}
                      isPaused={isPaused}
                      isMuted={isMuted}
                      volume={volume}
                      isActive={isActive}
                      onAutoplayMutedFallback={onAutoplayMutedFallback}
                      onVideoProgress={handleSequenceProgress}
                      onVideoEnded={handleSequenceEnded}
                      onVideoError={() => markItemBroken(idx)}
                    />
                    {isActive && isPaused && (
                      <span className="story-video-paused-badge" aria-hidden="true">
                        ▶
                      </span>
                    )}
                  </div>
                );
              }

              return (
                <div key={`${message.id}-placeholder-${idx}`} className="story-media-cell">
                  <UnavailableMediaWarning jumpUrl={message.jumpUrl} />
                </div>
              );
            }

            return null;
          })}
        </div>
      )}

      <div className="story-bottom-overlay">
        <div className="story-overlay-inner">
          <ReplyPreview replyTo={message.replyTo} variant="overlay" />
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
            <DiscordText content={message.content} className="story-overlay-caption" />
          )}

          <StoryReactions message={message} />
        </div>
      </div>
    </div>
  );
}
