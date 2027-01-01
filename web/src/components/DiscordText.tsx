import { Fragment, useMemo, useState, type ReactNode } from "react";
import {
  formatDiscordTimestamp,
  parseDiscordContent,
  type CustomEmojiAsset,
  type DiscordContentNode,
} from "@rewind/core";
import { useSnapshotAssets } from "./SnapshotAssetsContext";
import {
  INITIAL_SPOILER_STATE,
  isSpoilerShown,
  onSpoilerClick,
  onSpoilerClickCapture,
  onSpoilerPointerEnter,
  onSpoilerPointerLeave,
  type SpoilerState,
} from "./spoilerBehavior";

function InlineCustomEmoji({ name, asset }: { name: string; asset?: CustomEmojiAsset }) {
  const [failed, setFailed] = useState(false);
  const src = asset?.localPath ?? asset?.url;

  if (!src || failed) {
    return <span className="discord-emoji-fallback">:{name}:</span>;
  }

  return (
    <img
      className="discord-inline-emoji"
      src={src}
      alt={`:${name}:`}
      title={`:${name}:`}
      onError={() => setFailed(true)}
    />
  );
}

function DiscordSpoiler({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SpoilerState>(INITIAL_SPOILER_STATE);
  const shown = isSpoilerShown(state);

  return (
    <span
      role="button"
      tabIndex={0}
      className="discord-spoiler"
      data-revealed={String(shown)}
      data-story-interactive="true"
      aria-expanded={shown}
      aria-label={shown ? "Spoiler revealed" : "Reveal spoiler"}
      onPointerEnter={(event) => {
        setState((prev) => onSpoilerPointerEnter(prev, event.pointerType));
      }}
      onPointerLeave={(event) => {
        setState((prev) => onSpoilerPointerLeave(prev, event.pointerType));
      }}
      onClickCapture={(event) => {
        const result = onSpoilerClickCapture(state);
        if (result.blockNavigation) {
          event.preventDefault();
          event.stopPropagation();
          setState(result.nextState);
        }
      }}
      onClick={(event) => {
        event.stopPropagation();
        const clickedLink = event.target instanceof Element && Boolean(event.target.closest("a"));
        setState((prev) => onSpoilerClick(prev, clickedLink));
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) {
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          setState((prev) => ({ ...prev, revealed: !prev.revealed }));
        }
      }}
    >
      <span className="discord-spoiler-inner" aria-hidden={!shown}>
        {children}
      </span>
    </span>
  );
}

interface RenderNodeOptions {
  inline: boolean;
  spoilerMode: "interactive" | "masked";
}

function renderNodes(
  nodes: readonly DiscordContentNode[],
  keyPrefix: string,
  options: RenderNodeOptions,
): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.text}</Fragment>;
      case "mention":
        return (
          <span key={key} className={`discord-mention discord-mention-${node.kind}`}>
            {node.label}
          </span>
        );
      case "custom-emoji":
        return <InlineCustomEmoji key={key} name={node.name} asset={node.asset} />;
      case "timestamp": {
        const formatted = formatDiscordTimestamp(node.unixSeconds, node.style);
        const iso = new Date(node.unixSeconds * 1000).toISOString();
        return (
          <time key={key} className="discord-timestamp" dateTime={iso} title={iso}>
            {formatted}
          </time>
        );
      }
      case "code-block":
        if (options.inline) {
          return (
            <code key={key} className="discord-inline-code">
              {node.code}
            </code>
          );
        }
        return (
          <pre key={key} className="discord-code-block" data-story-interactive="true">
            <code>{node.code}</code>
          </pre>
        );
      case "inline-code":
        return (
          <code key={key} className="discord-inline-code">
            {node.code}
          </code>
        );
      case "spoiler":
        if (options.spoilerMode === "masked") {
          return (
            <span
              key={key}
              className="discord-spoiler discord-spoiler-masked"
              data-revealed="false"
              aria-label="Hidden spoiler"
            >
              <span className="discord-spoiler-inner" aria-hidden="true">
                {renderNodes(node.children, key, options)}
              </span>
            </span>
          );
        }
        return (
          <DiscordSpoiler key={key}>{renderNodes(node.children, key, options)}</DiscordSpoiler>
        );
      case "bold":
        return <strong key={key}>{renderNodes(node.children, key, options)}</strong>;
      case "italic":
        return <em key={key}>{renderNodes(node.children, key, options)}</em>;
      case "underline":
        return <u key={key}>{renderNodes(node.children, key, options)}</u>;
      case "strikethrough":
        return <s key={key}>{renderNodes(node.children, key, options)}</s>;
      case "link":
        if (options.inline) {
          return (
            <span key={key} className="discord-link-inline">
              {node.label}
            </span>
          );
        }
        return (
          <a
            key={key}
            className="discord-link"
            href={node.url}
            target="_blank"
            rel="noreferrer"
            data-story-interactive="true"
          >
            {node.label}
          </a>
        );
    }
  });
}

export function DiscordText({
  content,
  className,
  as = "div",
  inline = false,
  spoilerMode = "interactive",
}: {
  content: string;
  className?: string;
  as?: "div" | "span";
  inline?: boolean;
  spoilerMode?: "interactive" | "masked";
}) {
  const { customEmojis, resolvedMentions } = useSnapshotAssets();
  const nodes = useMemo(
    () => parseDiscordContent(content, { customEmojis, resolvedMentions }),
    [content, customEmojis, resolvedMentions],
  );
  const rendered = renderNodes(nodes, "dt", { inline, spoilerMode });

  if (as === "span") {
    return <span className={className}>{rendered}</span>;
  }
  return <div className={className}>{rendered}</div>;
}
