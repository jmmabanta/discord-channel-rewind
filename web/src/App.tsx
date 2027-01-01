import { useCallback, useEffect, useState } from "react";
import type { RewindSnapshot } from "@rewind/core";
import { CategoryPicker } from "./components/CategoryPicker";
import { StoryViewer } from "./components/StoryViewer";
import { formatStoryHash, parseStoryHash, type StoryRoute } from "./story/storyEngine";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; snapshot: RewindSnapshot }
  | { status: "error"; error: string };

export function App() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [route, setRoute] = useState<StoryRoute>({ view: "picker" });

  useEffect(() => {
    let cancelled = false;

    async function loadSnapshot() {
      try {
        const res = await fetch("./data/rewind.json");
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} while loading ./data/rewind.json`);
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
            error: err instanceof Error ? err.message : "Failed to load rewind snapshot.",
          });
        }
      }
    }

    void loadSnapshot();
    return () => {
      cancelled = true;
    };
  }, []);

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
          <h1>Could not load Rewind snapshot</h1>
          <p>{state.error}</p>
          <p className="status-hint">
            Generate sample data with <code>./start.sh sample</code> or{" "}
            <code>pnpm --filter @rewind/collector start -- --sample</code>.
          </p>
        </section>
      </main>
    );
  }

  const { snapshot } = state;

  if (route.view === "story") {
    return (
      <StoryViewer
        year={snapshot.year}
        categories={snapshot.categories}
        mode={route.mode}
        initialCategoryId={route.mode === "single" ? route.categoryId : undefined}
        onSelectCategory={handleSelectCategory}
        onClose={handleCloseStory}
      />
    );
  }

  return (
    <CategoryPicker
      snapshot={snapshot}
      onSelectCategory={handleSelectCategory}
      onPlayAll={handlePlayAll}
    />
  );
}
