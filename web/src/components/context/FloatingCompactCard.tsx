import type { RewindContextMessage } from "@rewind/core";
import {
  formatContextTimeDelta,
  getContextMediaBadgeLabel,
  type CompactCardContextProps,
} from "../MessageContext";
import { DiscordText } from "../DiscordText";
import { AuthorAvatar } from "../MessageCard";
import "./context-floating.css";

function FloatingCompactBubble({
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
      className={`ctx-floating-compact-bubble ctx-floating-compact-bubble-${direction}`}
      role="note"
      aria-label={`Message ${direction} from ${context.authorName}`}
    >
      <div className="ctx-floating-compact-meta">
        <AuthorAvatar name={context.authorName} avatarUrl={context.authorAvatarUrl} size="xs" />
        <span className="ctx-floating-compact-author">{context.authorName}</span>
        <span className="ctx-floating-meta-sep" aria-hidden="true">
          ·
        </span>
        <time className="ctx-floating-compact-delta" dateTime={context.timestamp}>
          {deltaLabel}
        </time>
      </div>
      {(mediaBadge || hasText) && (
        <div className="ctx-floating-compact-body">
          {mediaBadge && <span className="ctx-floating-media-badge">{mediaBadge}</span>}
          {hasText && (
            <DiscordText
              content={context.content}
              as="span"
              inline
              className="ctx-floating-compact-text"
            />
          )}
        </div>
      )}
    </div>
  );
}

export function FloatingCompactCard({
  message,
  before,
  after,
  compact,
  children,
}: CompactCardContextProps) {
  const baseClassName = `message-card${compact ? " message-card-compact" : ""}`;

  if (!before && !after) {
    return <article className={baseClassName}>{children}</article>;
  }

  return (
    <div className="ctx-floating-compact-stack">
      {before && (
        <>
          <FloatingCompactBubble
            context={before}
            anchorTimestamp={message.timestamp}
            direction="before"
          />
          <span
            className="ctx-floating-compact-connector ctx-floating-compact-connector-before"
            aria-hidden="true"
          />
        </>
      )}
      <article className={baseClassName}>{children}</article>
      {after && (
        <>
          <span
            className="ctx-floating-compact-connector ctx-floating-compact-connector-after"
            aria-hidden="true"
          />
          <FloatingCompactBubble
            context={after}
            anchorTimestamp={message.timestamp}
            direction="after"
          />
        </>
      )}
    </div>
  );
}
