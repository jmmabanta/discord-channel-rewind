import { useState } from "react";
import type { ReplyMediaKind, RewindReplyReference } from "@rewind/core";
import { DiscordText } from "./DiscordText";
import { AuthorAvatar } from "./MessageCard";

function getMediaBadgeLabel(kind: ReplyMediaKind): string {
  switch (kind) {
    case "image":
      return "[Image]";
    case "gif":
      return "[GIF]";
    case "video":
      return "[Video]";
    case "attachment":
      return "[Attachment]";
  }
}

export function ReplyPreview({
  replyTo,
  variant,
}: {
  replyTo?: RewindReplyReference | null;
  variant: "quote" | "overlay" | "compact";
}) {
  const [thumbFailed, setThumbFailed] = useState(false);

  if (!replyTo) {
    return null;
  }

  if (replyTo.status === "deleted" || replyTo.status === "unavailable") {
    const label =
      replyTo.status === "deleted"
        ? "Original message was deleted"
        : "Original message unavailable";
    return (
      <div
        className={`reply-preview reply-preview-${variant} reply-preview-unavailable`}
        aria-label={`Replying to: ${label}`}
      >
        <span className="reply-connector" aria-hidden="true" />
        <span className="reply-unavailable-text">{label}</span>
      </div>
    );
  }

  const authorName = replyTo.authorName ?? "Unknown";
  const thumbSrc = !thumbFailed ? (replyTo.thumbnailLocalPath ?? replyTo.thumbnailUrl) : undefined;
  const hasText = Boolean(replyTo.content?.trim());
  const mediaBadge = replyTo.mediaKind ? getMediaBadgeLabel(replyTo.mediaKind) : undefined;
  const showMediaBadge = Boolean(mediaBadge && (!hasText || !thumbSrc));

  return (
    <div
      className={`reply-preview reply-preview-${variant}`}
      aria-label={`Replying to ${authorName}`}
    >
      <span className="reply-connector" aria-hidden="true" />
      <div className="reply-preview-body">
        <span className="reply-author-inline">
          <AuthorAvatar name={authorName} avatarUrl={replyTo.authorAvatarUrl} size="xs" />
          <span className="reply-author-name">{authorName}</span>
        </span>

        {thumbSrc && (
          <img
            className="reply-thumb"
            src={thumbSrc}
            alt={mediaBadge ? `Replied ${mediaBadge}` : "Replied media"}
            onError={() => setThumbFailed(true)}
          />
        )}

        <span className="reply-snippet">
          {showMediaBadge && <span className="reply-media-badge">{mediaBadge}</span>}
          {hasText && (
            <DiscordText
              content={replyTo.content!}
              as="span"
              inline
              spoilerMode="masked"
              className="reply-snippet-text"
            />
          )}
        </span>
      </div>

      {replyTo.jumpUrl && (
        <a
          className="reply-jump-link"
          href={replyTo.jumpUrl}
          target="_blank"
          rel="noreferrer"
          title="Open replied message in Discord"
          aria-label="Open replied message in Discord"
          data-story-interactive="true"
        >
          ↗
        </a>
      )}
    </div>
  );
}
