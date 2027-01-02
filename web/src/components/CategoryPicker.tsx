import type { RewindSnapshot } from "@rewind/core";
import { getCategoryDisplayMeta } from "../story/storyEngine";
import { DiscordInviteButton } from "./DiscordInviteButton";
import { GithubRepoButton } from "./GithubRepoButton";

interface CategoryPickerProps {
  snapshot: RewindSnapshot;
  isSample?: boolean;
  onSelectCategory: (categoryId: string) => void;
  onPlayAll: () => void;
}

export function CategoryPicker({
  snapshot,
  isSample = false,
  onSelectCategory,
  onPlayAll,
}: CategoryPickerProps) {
  const hasAnyItems = snapshot.categories.some((cat) => cat.items.length > 0);

  return (
    <main className="picker-shell">
      <div className="picker-backdrop" aria-hidden="true" />
      <div className="picker-content">
        <header className="picker-hero">
          <span className="channel-badge">#{snapshot.channelName}</span>
          <h1 className="picker-title">Discord Channel Rewind {snapshot.year}</h1>
          <p className="picker-subtitle">
            Pick a category to launch its full-screen story, or sit back and watch the whole year
            unfold.
          </p>

          <div className="stats-bar picker-stats">
            <span className="stat-pill">
              <strong>{snapshot.stats.totalMessages.toLocaleString()}</strong> messages
            </span>
            <span className="stat-pill">
              <strong>{snapshot.stats.uniqueSenders.toLocaleString()}</strong> senders
            </span>
            <span className="stat-pill">
              <strong>{snapshot.stats.totalReactions.toLocaleString()}</strong> reactions
            </span>
          </div>

          <div className="picker-cta-row">
            <button
              type="button"
              className="play-all-btn"
              onClick={onPlayAll}
              disabled={!hasAnyItems}
            >
              <span aria-hidden="true">▶</span>
              <span>Play All</span>
            </button>
          </div>
        </header>

        <section className="picker-grid" aria-label="Rewind categories">
          {snapshot.categories.map((category) => {
            const meta = getCategoryDisplayMeta(category);

            return (
              <button
                key={category.id}
                type="button"
                className={`category-card ${meta.themeClass}`}
                onClick={() => onSelectCategory(category.id)}
              >
                {meta.previewImageUrl && (
                  <img
                    className="category-card-preview"
                    src={meta.previewImageUrl}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                  />
                )}
                <div className="category-card-scrim" aria-hidden="true" />
                <div className="category-card-body">
                  <span className="category-card-icon" aria-hidden="true">
                    {meta.icon}
                  </span>
                  <div className="category-card-copy">
                    <h2 className="category-card-title">{meta.shortTitle}</h2>
                    <p className="category-card-desc">{category.description}</p>
                  </div>
                  <span className="category-card-action">
                    Watch <span aria-hidden="true">→</span>
                  </span>
                </div>
              </button>
            );
          })}
        </section>

        <footer className="picker-footer">
          {isSample && (
            <>
              <a className="picker-back-link" href="./">
                <span aria-hidden="true">←</span>
                <span>Back to Home</span>
              </a>
              <DiscordInviteButton variant="compact" />
            </>
          )}
          <GithubRepoButton variant="compact" />
        </footer>
      </div>
    </main>
  );
}
