import type { ReactNode } from "react";
import {
  isTextOnlyMessage,
  type ReplyMediaKind,
  type RewindContextMessage,
  type RewindMessage,
} from "@rewind/core";

export type VisibleMessageContext = {
  before?: RewindContextMessage;
  after?: RewindContextMessage;
};

export interface TextSlideContextProps {
  rank: number;
  message: RewindMessage;
  before?: RewindContextMessage;
  after?: RewindContextMessage;
}

export interface CompactCardContextProps {
  message: RewindMessage;
  before?: RewindContextMessage;
  after?: RewindContextMessage;
  compact: boolean;
  featured?: boolean;
  children: ReactNode;
}

export function formatContextTimeDelta(
  contextIso: string,
  anchorIso: string,
  direction: "before" | "after",
): string {
  const contextMs = Date.parse(contextIso);
  const anchorMs = Date.parse(anchorIso);
  if (!Number.isFinite(contextMs) || !Number.isFinite(anchorMs)) {
    return direction;
  }

  const diffMs = Math.max(0, direction === "before" ? anchorMs - contextMs : contextMs - anchorMs);
  if (diffMs < 60_000) {
    return `<1m ${direction}`;
  }

  const mins = Math.max(1, Math.round(diffMs / 60_000));
  return `${mins}m ${direction}`;
}

export function getContextMediaBadgeLabel(kind: ReplyMediaKind): string {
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

export function resolveVisibleMessageContext(message: RewindMessage): VisibleMessageContext {
  if (!isTextOnlyMessage(message) || !message.context) {
    return {};
  }

  const before = message.replyTo ? undefined : message.context.before;
  const after = message.context.after;

  return {
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
  };
}
