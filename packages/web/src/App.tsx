import { useEffect, useState } from "react";
import type { CategoryResult, RewindSnapshot } from "@rewind/core";
import { AuthorAvatar, MessageCard } from "./components/MessageCard";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; snapshot: RewindSnapshot }
  | { status: "error"; error: string };

function getShortTabLabel(category: CategoryResult): string {
  switch (category.id) {
    case "top-messages":
      return "Top Messages";
    case "top-pictures":
      return "Top Pictures";
    case "top-videos":
      return "Top Videos";
    case "top-prolific-senders":
      return "Top Senders";
    case "bottom-senders":
      return "Bottom Senders";
    default:
      return category.title;
  }
}

function getRankClass(rank: number): string {
  if (rank === 1) return "rank-badge rank-gold";
  if (rank === 2) return "rank-badge rank-silver";
  if (rank === 3) return "rank-badge rank-bronze";
  return "rank-badge";
}

function SlideView({ category }: { category: CategoryResult }) {
  const isPictureGrid = category.kind === "ranked-messages" && category.id === "top-pictures";

  return (
    <section className="slide-card">
      <header className="slide-header">
        <div>
          <h2>{category.title}</h2>
          <p className="slide-desc">{category.description}</p>
        </div>
        <span className="slide-count-pill">
          {category.items.length} {category.items.length === 1 ? "entry" : "entries"}
        </span>
      </header>

      {category.items.length === 0 ? (
        <p className="empty-state">No entries found for this category.</p>
      ) : category.kind === "ranked-messages" ? (
        <div className={isPictureGrid ? "picture-grid" : "message-stack"}>
          {category.items.map((item) => (
            <MessageCard key={item.message.id} message={item.message} rank={item.rank} />
          ))}
        </div>
      ) : (
        <div className="spotlight-list">
          {category.items.map((sender) => (
            <section key={sender.authorId} className="spotlight-card">
              <header className="spotlight-header">
                <div className="spotlight-author">
                  <span className={getRankClass(sender.rank)}>#{sender.rank}</span>
                  <AuthorAvatar
                    name={sender.authorName}
                    avatarUrl={sender.authorAvatarUrl}
                    size="lg"
                  />
                  <div>
                    <h3 className="spotlight-name">{sender.authorName}</h3>
                    <p className="spotlight-sub">Top highlights from the year</p>
                  </div>
                </div>
                <span className="spotlight-count-badge">
                  {sender.messageCount} {sender.messageCount === 1 ? "message" : "messages"}
                </span>
              </header>

              <div className="spotlight-highlights">
                {sender.highlights.map((msg) => (
                  <MessageCard key={msg.id} message={msg} compact />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

export function App() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [slideIndex, setSlideIndex] = useState(0);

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
          setSlideIndex(0);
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
    if (categories.length === 0) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "ArrowLeft") {
        setSlideIndex((i) => Math.max(0, i - 1));
      } else if (event.key === "ArrowRight") {
        setSlideIndex((i) => Math.min(categories.length - 1, i + 1));
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [categories.length]);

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
  const current = categories[slideIndex];

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="app-title-row">
          <span className="channel-badge">#{snapshot.channelName}</span>
          <h1>Discord Channel Rewind {snapshot.year}</h1>
        </div>
        <div className="stats-bar">
          <span className="stat-pill">
            <strong>{snapshot.stats.totalMessages}</strong> messages
          </span>
          <span className="stat-pill">
            <strong>{snapshot.stats.uniqueSenders}</strong> senders
          </span>
          <span className="stat-pill">
            <strong>{snapshot.stats.totalReactions}</strong> reactions
          </span>
        </div>
      </header>

      <nav className="category-tabs" aria-label="Rewind categories">
        {categories.map((category, idx) => (
          <button
            key={category.id}
            type="button"
            className={`category-tab${idx === slideIndex ? " category-tab-active" : ""}`}
            onClick={() => setSlideIndex(idx)}
          >
            {getShortTabLabel(category)}
          </button>
        ))}
      </nav>

      {current ? <SlideView category={current} /> : <p>No categories available.</p>}

      <nav className="slide-nav" aria-label="Slideshow navigation">
        <button
          type="button"
          onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
          disabled={slideIndex === 0}
        >
          ← Previous
        </button>
        <span className="slide-counter">
          Slide {slideIndex + 1} / {categories.length}
        </span>
        <button
          type="button"
          onClick={() => setSlideIndex((i) => Math.min(categories.length - 1, i + 1))}
          disabled={slideIndex >= categories.length - 1}
        >
          Next →
        </button>
      </nav>
    </main>
  );
}
