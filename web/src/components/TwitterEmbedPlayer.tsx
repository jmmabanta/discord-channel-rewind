import { useEffect, useRef } from "react";

interface TwttrWidgets {
  createTweet: (
    tweetId: string,
    container: HTMLElement,
    options?: Record<string, unknown>,
  ) => Promise<HTMLElement | undefined>;
}

interface TwttrNamespace {
  ready?: (callback: () => void) => void;
  widgets?: TwttrWidgets;
}

declare global {
  interface Window {
    twttr?: TwttrNamespace;
  }
}

const TWITTER_READINESS_TIMEOUT_MS = 8000;

let twitterWidgetsPromise: Promise<TwttrNamespace> | null = null;

function loadTwitterWidgetsApi(): Promise<TwttrNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window unavailable"));
  }
  if (window.twttr?.widgets?.createTweet) {
    return Promise.resolve(window.twttr);
  }
  if (twitterWidgetsPromise) {
    return twitterWidgetsPromise;
  }

  twitterWidgetsPromise = new Promise<TwttrNamespace>((resolve, reject) => {
    const finishReady = () => {
      if (window.twttr?.widgets?.createTweet) {
        resolve(window.twttr);
      } else if (window.twttr?.ready) {
        window.twttr.ready(() => {
          if (window.twttr?.widgets?.createTweet) {
            resolve(window.twttr);
          } else {
            twitterWidgetsPromise = null;
            reject(new Error("Twitter widgets API failed to initialize"));
          }
        });
      } else {
        twitterWidgetsPromise = null;
        reject(new Error("Twitter widgets API failed to initialize"));
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://platform.twitter.com/widgets.js"]',
    );
    if (existing) {
      existing.addEventListener("load", finishReady, { once: true });
      existing.addEventListener(
        "error",
        () => {
          twitterWidgetsPromise = null;
          reject(new Error("Failed to load Twitter widgets API"));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://platform.twitter.com/widgets.js";
    script.async = true;
    script.onload = finishReady;
    script.onerror = () => {
      twitterWidgetsPromise = null;
      reject(new Error("Failed to load Twitter widgets API"));
    };
    document.head.appendChild(script);
  });

  return twitterWidgetsPromise;
}

export interface TwitterEmbedPlayerProps {
  tweetId: string;
  onError: () => void;
}

export function TwitterEmbedPlayer({ tweetId, onError }: TwitterEmbedPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !tweetId) {
      onErrorRef.current();
      return;
    }

    let cancelled = false;
    let settled = false;
    let timeoutId: number | null = null;

    const clearReadinessTimeout = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const reportErrorOnce = () => {
      if (settled || cancelled) return;
      settled = true;
      clearReadinessTimeout();
      onErrorRef.current();
    };

    timeoutId = window.setTimeout(() => {
      reportErrorOnce();
    }, TWITTER_READINESS_TIMEOUT_MS);

    void loadTwitterWidgetsApi()
      .then((twttr) => {
        if (cancelled || !containerRef.current || !twttr.widgets?.createTweet) {
          return;
        }
        const mountEl = document.createElement("div");
        mountEl.className = "twitter-embed-mount";
        containerRef.current.innerHTML = "";
        containerRef.current.appendChild(mountEl);

        return twttr.widgets.createTweet(tweetId, mountEl, {
          theme: "dark",
          dnt: true,
          align: "center",
        });
      })
      .then((el) => {
        if (cancelled || settled) return;
        if (!el) {
          reportErrorOnce();
          return;
        }
        settled = true;
        clearReadinessTimeout();
      })
      .catch(() => {
        reportErrorOnce();
      });

    return () => {
      cancelled = true;
      clearReadinessTimeout();
      if (containerRef.current) {
        containerRef.current.innerHTML = "";
      }
    };
  }, [tweetId]);

  return (
    <div
      ref={containerRef}
      className="external-video-iframe twitter-embed-container"
      data-story-interactive="true"
    />
  );
}
