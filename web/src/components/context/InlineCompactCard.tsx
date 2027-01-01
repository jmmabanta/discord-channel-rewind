import type { RewindContextMessage } from "@rewind/core";
import {
  formatContextTimeDelta,
  getContextMediaBadgeLabel,
  type CompactCardContextProps,
} from "../MessageContext";
import { DiscordText } from "../DiscordText";
import { AuthorAvatar } from "../MessageCard";
import "./context-floating.css";

function InlineContextStrip({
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
      className={`ctx-inline-strip ctx-inline-strip-${direction}`}
      role="note"
      aria-label={`Message ${direction} from ${context.authorName}`}
    >
      <div className="ctx-inline-meta">
        <AuthorAvatar name={context.authorName} avatarUrl={context.authorAvatarUrl} size="xs" />
        <span className="ctx-inline-author">{context.authorName}</span>
        <span className="ctx-floating-meta-sep" aria-hidden="true">
          ·
        </span>
        <time className="ctx-inline-delta" dateTime={context.timestamp}>
          {deltaLabel}
        </time>
      </div>
      {(mediaBadge || hasText) && (
        <div className="ctx-inline-body">
          {mediaBadge && <span className="ctx-floating-media-badge">{mediaBadge}</span>}
          {hasText && (
            <DiscordText content={context.content} as="span" inline className="ctx-inline-text" />
          )}
        </div>
      )}
    </div>
  );
}

export function InlineCompactCard({
  message,
  before,
  after,
  compact,
  featured = false,
  children,
}: CompactCardContextProps) {
  const hasContext = Boolean(before || after);
  const cardClassName = `message-card${compact ? " message-card-compact" : ""}${featured ? " message-card-hero" : ""}`;

  return (
    <article
      className={cardClassName}
      data-has-context={hasContext ? "true" : undefined}
      data-featured={featured ? "true" : undefined}
    >
      {before && (
        <InlineContextStrip
          context={before}
          anchorTimestamp={message.timestamp}
          direction="before"
        />
      )}
      <div className="message-card-main">{children}</div>
      {after && (
        <InlineContextStrip context={after} anchorTimestamp={message.timestamp} direction="after" />
      )}
    </article>
  );
}
