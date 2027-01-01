export type ExternalVideoAspect = "16:9" | "9:16" | "4:5" | "tweet";

export type ExternalVideoPlayerKind = "youtube" | "vimeo" | "twitch-vod" | "twitter" | "iframe";

export interface ExternalVideoEmbed {
  provider: string;
  embedUrl: string;
  aspect: ExternalVideoAspect;
  fallbackThumbnailUrl?: string;
  autoPlaySupported: boolean;
  playerKind: ExternalVideoPlayerKind;
  supportsPlaybackSync: boolean;
  videoId?: string;
  startSeconds?: number;
  timeParam?: string;
  parentHostname?: string;
}

export interface ResolveExternalVideoOptions {
  parentHostname?: string;
  muted?: boolean;
}

export interface ParsedVimeoMessage {
  event: string;
  percent?: number;
  seconds?: number;
  duration?: number;
}

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const TWITCH_CLIP_SLUG_RE = /^[a-zA-Z0-9_-]+$/;
const TWITCH_CHANNEL_RE = /^[a-zA-Z0-9_]{2,25}$/;
const DIGITS_RE = /^\d+$/;
const ALNUM_RE = /^[a-zA-Z0-9]+$/;
const INSTAGRAM_SHORTCODE_RE = /^[a-zA-Z0-9_-]+$/;
const SUBREDDIT_RE = /^[a-zA-Z0-9_]+$/;

const TWITCH_RESERVED_PATHS = new Set([
  "videos",
  "directory",
  "downloads",
  "jobs",
  "p",
  "settings",
  "subscriptions",
  "inventory",
  "drops",
  "wallet",
  "search",
  "clip",
  "clips",
]);

function parseYouTubeStartSeconds(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return undefined;

  if (/^\d+s?$/.test(trimmed)) {
    const secs = Number.parseInt(trimmed.replace(/s$/, ""), 10);
    return Number.isFinite(secs) && secs > 0 ? secs : undefined;
  }

  const hmsMatch = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(trimmed);
  if (!hmsMatch) return undefined;

  const hours = hmsMatch[1] ? Number.parseInt(hmsMatch[1], 10) : 0;
  const minutes = hmsMatch[2] ? Number.parseInt(hmsMatch[2], 10) : 0;
  const seconds = hmsMatch[3] ? Number.parseInt(hmsMatch[3], 10) : 0;
  const total = hours * 3600 + minutes * 60 + seconds;
  return total > 0 ? total : undefined;
}

function getPathSegments(pathname: string): string[] {
  return pathname
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function resolveYouTube(parsed: URL, host: string, muted: boolean): ExternalVideoEmbed | undefined {
  const segments = getPathSegments(parsed.pathname);
  let videoId: string | undefined;
  let aspect: ExternalVideoAspect = "16:9";

  if (host === "youtu.be") {
    videoId = segments[0];
  } else if (
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtube-nocookie.com"
  ) {
    if (segments[0] === "watch") {
      videoId = parsed.searchParams.get("v") ?? undefined;
    } else if (segments[0] === "shorts" && segments[1]) {
      videoId = segments[1];
      aspect = "9:16";
    } else if ((segments[0] === "live" || segments[0] === "embed") && segments[1]) {
      videoId = segments[1];
    }
  }

  if (!videoId || !YOUTUBE_ID_RE.test(videoId)) {
    return undefined;
  }

  const startSeconds = parseYouTubeStartSeconds(
    parsed.searchParams.get("t") ?? parsed.searchParams.get("start"),
  );
  const startSuffix = startSeconds ? `&start=${startSeconds}` : "";
  const muteSuffix = muted ? "&mute=1" : "";

  return {
    provider: "YouTube",
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0${muteSuffix}${startSuffix}`,
    aspect,
    fallbackThumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    autoPlaySupported: true,
    playerKind: "youtube",
    supportsPlaybackSync: true,
    videoId,
    startSeconds,
  };
}

function resolveTwitch(
  parsed: URL,
  host: string,
  parent: string,
  muted: boolean,
): ExternalVideoEmbed | undefined {
  const segments = getPathSegments(parsed.pathname);
  const encodedParent = encodeURIComponent(parent);
  const muteSuffix = muted ? "&muted=true" : "";

  if (host === "clips.twitch.tv") {
    let slug: string | undefined;
    if (segments[0] === "embed") {
      slug = parsed.searchParams.get("clip") ?? undefined;
    } else if (segments.length === 1) {
      slug = segments[0];
    }
    if (!slug || !TWITCH_CLIP_SLUG_RE.test(slug)) {
      return undefined;
    }
    return {
      provider: "Twitch",
      embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(slug)}&parent=${encodedParent}&autoplay=true${muteSuffix}`,
      aspect: "16:9",
      autoPlaySupported: true,
      playerKind: "iframe",
      supportsPlaybackSync: false,
    };
  }

  if (host === "twitch.tv" || host === "m.twitch.tv") {
    if (segments.length >= 3 && segments[1] === "clip" && segments[2]) {
      const slug = segments[2];
      if (!TWITCH_CLIP_SLUG_RE.test(slug)) {
        return undefined;
      }
      return {
        provider: "Twitch",
        embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(slug)}&parent=${encodedParent}&autoplay=true${muteSuffix}`,
        aspect: "16:9",
        autoPlaySupported: true,
        playerKind: "iframe",
        supportsPlaybackSync: false,
      };
    }

    if (segments[0] === "videos" && segments[1] && DIGITS_RE.test(segments[1])) {
      const timeParam = parsed.searchParams.get("t")?.trim() || undefined;
      const timeSuffix = timeParam ? `&time=${encodeURIComponent(timeParam)}` : "";
      return {
        provider: "Twitch",
        embedUrl: `https://player.twitch.tv/?video=${segments[1]}&parent=${encodedParent}&autoplay=true${muteSuffix}${timeSuffix}`,
        aspect: "16:9",
        autoPlaySupported: true,
        playerKind: "twitch-vod",
        supportsPlaybackSync: true,
        videoId: segments[1],
        timeParam,
        parentHostname: parent,
      };
    }

    if (segments.length === 1 && segments[0]) {
      const channel = segments[0];
      if (TWITCH_CHANNEL_RE.test(channel) && !TWITCH_RESERVED_PATHS.has(channel.toLowerCase())) {
        return {
          provider: "Twitch",
          embedUrl: `https://player.twitch.tv/?channel=${encodeURIComponent(channel)}&parent=${encodedParent}&autoplay=true${muteSuffix}`,
          aspect: "16:9",
          autoPlaySupported: true,
          playerKind: "iframe",
          supportsPlaybackSync: false,
        };
      }
    }
  }

  return undefined;
}

function resolveTwitter(parsed: URL, host: string): ExternalVideoEmbed | undefined {
  if (
    host !== "twitter.com" &&
    host !== "mobile.twitter.com" &&
    host !== "x.com" &&
    host !== "mobile.x.com" &&
    host !== "fxtwitter.com" &&
    host !== "vxtwitter.com" &&
    host !== "fixupx.com" &&
    host !== "fixvx.com"
  ) {
    return undefined;
  }

  const segments = getPathSegments(parsed.pathname);
  let tweetId: string | undefined;

  if (
    segments.length >= 4 &&
    segments[0] === "i" &&
    segments[1] === "web" &&
    segments[2] === "status"
  ) {
    tweetId = segments[3];
  } else if (segments.length >= 3 && (segments[1] === "status" || segments[1] === "statuses")) {
    tweetId = segments[2];
  }

  if (!tweetId || !DIGITS_RE.test(tweetId)) {
    return undefined;
  }

  return {
    provider: "X / Twitter",
    embedUrl: `https://platform.twitter.com/embed/Tweet.html?id=${tweetId}&theme=dark&dnt=true`,
    aspect: "tweet",
    autoPlaySupported: false,
    playerKind: "twitter",
    supportsPlaybackSync: false,
    videoId: tweetId,
  };
}

function resolveTikTok(parsed: URL, host: string): ExternalVideoEmbed | undefined {
  if (host !== "tiktok.com" && host !== "m.tiktok.com") {
    return undefined;
  }

  const segments = getPathSegments(parsed.pathname);
  let videoId: string | undefined;

  if (segments.length >= 3 && segments[0]?.startsWith("@") && segments[1] === "video") {
    videoId = segments[2];
  } else if (segments.length >= 3 && segments[0] === "embed" && segments[1] === "v2") {
    videoId = segments[2];
  }

  if (!videoId || !DIGITS_RE.test(videoId)) {
    return undefined;
  }

  return {
    provider: "TikTok",
    embedUrl: `https://www.tiktok.com/embed/v2/${videoId}`,
    aspect: "9:16",
    autoPlaySupported: false,
    playerKind: "iframe",
    supportsPlaybackSync: false,
  };
}

function resolveVimeo(parsed: URL, host: string, muted: boolean): ExternalVideoEmbed | undefined {
  if (host !== "vimeo.com" && host !== "player.vimeo.com") {
    return undefined;
  }

  const segments = getPathSegments(parsed.pathname);
  let videoId: string | undefined;
  let privateHash: string | undefined;

  if (host === "player.vimeo.com" && segments[0] === "video" && segments[1]) {
    videoId = segments[1];
  } else if (segments[0] === "channels" && segments[2]) {
    videoId = segments[2];
  } else if (segments[0] === "video" && segments[1]) {
    videoId = segments[1];
  } else if (segments[0] && DIGITS_RE.test(segments[0])) {
    videoId = segments[0];
    if (segments[1] && ALNUM_RE.test(segments[1])) {
      privateHash = segments[1];
    }
  }

  if (!videoId || !DIGITS_RE.test(videoId)) {
    return undefined;
  }

  const hashSuffix = privateHash ? `&h=${privateHash}` : "";
  const muteSuffix = muted ? "&muted=1" : "";
  return {
    provider: "Vimeo",
    embedUrl: `https://player.vimeo.com/video/${videoId}?autoplay=1&api=1&playsinline=1${muteSuffix}${hashSuffix}`,
    aspect: "16:9",
    autoPlaySupported: true,
    playerKind: "vimeo",
    supportsPlaybackSync: true,
    videoId,
  };
}

function resolveStreamable(
  parsed: URL,
  host: string,
  muted: boolean,
): ExternalVideoEmbed | undefined {
  if (host !== "streamable.com") {
    return undefined;
  }

  const segments = getPathSegments(parsed.pathname);
  let shortcode: string | undefined;

  if (segments[0] === "e" && segments[1]) {
    shortcode = segments[1];
  } else if (segments.length === 1 && segments[0]) {
    shortcode = segments[0];
  }

  if (!shortcode || !ALNUM_RE.test(shortcode)) {
    return undefined;
  }

  const muteSuffix = muted ? "&muted=1" : "";
  return {
    provider: "Streamable",
    embedUrl: `https://streamable.com/e/${shortcode}?autoplay=1${muteSuffix}`,
    aspect: "16:9",
    autoPlaySupported: true,
    playerKind: "iframe",
    supportsPlaybackSync: false,
  };
}

function resolveInstagram(parsed: URL, host: string): ExternalVideoEmbed | undefined {
  if (host !== "instagram.com") {
    return undefined;
  }

  const segments = getPathSegments(parsed.pathname);
  const rawKind = segments[0]?.toLowerCase();
  const shortcode = segments[1];

  if (
    !shortcode ||
    !INSTAGRAM_SHORTCODE_RE.test(shortcode) ||
    (rawKind !== "reel" && rawKind !== "reels" && rawKind !== "p" && rawKind !== "tv")
  ) {
    return undefined;
  }

  const kind = rawKind === "reels" ? "reel" : rawKind;
  return {
    provider: "Instagram",
    embedUrl: `https://www.instagram.com/${kind}/${shortcode}/embed/`,
    aspect: "4:5",
    autoPlaySupported: false,
    playerKind: "iframe",
    supportsPlaybackSync: false,
  };
}

function resolveReddit(parsed: URL, host: string): ExternalVideoEmbed | undefined {
  if (
    host !== "reddit.com" &&
    host !== "old.reddit.com" &&
    host !== "np.reddit.com" &&
    host !== "vxreddit.com" &&
    host !== "rxddit.com"
  ) {
    return undefined;
  }

  const segments = getPathSegments(parsed.pathname);
  if (
    segments.length >= 4 &&
    segments[0] === "r" &&
    segments[1] &&
    segments[2] === "comments" &&
    segments[3] &&
    SUBREDDIT_RE.test(segments[1]) &&
    ALNUM_RE.test(segments[3])
  ) {
    return {
      provider: "Reddit",
      embedUrl: `https://embed.reddit.com/r/${segments[1]}/comments/${segments[3]}/?embed=true&theme=dark`,
      aspect: "4:5",
      autoPlaySupported: false,
      playerKind: "iframe",
      supportsPlaybackSync: false,
    };
  }

  return undefined;
}

export function parseVimeoMessage(raw: unknown): ParsedVimeoMessage | null {
  let payload: unknown = raw;
  if (typeof raw === "string") {
    try {
      payload = JSON.parse(raw);
    } catch {
      return null;
    }
  }

  if (!payload || typeof payload !== "object") {
    return null;
  }

  const record = payload as Record<string, unknown>;
  if (typeof record.event !== "string" || record.event.length === 0) {
    return null;
  }

  const result: ParsedVimeoMessage = { event: record.event };
  if (record.data && typeof record.data === "object") {
    const data = record.data as Record<string, unknown>;
    if (typeof data.percent === "number" && Number.isFinite(data.percent)) {
      result.percent = data.percent;
    }
    if (typeof data.seconds === "number" && Number.isFinite(data.seconds)) {
      result.seconds = data.seconds;
    }
    if (typeof data.duration === "number" && Number.isFinite(data.duration)) {
      result.duration = data.duration;
    }
  }

  return result;
}

export function resolveExternalVideoEmbed(
  rawUrl: string | undefined,
  options?: string | ResolveExternalVideoOptions,
): ExternalVideoEmbed | undefined {
  if (!rawUrl) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return undefined;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }

  const normalizedOptions: ResolveExternalVideoOptions =
    typeof options === "string" ? { parentHostname: options } : (options ?? {});
  const muted = Boolean(normalizedOptions.muted);

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const parent =
    normalizedOptions.parentHostname?.trim() ||
    (typeof window !== "undefined" && window.location.hostname
      ? window.location.hostname
      : "localhost");

  return (
    resolveYouTube(parsed, host, muted) ??
    resolveTwitch(parsed, host, parent, muted) ??
    resolveTwitter(parsed, host) ??
    resolveTikTok(parsed, host) ??
    resolveVimeo(parsed, host, muted) ??
    resolveStreamable(parsed, host, muted) ??
    resolveInstagram(parsed, host) ??
    resolveReddit(parsed, host)
  );
}
