import { useState } from "react";
import type { CategoryResult, RewindSnapshot } from "@rewind/core";

const SAMPLE_SNAPSHOT: RewindSnapshot = {
  version: 1,
  generatedAt: "2026-12-31T00:00:00.000Z",
  channelName: "sample-channel",
  year: 2026,
  timezone: "UTC",
  stats: {
    totalMessages: 4,
    uniqueSenders: 3,
    totalReactions: 42,
  },
  categories: [
    {
      id: "top-messages",
      title: "Top 10 Most Reacted Messages",
      description: "The most-reacted text messages of the year (ties broken by oldest).",
      kind: "ranked-messages",
      items: [],
    },
    {
      id: "top-pictures",
      title: "Top 10 Most Reacted Pictures",
      description: "The most-reacted pictures and GIFs of the year (ties broken by oldest).",
      kind: "ranked-messages",
      items: [],
    },
    {
      id: "top-videos",
      title: "Top 10 Most Reacted Videos",
      description: "The most-reacted videos of the year (ties broken by oldest).",
      kind: "ranked-messages",
      items: [],
    },
  ],
};

function SlideView({ category }: { category: CategoryResult }) {
  return (
    <section className="slide-card">
      <h2>{category.title}</h2>
      <p className="slide-desc">{category.description}</p>
      <p className="slide-meta">
        Category ID: <code>{category.id}</code> · Items: {category.items.length}
      </p>
    </section>
  );
}

export function App() {
  const [slideIndex, setSlideIndex] = useState(0);
  const categories = SAMPLE_SNAPSHOT.categories;
  const current = categories[slideIndex];

  return (
    <main className="app-shell">
      <header className="app-header">
        <h1>Discord Channel Rewind {SAMPLE_SNAPSHOT.year}</h1>
        <p>
          #{SAMPLE_SNAPSHOT.channelName} · {SAMPLE_SNAPSHOT.stats.totalMessages} messages ·{" "}
          {SAMPLE_SNAPSHOT.stats.uniqueSenders} senders · {SAMPLE_SNAPSHOT.stats.totalReactions}{" "}
          reactions
        </p>
      </header>

      {current ? <SlideView category={current} /> : <p>No categories available.</p>}

      <nav className="slide-nav" aria-label="Slideshow navigation">
        <button
          type="button"
          onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
          disabled={slideIndex === 0}
        >
          Previous
        </button>
        <span>
          Slide {slideIndex + 1} / {categories.length}
        </span>
        <button
          type="button"
          onClick={() => setSlideIndex((i) => Math.min(categories.length - 1, i + 1))}
          disabled={slideIndex >= categories.length - 1}
        >
          Next
        </button>
      </nav>
    </main>
  );
}
