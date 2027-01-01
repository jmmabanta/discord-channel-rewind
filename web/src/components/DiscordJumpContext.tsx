import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  attemptDiscordAppLaunch,
  DISCORD_FALLBACK_TOAST_DURATION_MS,
  type DiscordAppLaunchHandle,
} from "../discordJump";

export interface DiscordJumpContextValue {
  notifyJumpClick: () => void;
  openInDiscordApp?: (discordUrl: string, httpsUrl: string) => void;
}

const DEFAULT_CONTEXT_VALUE: DiscordJumpContextValue = {
  notifyJumpClick: () => {},
};

const DiscordJumpContext = createContext<DiscordJumpContextValue>(DEFAULT_CONTEXT_VALUE);

export function DiscordJumpProvider({
  onJumpClick,
  children,
}: {
  onJumpClick?: () => void;
  children: ReactNode;
}) {
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const activeLaunchRef = useRef<DiscordAppLaunchHandle | null>(null);
  const onJumpClickRef = useRef(onJumpClick);

  useEffect(() => {
    onJumpClickRef.current = onJumpClick;
  }, [onJumpClick]);

  const cancelActiveLaunch = useCallback(() => {
    activeLaunchRef.current?.cancel();
    activeLaunchRef.current = null;
  }, []);

  const dismissFallback = useCallback(() => {
    setFallbackUrl(null);
  }, []);

  const notifyJumpClick = useCallback(() => {
    onJumpClickRef.current?.();
  }, []);

  const openInDiscordApp = useCallback(
    (discordUrl: string, httpsUrl: string) => {
      cancelActiveLaunch();
      setFallbackUrl(null);

      const handle = attemptDiscordAppLaunch(discordUrl, httpsUrl, {
        onLaunched: () => {
          if (activeLaunchRef.current === handle) {
            activeLaunchRef.current = null;
          }
        },
        onFallback: (url) => {
          if (activeLaunchRef.current === handle) {
            activeLaunchRef.current = null;
          }
          setFallbackUrl(url);
        },
      });
      activeLaunchRef.current = handle;
    },
    [cancelActiveLaunch],
  );

  useEffect(() => cancelActiveLaunch, [cancelActiveLaunch]);

  // Dismiss the fallback toast after its duration or if the user accepts a delayed OS prompt.
  useEffect(() => {
    if (!fallbackUrl) {
      return;
    }

    const timerId = window.setTimeout(() => {
      setFallbackUrl(null);
    }, DISCORD_FALLBACK_TOAST_DURATION_MS);

    const handleBlur = () => {
      setFallbackUrl(null);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        setFallbackUrl(null);
      }
    };

    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearTimeout(timerId);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fallbackUrl]);

  const value = useMemo<DiscordJumpContextValue>(
    () => ({ notifyJumpClick, openInDiscordApp }),
    [notifyJumpClick, openInDiscordApp],
  );

  return (
    <DiscordJumpContext.Provider value={value}>
      {children}
      {fallbackUrl && (
        <div
          className="discord-jump-toast"
          role="status"
          aria-live="polite"
          data-story-interactive="true"
        >
          <span className="discord-jump-toast-text">Discord app didn&apos;t open.</span>
          <a
            className="discord-jump-toast-action"
            href={fallbackUrl}
            target="_blank"
            rel="noreferrer"
            onClick={dismissFallback}
            data-story-interactive="true"
          >
            Open in browser ↗
          </a>
          <button
            type="button"
            className="discord-jump-toast-close"
            onClick={dismissFallback}
            aria-label="Dismiss notification"
            data-story-interactive="true"
          >
            ✕
          </button>
        </div>
      )}
    </DiscordJumpContext.Provider>
  );
}

export function useDiscordJump(): DiscordJumpContextValue {
  return useContext(DiscordJumpContext);
}
