import type { RewindContextMessage, RewindMessage } from "@rewind/core";
import {
  formatContextTimeDelta,
  getContextMediaBadgeLabel,
  type TextSlideContextProps,
} from "../MessageContext";
import { DiscordText } from "../DiscordText";
import { AuthorAvatar, formatTimestamp, getRankClass, ReactionPill } from "../MessageCard";
import { ReplyPreview } from "../ReplyPreview";
import "./context-floating.css";

function getTextSizeClass(content: string): string {
  const len = content.trim().length;
  if (len <= 80) return "story-quote-text story-quote-lg";
  if (len <= 220) return "story-quote-text story-quote-md";
  return "story-quote-text story-quote-sm";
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

function FloatingContextBubble({
  context,
  anchorTimestamp,
  direction,
}: {
  context: RewindContextMessage;
  anchorTimestamp: string;
  direction: "before" | "after";
}) {
  const hasText = context.content.trim().length > 0;
  const mediaBadge = context.mediaKind ? getContextMediaBadgeLabel(context.mediaKind) : undefined;
  const deltaLabel = formatContextTimeDelta(context.timestamp, anchorTimestamp, direction);

  return (
    <div
      className={`ctx-floating-bubble ctx-floating-bubble-${direction}`}
      role="note"
      aria-label={`Message ${direction} from ${context.authorName}`}
    >
      <div className="ctx-floating-meta">
        <AuthorAvatar name={context.authorName} avatarUrl={context.authorAvatarUrl} size="xs" />
        <span className="ctx-floating-author">{context.authorName}</span>
        <span className="ctx-floating-meta-sep" aria-hidden="true">
          ·
        </span>
        <time className="ctx-floating-delta" dateTime={context.timestamp}>
          {deltaLabel}
        </time>
      </div>
      {(mediaBadge || hasText) && (
        <div className="ctx-floating-body">
          {mediaBadge && <span className="ctx-floating-media-badge">{mediaBadge}</span>}
          {hasText && (
            <DiscordText content={context.content} as="span" inline className="ctx-floating-text" />
          )}
        </div>
      )}
    </div>
  );
}

export function FloatingTextSlide({ rank, message, before, after }: TextSlideContextProps) {
  const hasContext = Boolean(before || after);

  return (
    <div className="story-slide story-slide-text ctx-floating-slide">
      <div className={`ctx-floating-stack${hasContext ? " ctx-floating-stack-has-context" : ""}`}>
        {before && (
          <>
            <FloatingContextBubble
              context={before}
              anchorTimestamp={message.timestamp}
              direction="before"
            />
            <span
              className="ctx-floating-connector ctx-floating-connector-before"
              aria-hidden="true"
            />
          </>
        )}

        <article className="story-quote-card">
          <div className="story-quote-top">
            <ReplyPreview replyTo={message.replyTo} variant="quote" />
            <header className="story-quote-header">
              <div className="story-author-group">
                <span className={getRankClass(rank)}>#{rank}</span>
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

        {after && (
          <>
            <span
              className="ctx-floating-connector ctx-floating-connector-after"
              aria-hidden="true"
            />
            <FloatingContextBubble
              context={after}
              anchorTimestamp={message.timestamp}
              direction="after"
            />
          </>
        )}
      </div>
    </div>
  );
}
