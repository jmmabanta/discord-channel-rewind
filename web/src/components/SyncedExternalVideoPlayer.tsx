import { useEffect, useId, useMemo, useRef } from "react";
import { parseVimeoMessage, type ExternalVideoEmbed } from "../story/externalVideoEmbed";

export interface SyncedExternalVideoPlayerProps {
  embed: ExternalVideoEmbed;
  title: string;
  isActive: boolean;
  isPaused: boolean;
  isMuted: boolean;
  volume: number;
  onAutoplayMutedFallback: () => void;
  onVideoProgress: (ratio: number) => void;
  onVideoEnded: () => void;
  onVideoError: () => void;
}

interface YTPlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  mute: () => void;
  unMute: () => void;
  setVolume: (volume: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTPlayerOptions {
  host?: string;
  videoId: string;
  width?: string | number;
  height?: string | number;
  playerVars?: Record<string, string | number | undefined>;
  events?: {
    onReady?: (event: { target: YTPlayer }) => void;
    onStateChange?: (event: { target: YTPlayer; data: number }) => void;
    onError?: () => void;
  };
}

interface YTNamespace {
  Player: new (element: HTMLElement, options: YTPlayerOptions) => YTPlayer;
}

interface TwitchPlayer {
  play: () => void;
  pause: () => void;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  addEventListener: (event: string, callback: () => void) => void;
}

interface TwitchPlayerOptions {
  video: string;
  parent: string[];
  width?: string | number;
  height?: string | number;
  autoplay?: boolean;
  muted?: boolean;
  time?: string;
}

interface TwitchNamespace {
  Player: {
    new (element: HTMLElement, options: TwitchPlayerOptions): TwitchPlayer;
    READY: string;
    PLAYING: string;
    ENDED: string;
    PAUSE: string;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
    Twitch?: TwitchNamespace;
  }
}

const READINESS_TIMEOUT_MS = 5000;
const AUTOPLAY_FALLBACK_DELAY_MS = 1500;

let youtubeApiPromise: Promise<YTNamespace> | null = null;
let twitchApiPromise: Promise<TwitchNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window unavailable"));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (youtubeApiPromise) {
    return youtubeApiPromise;
  }

  youtubeApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        youtubeApiPromise = null;
        reject(new Error("YouTube IFrame API failed to initialize"));
      }
    };

    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      youtubeApiPromise = null;
      reject(new Error("Failed to load YouTube IFrame API"));
    };
    document.head.appendChild(script);
  });

  return youtubeApiPromise;
}

function loadTwitchEmbedApi(): Promise<TwitchNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window unavailable"));
  }
  if (window.Twitch?.Player) {
    return Promise.resolve(window.Twitch);
  }
  if (twitchApiPromise) {
    return twitchApiPromise;
  }

  twitchApiPromise = new Promise<TwitchNamespace>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://player.twitch.tv/js/embed/v1.js";
    script.async = true;
    script.onload = () => {
      if (window.Twitch?.Player) {
        resolve(window.Twitch);
      } else {
        twitchApiPromise = null;
        reject(new Error("Twitch Embed API failed to initialize"));
      }
    };
    script.onerror = () => {
      twitchApiPromise = null;
      reject(new Error("Failed to load Twitch Embed API"));
    };
    document.head.appendChild(script);
  });

  return twitchApiPromise;
}

function YouTubeSyncedPlayer({
  embed,
  isActive,
  isPaused,
  isMuted,
  volume,
  onAutoplayMutedFallback,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
}: SyncedExternalVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const readyRef = useRef(false);
  const erroredRef = useRef(false);

  const isActiveRef = useRef(isActive);
  const isPausedRef = useRef(isPaused);
  const isMutedRef = useRef(isMuted);
  const volumeRef = useRef(volume);
  const onProgressRef = useRef(onVideoProgress);
  const onEndedRef = useRef(onVideoEnded);
  const onErrorRef = useRef(onVideoError);
  const onMutedFallbackRef = useRef(onAutoplayMutedFallback);

  useEffect(() => {
    isActiveRef.current = isActive;
    isPausedRef.current = isPaused;
    isMutedRef.current = isMuted;
    volumeRef.current = volume;
    onProgressRef.current = onVideoProgress;
    onEndedRef.current = onVideoEnded;
    onErrorRef.current = onVideoError;
    onMutedFallbackRef.current = onAutoplayMutedFallback;
  }, [
    isActive,
    isMuted,
    isPaused,
    onAutoplayMutedFallback,
    onVideoEnded,
    onVideoError,
    onVideoProgress,
    volume,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    const videoId = embed.videoId;
    if (!container || !videoId) {
      onErrorRef.current();
      return;
    }

    let cancelled = false;
    let pollId: number | null = null;
    let autoplayCheckId: number | null = null;

    const stopPolling = () => {
      if (pollId !== null) {
        window.clearInterval(pollId);
        pollId = null;
      }
    };

    const reportErrorOnce = () => {
      if (erroredRef.current) return;
      erroredRef.current = true;
      stopPolling();
      onErrorRef.current();
    };

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !containerRef.current) return;
        const mountEl = document.createElement("div");
        mountEl.style.width = "100%";
        mountEl.style.height = "100%";
        containerRef.current.innerHTML = "";
        containerRef.current.appendChild(mountEl);

        const player = new YT.Player(mountEl, {
          host: "https://www.youtube-nocookie.com",
          videoId,
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: isActiveRef.current && !isPausedRef.current ? 1 : 0,
            rel: 0,
            playsinline: 1,
            enablejsapi: 1,
            mute: isMutedRef.current ? 1 : 0,
            ...(embed.startSeconds ? { start: embed.startSeconds } : {}),
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              readyRef.current = true;
              const target = event.target;
              if (isMutedRef.current) {
                target.mute();
              } else {
                target.unMute();
                target.setVolume(Math.round(Math.max(0, Math.min(1, volumeRef.current)) * 100));
              }

              if (isActiveRef.current && !isPausedRef.current) {
                target.playVideo();
                autoplayCheckId = window.setTimeout(() => {
                  if (
                    cancelled ||
                    !isActiveRef.current ||
                    isPausedRef.current ||
                    isMutedRef.current
                  ) {
                    return;
                  }
                  const state = target.getPlayerState();
                  if (state !== 1 && state !== 3) {
                    target.mute();
                    onMutedFallbackRef.current();
                    target.playVideo();
                  }
                }, AUTOPLAY_FALLBACK_DELAY_MS);
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const target = event.target;
              if (event.data === 1) {
                const duration = target.getDuration();
                if (!Number.isFinite(duration) || duration <= 0) {
                  reportErrorOnce();
                  return;
                }
                stopPolling();
                pollId = window.setInterval(() => {
                  if (!isActiveRef.current) return;
                  const total = target.getDuration();
                  const current = target.getCurrentTime();
                  if (Number.isFinite(total) && total > 0 && Number.isFinite(current)) {
                    onProgressRef.current(Math.min(1, Math.max(0, current / total)));
                  }
                }, 200);
              } else if (event.data === 0) {
                stopPolling();
                if (isActiveRef.current) {
                  onProgressRef.current(1);
                  onEndedRef.current();
                }
              } else if (event.data === 2 || event.data === 5) {
                stopPolling();
              }
            },
            onError: () => {
              if (!cancelled) {
                reportErrorOnce();
              }
            },
          },
        });

        playerRef.current = player;
      })
      .catch(() => {
        if (!cancelled) {
          reportErrorOnce();
        }
      });

    return () => {
      cancelled = true;
      stopPolling();
      if (autoplayCheckId !== null) {
        window.clearTimeout(autoplayCheckId);
      }
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore destroy errors on unmount
        }
        playerRef.current = null;
      }
      readyRef.current = false;
      if (containerRef.current) {
        containerRef.current.innerHTML = "";
      }
    };
  }, [embed.startSeconds, embed.videoId]);

  // Readiness fallback timeout
  useEffect(() => {
    if (!isActive || isPaused || readyRef.current || erroredRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!readyRef.current && !erroredRef.current) {
        erroredRef.current = true;
        onErrorRef.current();
      }
    }, READINESS_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [isActive, isPaused]);

  // Sync mute & volume
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    if (isMuted) {
      player.mute();
    } else {
      player.unMute();
      player.setVolume(Math.round(Math.max(0, Math.min(1, volume)) * 100));
    }
  }, [isMuted, volume]);

  // Sync active & pause state
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    if (!isActive || isPaused) {
      player.pauseVideo();
    } else {
      player.playVideo();
    }
  }, [isActive, isPaused]);

  return <div ref={containerRef} className="external-video-iframe" data-story-interactive="true" />;
}

function VimeoSyncedPlayer({
  embed,
  title,
  isActive,
  isPaused,
  isMuted,
  volume,
  onAutoplayMutedFallback,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
}: SyncedExternalVideoPlayerProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const readyRef = useRef(false);
  const hasPlayedRef = useRef(false);
  const erroredRef = useRef(false);
  const rawId = useId();
  const playerId = useMemo(() => `vimeo-${rawId.replace(/[^a-zA-Z0-9]/g, "")}`, [rawId]);

  const initialAutoplayRef = useRef(isActive && !isPaused);
  const initialMutedRef = useRef(isMuted);

  const vimeoSrc = useMemo(() => {
    const url = new URL(embed.embedUrl);
    url.searchParams.set("api", "1");
    url.searchParams.set("playsinline", "1");
    url.searchParams.set("player_id", playerId);
    url.searchParams.set("autoplay", initialAutoplayRef.current ? "1" : "0");
    if (initialMutedRef.current) {
      url.searchParams.set("muted", "1");
    }
    return url.toString();
  }, [embed.embedUrl, playerId]);

  const isActiveRef = useRef(isActive);
  const isPausedRef = useRef(isPaused);
  const isMutedRef = useRef(isMuted);
  const volumeRef = useRef(volume);
  const onProgressRef = useRef(onVideoProgress);
  const onEndedRef = useRef(onVideoEnded);
  const onErrorRef = useRef(onVideoError);
  const onMutedFallbackRef = useRef(onAutoplayMutedFallback);

  useEffect(() => {
    isActiveRef.current = isActive;
    isPausedRef.current = isPaused;
    isMutedRef.current = isMuted;
    volumeRef.current = volume;
    onProgressRef.current = onVideoProgress;
    onEndedRef.current = onVideoEnded;
    onErrorRef.current = onVideoError;
    onMutedFallbackRef.current = onAutoplayMutedFallback;
  }, [
    isActive,
    isMuted,
    isPaused,
    onAutoplayMutedFallback,
    onVideoEnded,
    onVideoError,
    onVideoProgress,
    volume,
  ]);

  const postVimeoCommand = (method: string, value?: string | number) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const message = value === undefined ? { method } : { method, value };
    win.postMessage(JSON.stringify(message), "*");
  };

  useEffect(() => {
    let autoplayCheckId: number | null = null;

    function handleMessage(event: MessageEvent) {
      if (event.source !== iframeRef.current?.contentWindow) {
        return;
      }
      const msg = parseVimeoMessage(event.data);
      if (!msg) return;

      if (msg.event === "ready") {
        readyRef.current = true;
        postVimeoCommand("addEventListener", "timeupdate");
        postVimeoCommand("addEventListener", "ended");
        postVimeoCommand("addEventListener", "error");
        postVimeoCommand("addEventListener", "play");
        postVimeoCommand(
          "setVolume",
          isMutedRef.current ? 0 : Math.max(0, Math.min(1, volumeRef.current)),
        );
        if (isActiveRef.current && !isPausedRef.current) {
          postVimeoCommand("play");
          autoplayCheckId = window.setTimeout(() => {
            if (
              !hasPlayedRef.current &&
              isActiveRef.current &&
              !isPausedRef.current &&
              !isMutedRef.current
            ) {
              postVimeoCommand("setVolume", 0);
              onMutedFallbackRef.current();
              postVimeoCommand("play");
            }
          }, AUTOPLAY_FALLBACK_DELAY_MS);
        }
      } else if (msg.event === "play") {
        hasPlayedRef.current = true;
      } else if (msg.event === "timeupdate") {
        hasPlayedRef.current = true;
        if (!isActiveRef.current) return;
        const ratio =
          msg.percent !== undefined
            ? msg.percent
            : msg.seconds !== undefined && msg.duration && msg.duration > 0
              ? msg.seconds / msg.duration
              : undefined;
        if (ratio !== undefined) {
          onProgressRef.current(Math.min(1, Math.max(0, ratio)));
        }
      } else if (msg.event === "ended") {
        if (isActiveRef.current) {
          onProgressRef.current(1);
          onEndedRef.current();
        }
      } else if (msg.event === "error") {
        if (!erroredRef.current) {
          erroredRef.current = true;
          onErrorRef.current();
        }
      }
    }

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
      if (autoplayCheckId !== null) {
        window.clearTimeout(autoplayCheckId);
      }
    };
  }, []);

  useEffect(() => {
    if (!isActive || isPaused || readyRef.current || erroredRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!readyRef.current && !erroredRef.current) {
        erroredRef.current = true;
        onErrorRef.current();
      }
    }, READINESS_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [isActive, isPaused]);

  useEffect(() => {
    if (!readyRef.current) return;
    postVimeoCommand("setVolume", isMuted ? 0 : Math.max(0, Math.min(1, volume)));
  }, [isMuted, volume]);

  useEffect(() => {
    if (!readyRef.current) return;
    postVimeoCommand(!isActive || isPaused ? "pause" : "play");
  }, [isActive, isPaused]);

  return (
    <iframe
      ref={iframeRef}
      className="external-video-iframe"
      src={vimeoSrc}
      title={title}
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      data-story-interactive="true"
    />
  );
}

function TwitchVodSyncedPlayer({
  embed,
  isActive,
  isPaused,
  isMuted,
  volume,
  onAutoplayMutedFallback,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
}: SyncedExternalVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<TwitchPlayer | null>(null);
  const readyRef = useRef(false);
  const erroredRef = useRef(false);

  const isActiveRef = useRef(isActive);
  const isPausedRef = useRef(isPaused);
  const isMutedRef = useRef(isMuted);
  const volumeRef = useRef(volume);
  const onProgressRef = useRef(onVideoProgress);
  const onEndedRef = useRef(onVideoEnded);
  const onErrorRef = useRef(onVideoError);
  const onMutedFallbackRef = useRef(onAutoplayMutedFallback);

  useEffect(() => {
    isActiveRef.current = isActive;
    isPausedRef.current = isPaused;
    isMutedRef.current = isMuted;
    volumeRef.current = volume;
    onProgressRef.current = onVideoProgress;
    onEndedRef.current = onVideoEnded;
    onErrorRef.current = onVideoError;
    onMutedFallbackRef.current = onAutoplayMutedFallback;
  }, [
    isActive,
    isMuted,
    isPaused,
    onAutoplayMutedFallback,
    onVideoEnded,
    onVideoError,
    onVideoProgress,
    volume,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    const videoId = embed.videoId;
    if (!container || !videoId) {
      onErrorRef.current();
      return;
    }

    let cancelled = false;
    let pollId: number | null = null;
    let hasPlayed = false;
    let autoplayCheckId: number | null = null;

    const stopPolling = () => {
      if (pollId !== null) {
        window.clearInterval(pollId);
        pollId = null;
      }
    };

    const reportErrorOnce = () => {
      if (erroredRef.current) return;
      erroredRef.current = true;
      stopPolling();
      onErrorRef.current();
    };

    void loadTwitchEmbedApi()
      .then((Twitch) => {
        if (cancelled || !containerRef.current) return;
        const mountEl = document.createElement("div");
        mountEl.style.width = "100%";
        mountEl.style.height = "100%";
        containerRef.current.innerHTML = "";
        containerRef.current.appendChild(mountEl);

        const player = new Twitch.Player(mountEl, {
          video: videoId,
          parent: [embed.parentHostname ?? "localhost"],
          width: "100%",
          height: "100%",
          autoplay: isActiveRef.current && !isPausedRef.current,
          muted: isMutedRef.current,
          ...(embed.timeParam ? { time: embed.timeParam } : {}),
        });

        playerRef.current = player;

        player.addEventListener(Twitch.Player.READY, () => {
          if (cancelled) return;
          readyRef.current = true;
          player.setMuted(isMutedRef.current);
          player.setVolume(Math.max(0, Math.min(1, volumeRef.current)));
          if (isActiveRef.current && !isPausedRef.current) {
            player.play();
            autoplayCheckId = window.setTimeout(() => {
              if (
                !cancelled &&
                !hasPlayed &&
                isActiveRef.current &&
                !isPausedRef.current &&
                !isMutedRef.current
              ) {
                player.setMuted(true);
                onMutedFallbackRef.current();
                player.play();
              }
            }, AUTOPLAY_FALLBACK_DELAY_MS);
          }
        });

        player.addEventListener(Twitch.Player.PLAYING, () => {
          if (cancelled) return;
          hasPlayed = true;
          const duration = player.getDuration();
          if (!Number.isFinite(duration) || duration <= 0) {
            reportErrorOnce();
            return;
          }
          stopPolling();
          pollId = window.setInterval(() => {
            if (!isActiveRef.current) return;
            const total = player.getDuration();
            const current = player.getCurrentTime();
            if (Number.isFinite(total) && total > 0 && Number.isFinite(current)) {
              onProgressRef.current(Math.min(1, Math.max(0, current / total)));
            }
          }, 250);
        });

        player.addEventListener(Twitch.Player.ENDED, () => {
          if (cancelled) return;
          stopPolling();
          if (isActiveRef.current) {
            onProgressRef.current(1);
            onEndedRef.current();
          }
        });

        player.addEventListener(Twitch.Player.PAUSE, () => {
          stopPolling();
        });
      })
      .catch(() => {
        if (!cancelled) {
          reportErrorOnce();
        }
      });

    return () => {
      cancelled = true;
      stopPolling();
      if (autoplayCheckId !== null) {
        window.clearTimeout(autoplayCheckId);
      }
      playerRef.current = null;
      readyRef.current = false;
      if (containerRef.current) {
        containerRef.current.innerHTML = "";
      }
    };
  }, [embed.parentHostname, embed.timeParam, embed.videoId]);

  useEffect(() => {
    if (!isActive || isPaused || readyRef.current || erroredRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!readyRef.current && !erroredRef.current) {
        erroredRef.current = true;
        onErrorRef.current();
      }
    }, READINESS_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [isActive, isPaused]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    player.setMuted(isMuted);
    player.setVolume(Math.max(0, Math.min(1, volume)));
  }, [isMuted, volume]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    if (!isActive || isPaused) {
      player.pause();
    } else {
      player.play();
    }
  }, [isActive, isPaused]);

  return <div ref={containerRef} className="external-video-iframe" data-story-interactive="true" />;
}

export function SyncedExternalVideoPlayer(props: SyncedExternalVideoPlayerProps) {
  if (props.embed.playerKind === "youtube") {
    return <YouTubeSyncedPlayer {...props} />;
  }
  if (props.embed.playerKind === "vimeo") {
    return <VimeoSyncedPlayer {...props} />;
  }
  if (props.embed.playerKind === "twitch-vod") {
    return <TwitchVodSyncedPlayer {...props} />;
  }
  return (
    <iframe
      className="external-video-iframe"
      src={props.embed.embedUrl}
      title={props.title}
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      data-story-interactive="true"
    />
  );
}
