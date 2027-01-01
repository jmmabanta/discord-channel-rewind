import { useCallback, useEffect, useState } from "react";
import type { RewindSnapshot } from "@rewind/core";
import { CategoryPicker } from "./components/CategoryPicker";
import { SnapshotAssetsProvider } from "./components/SnapshotAssetsContext";
import { StoryViewer } from "./components/StoryViewer";
import { formatStoryHash, parseStoryHash, type StoryRoute } from "./story/storyEngine";

const REWIND_TOKEN_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DATA_BASE_URL = (import.meta.env.VITE_DATA_BASE_URL?.trim() || "./data").replace(/\/+$/, "");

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
          <p className="status-hint">
            Testing locally? Run <code>./start.sh live</code> to launch the bot + web server, or{" "}
            <code>./start.sh sample</code> and open <code>?r=sample</code>.
          </p>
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
