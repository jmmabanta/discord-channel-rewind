export const DISCORD_APP_FALLBACK_DELAY_MS = 1400;
export const DISCORD_FALLBACK_TOAST_DURATION_MS = 8000;

const DISCORD_HOST_RE = /^(?:www\.)?(?:ptb\.|canary\.)?(?:discord|discordapp)\.com$/i;
const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;

export type NavigatorLike = Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints">;

export interface JumpClickEventLike {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export interface DiscordJumpTarget {
  discordUrl: string;
  httpsUrl: string;
}

export interface WindowFocusTarget {
  addEventListener: (type: "blur" | "pagehide", listener: () => void) => void;
  removeEventListener: (type: "blur" | "pagehide", listener: () => void) => void;
  setTimeout: (handler: () => void, timeout: number) => number;
  clearTimeout: (handle: number) => void;
}

export interface DocumentVisibilityTarget {
  readonly hidden: boolean;
  addEventListener: (type: "visibilitychange", listener: () => void) => void;
  removeEventListener: (type: "visibilitychange", listener: () => void) => void;
}

export interface AttemptDiscordAppLaunchOptions {
  delayMs?: number;
  onFallback: (httpsUrl: string) => void;
  onLaunched?: () => void;
  navigate?: (discordUrl: string) => void;
  windowTarget?: WindowFocusTarget;
  documentTarget?: DocumentVisibilityTarget;
}

export interface DiscordAppLaunchHandle {
  cancel: () => void;
}

/**
 * Converts a canonical Discord message/channel web URL into its native
 * desktop protocol URL (`discord://-/channels/...`). Returns `null` for
 * non-channel URLs or non-Discord hosts.
 */
export function toDiscordAppUrl(httpsUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(httpsUrl);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return null;
  }

  if (!DISCORD_HOST_RE.test(url.hostname)) {
    return null;
  }

  if (!url.pathname.startsWith("/channels/") || url.pathname.length <= "/channels/".length) {
    return null;
  }

  return `discord://-${url.pathname}${url.search}${url.hash}`;
}

/**
 * Detects mobile and tablet devices where iOS Universal Links / Android App
 * Links should handle `https://discord.com/...` directly.
 */
export function isMobileDevice(
  nav: NavigatorLike | undefined = typeof navigator !== "undefined" ? navigator : undefined,
): boolean {
  if (!nav) {
    return false;
  }

  if (MOBILE_UA_RE.test(nav.userAgent)) {
    return true;
  }

  // iPadOS Safari reports a macOS platform string with multi-touch capability.
  return nav.platform === "MacIntel" && nav.maxTouchPoints > 1;
}

/**
 * Returns the desktop protocol and fallback web URLs only when a click is an
 * unmodified primary left-click on a desktop device for a valid Discord
 * `/channels/...` URL.
 */
export function shouldInterceptForDiscordApp(
  event: JumpClickEventLike,
  httpsUrl: string,
  nav?: NavigatorLike,
): DiscordJumpTarget | null {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    isMobileDevice(nav)
  ) {
    return null;
  }

  const discordUrl = toDiscordAppUrl(httpsUrl);
  if (!discordUrl) {
    return null;
  }

  return { discordUrl, httpsUrl };
}

/**
 * Navigates to `discordUrl` and monitors browser focus loss. If focus leaves
 * before `delayMs`, assumes the native app opened and calls `onLaunched`.
 * Otherwise calls `onFallback(httpsUrl)` so the UI can offer a browser link.
 */
export function attemptDiscordAppLaunch(
  discordUrl: string,
  httpsUrl: string,
  options: AttemptDiscordAppLaunchOptions,
): DiscordAppLaunchHandle {
  const {
    delayMs = DISCORD_APP_FALLBACK_DELAY_MS,
    onFallback,
    onLaunched,
    windowTarget = typeof window !== "undefined" ? window : undefined,
    documentTarget = typeof document !== "undefined" ? document : undefined,
    navigate = windowTarget ? (url: string) => window.location.assign(url) : undefined,
  } = options;

  let settled = false;
  let timerId: number | null = null;

  const cleanup = () => {
    if (timerId !== null && windowTarget) {
      windowTarget.clearTimeout(timerId);
      timerId = null;
    }
    windowTarget?.removeEventListener("blur", handleFocusLoss);
    windowTarget?.removeEventListener("pagehide", handleFocusLoss);
    documentTarget?.removeEventListener("visibilitychange", handleVisibilityChange);
  };

  const handleFocusLoss = () => {
    if (settled) return;
    settled = true;
    cleanup();
    onLaunched?.();
  };

  const handleVisibilityChange = () => {
    if (documentTarget?.hidden) {
      handleFocusLoss();
    }
  };

  const triggerFallback = () => {
    if (settled) return;
    settled = true;
    cleanup();
    onFallback(httpsUrl);
  };

  windowTarget?.addEventListener("blur", handleFocusLoss);
  windowTarget?.addEventListener("pagehide", handleFocusLoss);
  documentTarget?.addEventListener("visibilitychange", handleVisibilityChange);

  if (windowTarget) {
    timerId = windowTarget.setTimeout(triggerFallback, delayMs);
  }

  try {
    navigate?.(discordUrl);
  } catch {
    triggerFallback();
  }

  return {
    cancel() {
      if (settled) return;
      settled = true;
      cleanup();
    },
  };
}
