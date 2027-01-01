import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attemptDiscordAppLaunch,
  DISCORD_APP_FALLBACK_DELAY_MS,
  isMobileDevice,
  shouldInterceptForDiscordApp,
  toDiscordAppUrl,
  type DocumentVisibilityTarget,
  type JumpClickEventLike,
  type NavigatorLike,
  type WindowFocusTarget,
} from "./discordJump";

const DESKTOP_NAV: NavigatorLike = {
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  platform: "Linux x86_64",
  maxTouchPoints: 0,
};

const MAC_DESKTOP_NAV: NavigatorLike = {
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
  platform: "MacIntel",
  maxTouchPoints: 0,
};

const IPADOS_NAV: NavigatorLike = {
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
  platform: "MacIntel",
  maxTouchPoints: 5,
};

const IPHONE_NAV: NavigatorLike = {
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  platform: "iPhone",
  maxTouchPoints: 5,
};

const ANDROID_NAV: NavigatorLike = {
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
  platform: "Linux armv8l",
  maxTouchPoints: 5,
};

const IPAD_UA_NAV: NavigatorLike = {
  userAgent:
    "Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1",
  platform: "iPad",
  maxTouchPoints: 5,
};

function makeClickEvent(overrides: Partial<JumpClickEventLike> = {}): JumpClickEventLike {
  return {
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...overrides,
  };
}

function createFakeEnv() {
  const windowListeners = new Map<"blur" | "pagehide", Set<() => void>>();
  const documentListeners = new Set<() => void>();
  let hidden = false;

  const windowTarget: WindowFocusTarget = {
    addEventListener(type, listener) {
      let set = windowListeners.get(type);
      if (!set) {
        set = new Set();
        windowListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      windowListeners.get(type)?.delete(listener);
    },
    setTimeout(handler, timeout) {
      return globalThis.setTimeout(handler, timeout) as unknown as number;
    },
    clearTimeout(handle) {
      globalThis.clearTimeout(handle as unknown as ReturnType<typeof globalThis.setTimeout>);
    },
  };

  const documentTarget: DocumentVisibilityTarget = {
    get hidden() {
      return hidden;
    },
    addEventListener(_type, listener) {
      documentListeners.add(listener);
    },
    removeEventListener(_type, listener) {
      documentListeners.delete(listener);
    },
  };

  return {
    windowTarget,
    documentTarget,
    emitWindow(type: "blur" | "pagehide") {
      for (const listener of [...(windowListeners.get(type) ?? [])]) {
        listener();
      }
    },
    setHiddenAndEmit(nextHidden: boolean) {
      hidden = nextHidden;
      for (const listener of [...documentListeners]) {
        listener();
      }
    },
    listenerCounts() {
      return {
        blur: windowListeners.get("blur")?.size ?? 0,
        pagehide: windowListeners.get("pagehide")?.size ?? 0,
        visibilitychange: documentListeners.size,
      };
    },
  };
}

describe("toDiscordAppUrl", () => {
  it("converts standard guild message URLs to discord://- URLs", () => {
    expect(toDiscordAppUrl("https://discord.com/channels/123/456/789")).toBe(
      "discord://-/channels/123/456/789",
    );
  });

  it("converts @me DM message URLs", () => {
    expect(toDiscordAppUrl("https://discord.com/channels/@me/456/789")).toBe(
      "discord://-/channels/@me/456/789",
    );
  });

  it("supports www, ptb, canary, and legacy discordapp.com hosts", () => {
    expect(toDiscordAppUrl("https://www.discord.com/channels/1/2/3")).toBe(
      "discord://-/channels/1/2/3",
    );
    expect(toDiscordAppUrl("https://ptb.discord.com/channels/1/2/3")).toBe(
      "discord://-/channels/1/2/3",
    );
    expect(toDiscordAppUrl("https://canary.discord.com/channels/1/2/3")).toBe(
      "discord://-/channels/1/2/3",
    );
    expect(toDiscordAppUrl("https://discordapp.com/channels/1/2/3")).toBe(
      "discord://-/channels/1/2/3",
    );
    expect(toDiscordAppUrl("https://canary.discordapp.com/channels/1/2/3")).toBe(
      "discord://-/channels/1/2/3",
    );
  });

  it("preserves query parameters and hash fragments", () => {
    expect(toDiscordAppUrl("https://discord.com/channels/1/2/3?foo=bar#anchor")).toBe(
      "discord://-/channels/1/2/3?foo=bar#anchor",
    );
  });

  it("rejects non-channel Discord URLs, non-Discord hosts, and invalid URLs", () => {
    expect(toDiscordAppUrl("https://discord.com/oauth2/authorize?client_id=1")).toBeNull();
    expect(toDiscordAppUrl("https://discord.com/channels/")).toBeNull();
    expect(toDiscordAppUrl("https://example.com/channels/1/2/3")).toBeNull();
    expect(toDiscordAppUrl("https://notdiscord.com/channels/1/2/3")).toBeNull();
    expect(toDiscordAppUrl("discord://-/channels/1/2/3")).toBeNull();
    expect(toDiscordAppUrl("not a url")).toBeNull();
    expect(toDiscordAppUrl("")).toBeNull();
  });
});

describe("isMobileDevice", () => {
  it("returns false for desktop browsers including macOS without multi-touch", () => {
    expect(isMobileDevice(DESKTOP_NAV)).toBe(false);
    expect(isMobileDevice(MAC_DESKTOP_NAV)).toBe(false);
    expect(isMobileDevice(undefined)).toBe(false);
  });

  it("returns true for iPhone, iPad, Android, and iPadOS desktop-mode Safari", () => {
    expect(isMobileDevice(IPHONE_NAV)).toBe(true);
    expect(isMobileDevice(IPAD_UA_NAV)).toBe(true);
    expect(isMobileDevice(ANDROID_NAV)).toBe(true);
    expect(isMobileDevice(IPADOS_NAV)).toBe(true);
  });
});

describe("shouldInterceptForDiscordApp", () => {
  const validUrl = "https://discord.com/channels/111/222/333";

  it("returns discord and https URLs for a plain desktop left-click", () => {
    expect(shouldInterceptForDiscordApp(makeClickEvent(), validUrl, DESKTOP_NAV)).toEqual({
      discordUrl: "discord://-/channels/111/222/333",
      httpsUrl: validUrl,
    });
  });

  it("returns null for middle-click, modifier clicks, and prevented events", () => {
    expect(
      shouldInterceptForDiscordApp(makeClickEvent({ button: 1 }), validUrl, DESKTOP_NAV),
    ).toBeNull();
    expect(
      shouldInterceptForDiscordApp(makeClickEvent({ ctrlKey: true }), validUrl, DESKTOP_NAV),
    ).toBeNull();
    expect(
      shouldInterceptForDiscordApp(makeClickEvent({ metaKey: true }), validUrl, DESKTOP_NAV),
    ).toBeNull();
    expect(
      shouldInterceptForDiscordApp(makeClickEvent({ shiftKey: true }), validUrl, DESKTOP_NAV),
    ).toBeNull();
    expect(
      shouldInterceptForDiscordApp(makeClickEvent({ altKey: true }), validUrl, DESKTOP_NAV),
    ).toBeNull();
    expect(
      shouldInterceptForDiscordApp(
        makeClickEvent({ defaultPrevented: true }),
        validUrl,
        DESKTOP_NAV,
      ),
    ).toBeNull();
  });

  it("returns null on mobile devices and for non-channel URLs", () => {
    expect(shouldInterceptForDiscordApp(makeClickEvent(), validUrl, IPHONE_NAV)).toBeNull();
    expect(shouldInterceptForDiscordApp(makeClickEvent(), validUrl, ANDROID_NAV)).toBeNull();
    expect(shouldInterceptForDiscordApp(makeClickEvent(), validUrl, IPADOS_NAV)).toBeNull();
    expect(
      shouldInterceptForDiscordApp(
        makeClickEvent(),
        "https://discord.com/oauth2/authorize",
        DESKTOP_NAV,
      ),
    ).toBeNull();
  });
});

describe("attemptDiscordAppLaunch", () => {
  const discordUrl = "discord://-/channels/1/2/3";
  const httpsUrl = "https://discord.com/channels/1/2/3";

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("navigates immediately and triggers onFallback after 1400ms without focus loss", () => {
    const env = createFakeEnv();
    const navigate = vi.fn();
    const onFallback = vi.fn();
    const onLaunched = vi.fn();

    attemptDiscordAppLaunch(discordUrl, httpsUrl, {
      navigate,
      onFallback,
      onLaunched,
      windowTarget: env.windowTarget,
      documentTarget: env.documentTarget,
    });

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(discordUrl);

    vi.advanceTimersByTime(DISCORD_APP_FALLBACK_DELAY_MS - 1);
    expect(onFallback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(onFallback).toHaveBeenCalledWith(httpsUrl);
    expect(onLaunched).not.toHaveBeenCalled();
    expect(env.listenerCounts()).toEqual({ blur: 0, pagehide: 0, visibilitychange: 0 });
  });

  it.each(["blur", "pagehide"] as const)(
    "cancels fallback and invokes onLaunched on window %s",
    (eventType) => {
      const env = createFakeEnv();
      const navigate = vi.fn();
      const onFallback = vi.fn();
      const onLaunched = vi.fn();

      attemptDiscordAppLaunch(discordUrl, httpsUrl, {
        navigate,
        onFallback,
        onLaunched,
        windowTarget: env.windowTarget,
        documentTarget: env.documentTarget,
      });

      env.emitWindow(eventType);
      vi.advanceTimersByTime(DISCORD_APP_FALLBACK_DELAY_MS);

      expect(onLaunched).toHaveBeenCalledTimes(1);
      expect(onFallback).not.toHaveBeenCalled();
      expect(env.listenerCounts()).toEqual({ blur: 0, pagehide: 0, visibilitychange: 0 });
    },
  );

  it("treats visibilitychange as launch only when document.hidden is true", () => {
    const env = createFakeEnv();
    const onFallback = vi.fn();
    const onLaunched = vi.fn();

    attemptDiscordAppLaunch(discordUrl, httpsUrl, {
      navigate: vi.fn(),
      onFallback,
      onLaunched,
      windowTarget: env.windowTarget,
      documentTarget: env.documentTarget,
    });

    env.setHiddenAndEmit(false);
    expect(onLaunched).not.toHaveBeenCalled();

    env.setHiddenAndEmit(true);
    vi.advanceTimersByTime(DISCORD_APP_FALLBACK_DELAY_MS);

    expect(onLaunched).toHaveBeenCalledTimes(1);
    expect(onFallback).not.toHaveBeenCalled();
    expect(env.listenerCounts()).toEqual({ blur: 0, pagehide: 0, visibilitychange: 0 });
  });

  it("cleans up listeners and suppresses callbacks when cancelled", () => {
    const env = createFakeEnv();
    const onFallback = vi.fn();
    const onLaunched = vi.fn();

    const handle = attemptDiscordAppLaunch(discordUrl, httpsUrl, {
      navigate: vi.fn(),
      onFallback,
      onLaunched,
      windowTarget: env.windowTarget,
      documentTarget: env.documentTarget,
    });

    handle.cancel();
    env.emitWindow("blur");
    vi.advanceTimersByTime(DISCORD_APP_FALLBACK_DELAY_MS);

    expect(onLaunched).not.toHaveBeenCalled();
    expect(onFallback).not.toHaveBeenCalled();
    expect(env.listenerCounts()).toEqual({ blur: 0, pagehide: 0, visibilitychange: 0 });
  });

  it("falls back immediately if navigate throws", () => {
    const env = createFakeEnv();
    const onFallback = vi.fn();
    const onLaunched = vi.fn();

    attemptDiscordAppLaunch(discordUrl, httpsUrl, {
      navigate: () => {
        throw new Error("Protocol blocked");
      },
      onFallback,
      onLaunched,
      windowTarget: env.windowTarget,
      documentTarget: env.documentTarget,
    });

    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(onFallback).toHaveBeenCalledWith(httpsUrl);
    expect(onLaunched).not.toHaveBeenCalled();
    expect(env.listenerCounts()).toEqual({ blur: 0, pagehide: 0, visibilitychange: 0 });
  });
});
