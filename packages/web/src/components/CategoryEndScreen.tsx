import type { CategoryResult } from "@rewind/core";
import { getCategoryDisplayMeta } from "../story/storyEngine";

interface CategoryEndScreenProps {
  year: number;
  category: CategoryResult;
  mode: "single" | "play-all";
  nextCategory?: CategoryResult;
  onReplay: () => void;
  onNextCategory?: () => void;
  onBackToPicker: () => void;
}

export function CategoryEndScreen({
  year,
  category,
  mode,
  nextCategory,
  onReplay,
  onNextCategory,
  onBackToPicker,
}: CategoryEndScreenProps) {
  const meta = getCategoryDisplayMeta(category);
  const nextMeta = nextCategory ? getCategoryDisplayMeta(nextCategory) : undefined;
  const isPlayAllComplete = mode === "play-all";

  return (
    <div className={`story-end-screen ${meta.themeClass}`} data-story-interactive="true">
      <div className="story-end-card">
        <span className="story-end-icon" aria-hidden="true">
          {isPlayAllComplete ? "🎉" : meta.icon}
        </span>
        <p className="story-end-eyebrow">
          {isPlayAllComplete ? `Rewind ${year}` : meta.shortTitle}
        </p>
        <h2 className="story-end-title">
          {isPlayAllComplete ? `Rewind ${year} Complete!` : `That's a wrap on ${meta.shortTitle}`}
        </h2>
        <p className="story-end-desc">
          {isPlayAllComplete
            ? "You made it through every category from the year."
            : category.description}
        </p>

        <div className="story-end-actions">
          <button
            type="button"
            className="story-end-btn story-end-btn-primary"
            onClick={onReplay}
            data-story-interactive="true"
          >
            ↺ {isPlayAllComplete ? "Replay All" : "Replay Category"}
          </button>

          {!isPlayAllComplete && nextMeta && onNextCategory && (
            <button
              type="button"
              className="story-end-btn story-end-btn-secondary"
              onClick={onNextCategory}
              data-story-interactive="true"
            >
              Next: {nextMeta.shortTitle} →
            </button>
          )}

          <button
            type="button"
            className="story-end-btn story-end-btn-ghost"
            onClick={onBackToPicker}
            data-story-interactive="true"
          >
            Back to Categories
          </button>
        </div>
      </div>
    </div>
  );
}
