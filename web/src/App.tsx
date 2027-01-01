import { useCallback, useEffect, useState } from "react";
import type { RewindSnapshot } from "@rewind/core";
import { CategoryPicker } from "./components/CategoryPicker";
import { SnapshotAssetsProvider } from "./components/SnapshotAssetsContext";
import { StoryViewer } from "./components/StoryViewer";
import { buildDiscordBotInviteUrl } from "./discordInvite";
import { formatStoryHash, parseStoryHash, type StoryRoute } from "./story/storyEngine";

const REWIND_TOKEN_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DATA_BASE_URL = (import.meta.env.VITE_DATA_BASE_URL?.trim() || "./data").replace(/\/+$/, "");
const BOT_INVITE_URL = buildDiscordBotInviteUrl(import.meta.env.VITE_DISCORD_APPLICATION_ID);
const IS_LOCAL_SAMPLE_MODE = import.meta.env.DEV && import.meta.env.VITE_SAMPLE_MODE === "true";

export type ParsedRewindToken =
  { status: "missing" } | { status: "invalid"; raw: string } | { status: "valid"; token: string };

export function parseRewindToken(search: string): ParsedRewindToken {
  const params = new URLSearchParams(search);
  const raw = params.get("r")?.trim() ?? "";
  if (!raw) {
    return { status: "missing" };
  }
  if (!REWIND_TOKEN_RE.test(raw)) {
    return { status: "invalid", raw };
  }
  return { status: "valid", token: raw };
}

type LoadState =
  | { status: "unlisted-landing" }
  | { status: "loading"; token: string }
  | { status: "ready"; snapshot: RewindSnapshot }
  | { status: "error"; error: string; token?: string };

export function App() {
  const [state, setState] = useState<LoadState>(() => {
    const parsed = parseRewindToken(window.location.search);
    if (parsed.status === "missing") {
      return { status: "unlisted-landing" };
    }
    if (parsed.status === "invalid") {
      return {
        status: "error",
        error: "That Rewind link token is invalid. Double-check the URL from Discord.",
      };
    }
    return { status: "loading", token: parsed.token };
  });
  const [route, setRoute] = useState<StoryRoute>({ view: "picker" });

  const loadingToken = state.status === "loading" ? state.token : null;

  useEffect(() => {
    if (!loadingToken) return;
    let cancelled = false;
    const targetUrl = `${DATA_BASE_URL}/rewinds/${loadingToken}/rewind.json`;

    async function loadSnapshot() {
      try {
        const res = await fetch(targetUrl);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} while loading Rewind snapshot`);
        }
        const data = (await res.json()) as RewindSnapshot;
        if (!cancelled) {
          setState({ status: "ready", snapshot: data });
          setRoute(parseStoryHash(window.location.hash, data.categories));
        }
      } catch (err) {
        if (!cancelled) {
          setState({
            status: "error",
            token: loadingToken ?? undefined,
            error: err instanceof Error ? err.message : "Failed to load rewind snapshot.",
          });
        }
      }
    }

    void loadSnapshot();
    return () => {
      cancelled = true;
    };
  }, [loadingToken]);

  const categories = state.status === "ready" ? state.snapshot.categories : [];

  useEffect(() => {
    if (state.status !== "ready") return;

    function handleHashChange() {
      setRoute(parseStoryHash(window.location.hash, categories));
    }

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [categories, state.status]);

  const navigate = useCallback((nextRoute: StoryRoute) => {
    const nextHash = formatStoryHash(nextRoute);
    if (nextHash) {
      if (window.location.hash !== nextHash) {
        window.location.hash = nextHash;
      }
    } else if (window.location.hash) {
      window.history.pushState(null, "", `${window.location.pathname}${window.location.search}`);
    }
    setRoute(nextRoute);
  }, []);

  const handleSelectCategory = useCallback(
    (categoryId: string) => {
      navigate({ view: "story", mode: "single", categoryId });
    },
    [navigate],
  );

  const handlePlayAll = useCallback(() => {
    navigate({ view: "story", mode: "play-all" });
  }, [navigate]);

  const handleCloseStory = useCallback(() => {
    navigate({ view: "picker" });
  }, [navigate]);

  if (state.status === "unlisted-landing") {
    return (
      <main className="app-shell">
        <section className="status-card unlisted-landing-card">
          <span className="channel-badge">Unlisted Channel Rewind</span>
          <h1>Discord Channel Rewind</h1>
          <p>
            Every channel Rewind lives at its own direct unlisted link. Run{" "}
            <code>/generate-rewind</code> inside any Discord text channel where the bot is active to
            get that channel&apos;s link.
          </p>
          {(IS_LOCAL_SAMPLE_MODE || BOT_INVITE_URL) && (
            <div className="unlisted-landing-actions">
              {IS_LOCAL_SAMPLE_MODE && (
                <a className="sample-rewind-btn" href="?r=sample">
                  Open Sample Rewind
                </a>
              )}
              {BOT_INVITE_URL && (
                <a
                  className="discord-invite-btn"
                  href={BOT_INVITE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <svg className="discord-invite-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z"
                    />
                  </svg>
                  Add to Discord
                </a>
              )}
            </div>
          )}
          {import.meta.env.DEV && !IS_LOCAL_SAMPLE_MODE && (
            <p className="status-hint">
              Testing locally? Run <code>./start.sh live</code> to launch the bot + web server, or{" "}
              <code>./start.sh sample</code> and open <code>?r=sample</code>.
            </p>
          )}
        </section>
      </main>
    );
  }

  if (state.status === "loading") {
    return (
      <main className="app-shell">
        <section className="status-card">
          <h1>Discord Channel Rewind</h1>
          <p>Loading snapshot…</p>
        </section>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className="app-shell">
        <section className="status-card status-error">
          <h1>Rewind Not Found</h1>
          <p>{state.error}</p>
          <p className="status-hint">
            Double-check your unlisted link or run <code>/generate-rewind</code> in Discord to
            generate a fresh snapshot.
          </p>
        </section>
      </main>
    );
  }

  const { snapshot } = state;

  return (
    <SnapshotAssetsProvider snapshot={snapshot}>
      {route.view === "story" ? (
        <StoryViewer
          year={snapshot.year}
          categories={snapshot.categories}
          mode={route.mode}
          initialCategoryId={route.mode === "single" ? route.categoryId : undefined}
          onSelectCategory={handleSelectCategory}
          onClose={handleCloseStory}
        />
      ) : (
        <CategoryPicker
          snapshot={snapshot}
          onSelectCategory={handleSelectCategory}
          onPlayAll={handlePlayAll}
        />
      )}
    </SnapshotAssetsProvider>
  );
}
