import type { CustomEmojiAsset, ResolvedMentions } from "./types.js";

export type DiscordTimestampStyle = "t" | "T" | "d" | "D" | "f" | "F" | "R";

export type DiscordContentNode =
  | { type: "text"; text: string }
  | { type: "mention"; kind: "user" | "channel" | "role"; id: string; label: string }
  | {
      type: "custom-emoji";
      id: string;
      name: string;
      animated: boolean;
      asset?: CustomEmojiAsset;
    }
  | { type: "timestamp"; unixSeconds: number; style: DiscordTimestampStyle }
  | { type: "code-block"; language?: string; code: string }
  | { type: "inline-code"; code: string }
  | { type: "spoiler"; children: DiscordContentNode[] }
  | { type: "bold"; children: DiscordContentNode[] }
  | { type: "italic"; children: DiscordContentNode[] }
  | { type: "underline"; children: DiscordContentNode[] }
  | { type: "strikethrough"; children: DiscordContentNode[] }
  | { type: "link"; url: string; label: string };

export interface DiscordFormatOptions {
  resolvedMentions?: ResolvedMentions;
  customEmojis?: Record<string, CustomEmojiAsset>;
}

const VALID_TIMESTAMP_STYLES = new Set<DiscordTimestampStyle>(["t", "T", "d", "D", "f", "F", "R"]);

function pushText(nodes: DiscordContentNode[], text: string): void {
  if (!text) return;
  const last = nodes[nodes.length - 1];
  if (last && last.type === "text") {
    last.text += text;
  } else {
    nodes.push({ type: "text", text });
  }
}

function findClosingDelimiter(input: string, fromIndex: number, delimiter: string): number {
  let idx = input.indexOf(delimiter, fromIndex);
  while (idx !== -1) {
    if (idx === 0 || input[idx - 1] !== "\\") {
      return idx;
    }
    idx = input.indexOf(delimiter, idx + delimiter.length);
  }
  return -1;
}

function trimTrailingUrlPunctuation(raw: string): string {
  let url = raw;
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (
      last === "." ||
      last === "," ||
      last === "!" ||
      last === "?" ||
      last === ";" ||
      last === ":"
    ) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ")") {
      const opens = (url.match(/\(/g) ?? []).length;
      const closes = (url.match(/\)/g) ?? []).length;
      if (closes > opens) {
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return url;
}

function parseInline(
  input: string,
  options: DiscordFormatOptions,
  depth: number,
): DiscordContentNode[] {
  const nodes: DiscordContentNode[] = [];
  let i = 0;

  while (i < input.length) {
    // Escaped character
    if (input[i] === "\\" && i + 1 < input.length) {
      const next = input[i + 1]!;
      if ("*_~|`\\<>".includes(next)) {
        pushText(nodes, next);
        i += 2;
        continue;
      }
    }

    // Fenced code block: ```lang?\ncode```
    if (input.startsWith("```", i)) {
      const closeIdx = input.indexOf("```", i + 3);
      if (closeIdx !== -1) {
        const inner = input.slice(i + 3, closeIdx);
        const firstNewline = inner.indexOf("\n");
        let language: string | undefined;
        let code = inner;
        if (firstNewline !== -1) {
          const maybeLang = inner.slice(0, firstNewline).trim();
          if (/^[a-zA-Z0-9_+-]{1,24}$/.test(maybeLang)) {
            language = maybeLang;
            code = inner.slice(firstNewline + 1);
          } else if (maybeLang === "") {
            code = inner.slice(firstNewline + 1);
          }
        }
        nodes.push({
          type: "code-block",
          ...(language ? { language } : {}),
          code: code.replace(/\n$/, ""),
        });
        i = closeIdx + 3;
        continue;
      }
    }

    // Inline code: `...`
    if (input[i] === "`") {
      const closeIdx = input.indexOf("`", i + 1);
      if (closeIdx !== -1 && closeIdx > i + 1) {
        nodes.push({ type: "inline-code", code: input.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Discord tokens starting with '<'
    if (input[i] === "<") {
      const slice = input.slice(i);

      // User mention: <@123> or <@!123>
      const userMatch = /^<@!?(\d{15,22})>/.exec(slice);
      if (userMatch) {
        const id = userMatch[1]!;
        const name = options.resolvedMentions?.users[id];
        nodes.push({
          type: "mention",
          kind: "user",
          id,
          label: name ? `@${name}` : "@unknown-user",
        });
        i += userMatch[0].length;
        continue;
      }

      // Channel mention: <#123>
      const channelMatch = /^<#(\d{15,22})>/.exec(slice);
      if (channelMatch) {
        const id = channelMatch[1]!;
        const name = options.resolvedMentions?.channels[id];
        nodes.push({
          type: "mention",
          kind: "channel",
          id,
          label: name ? `#${name}` : "#unknown-channel",
        });
        i += channelMatch[0].length;
        continue;
      }

      // Role mention: <@&123>
      const roleMatch = /^<@&(\d{15,22})>/.exec(slice);
      if (roleMatch) {
        const id = roleMatch[1]!;
        const name = options.resolvedMentions?.roles[id];
        nodes.push({
          type: "mention",
          kind: "role",
          id,
          label: name ? `@${name}` : "@unknown-role",
        });
        i += roleMatch[0].length;
        continue;
      }

      // Custom emoji: <:name:123> or <a:name:123>
      const emojiMatch = /^<(a?):([a-zA-Z0-9_]+):(\d{15,22})>/.exec(slice);
      if (emojiMatch) {
        const animated = emojiMatch[1] === "a";
        const name = emojiMatch[2]!;
        const id = emojiMatch[3]!;
        const asset = options.customEmojis?.[id];
        nodes.push({
          type: "custom-emoji",
          id,
          name,
          animated,
          ...(asset ? { asset } : {}),
        });
        i += emojiMatch[0].length;
        continue;
      }

      // Discord timestamp: <t:1700000000> or <t:1700000000:R>
      const tsMatch = /^<t:(-?\d+)(?::([tTdDfFR]))?>/.exec(slice);
      if (tsMatch) {
        const unixSeconds = Number.parseInt(tsMatch[1]!, 10);
        const rawStyle = tsMatch[2] as DiscordTimestampStyle | undefined;
        const style: DiscordTimestampStyle =
          rawStyle && VALID_TIMESTAMP_STYLES.has(rawStyle) ? rawStyle : "f";
        if (Number.isFinite(unixSeconds)) {
          nodes.push({ type: "timestamp", unixSeconds, style });
          i += tsMatch[0].length;
          continue;
        }
      }
    }

    // Links: https://... or http://...
    if (input.startsWith("https://", i) || input.startsWith("http://", i)) {
      const linkMatch = /^https?:\/\/[^\s<>]+/.exec(input.slice(i));
      if (linkMatch) {
        const cleaned = trimTrailingUrlPunctuation(linkMatch[0]);
        if (cleaned.length > "https://".length) {
          nodes.push({ type: "link", url: cleaned, label: cleaned });
          i += cleaned.length;
          continue;
        }
      }
    }

    // Nested formatting (limit recursion depth)
    if (depth < 6) {
      // Spoiler: ||...||
      if (input.startsWith("||", i)) {
        const closeIdx = findClosingDelimiter(input, i + 2, "||");
        if (closeIdx !== -1 && closeIdx > i + 2) {
          nodes.push({
            type: "spoiler",
            children: parseInline(input.slice(i + 2, closeIdx), options, depth + 1),
          });
          i = closeIdx + 2;
          continue;
        }
      }

      // Bold: **...**
      if (input.startsWith("**", i)) {
        const closeIdx = findClosingDelimiter(input, i + 2, "**");
        if (closeIdx !== -1 && closeIdx > i + 2) {
          nodes.push({
            type: "bold",
            children: parseInline(input.slice(i + 2, closeIdx), options, depth + 1),
          });
          i = closeIdx + 2;
          continue;
        }
      }

      // Underline: __...__
      if (input.startsWith("__", i)) {
        const closeIdx = findClosingDelimiter(input, i + 2, "__");
        if (closeIdx !== -1 && closeIdx > i + 2) {
          nodes.push({
            type: "underline",
            children: parseInline(input.slice(i + 2, closeIdx), options, depth + 1),
          });
          i = closeIdx + 2;
          continue;
        }
      }

      // Strikethrough: ~~...~~
      if (input.startsWith("~~", i)) {
        const closeIdx = findClosingDelimiter(input, i + 2, "~~");
        if (closeIdx !== -1 && closeIdx > i + 2) {
          nodes.push({
            type: "strikethrough",
            children: parseInline(input.slice(i + 2, closeIdx), options, depth + 1),
          });
          i = closeIdx + 2;
          continue;
        }
      }

      // Italic: *...*
      if (input[i] === "*" && input[i + 1] !== "*" && input[i + 1] !== " ") {
        const closeIdx = findClosingDelimiter(input, i + 1, "*");
        if (closeIdx !== -1 && closeIdx > i + 1 && input[closeIdx - 1] !== " ") {
          nodes.push({
            type: "italic",
            children: parseInline(input.slice(i + 1, closeIdx), options, depth + 1),
          });
          i = closeIdx + 1;
          continue;
        }
      }

      // Word-bounded italic: _..._
      const prevChar = i > 0 ? input[i - 1]! : "";
      if (
        input[i] === "_" &&
        input[i + 1] !== "_" &&
        input[i + 1] !== " " &&
        !/[a-zA-Z0-9]/.test(prevChar)
      ) {
        const closeIdx = findClosingDelimiter(input, i + 1, "_");
        const afterChar =
          closeIdx !== -1 && closeIdx + 1 < input.length ? input[closeIdx + 1]! : "";
        if (
          closeIdx !== -1 &&
          closeIdx > i + 1 &&
          input[closeIdx - 1] !== " " &&
          !/[a-zA-Z0-9]/.test(afterChar)
        ) {
          nodes.push({
            type: "italic",
            children: parseInline(input.slice(i + 1, closeIdx), options, depth + 1),
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    pushText(nodes, input[i]!);
    i += 1;
  }

  return nodes;
}

export function parseDiscordContent(
  content: string,
  options: DiscordFormatOptions = {},
): DiscordContentNode[] {
  if (!content) {
    return [];
  }
  return parseInline(content, options, 0);
}

export function formatDiscordTimestamp(
  unixSeconds: number,
  style: DiscordTimestampStyle = "f",
  locale = "en-US",
  nowMs = Date.now(),
): string {
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) {
    return `<t:${unixSeconds}:${style}>`;
  }

  if (style === "R") {
    const diffSec = Math.round((unixSeconds * 1000 - nowMs) / 1000);
    const absSec = Math.abs(diffSec);
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    if (absSec < 60) return rtf.format(diffSec, "second");
    if (absSec < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
    if (absSec < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
    if (absSec < 2592000) return rtf.format(Math.round(diffSec / 86400), "day");
    if (absSec < 31536000) return rtf.format(Math.round(diffSec / 2592000), "month");
    return rtf.format(Math.round(diffSec / 31536000), "year");
  }

  const optionsByStyle: Record<Exclude<DiscordTimestampStyle, "R">, Intl.DateTimeFormatOptions> = {
    t: { hour: "numeric", minute: "2-digit" },
    T: { hour: "numeric", minute: "2-digit", second: "2-digit" },
    d: { year: "numeric", month: "2-digit", day: "2-digit" },
    D: { year: "numeric", month: "long", day: "numeric" },
    f: { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" },
    F: {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    },
  };

  return new Intl.DateTimeFormat(locale, optionsByStyle[style]).format(date);
}
