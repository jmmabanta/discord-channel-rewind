import { useEffect, useRef, useState, type CSSProperties } from "react";

export interface VolumeControlProps {
  effectiveVolume: number;
  onToggleMute: () => void;
  onVolumeChange: (nextVolume: number) => void;
}

export function VolumeControl({
  effectiveVolume,
  onToggleMute,
  onVolumeChange,
}: VolumeControlProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastPointerTypeRef = useRef<string>("");

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isOpen]);

  const volumePercent = Math.round(effectiveVolume * 100);
  const icon = effectiveVolume === 0 ? "🔇" : effectiveVolume < 0.5 ? "🔉" : "🔊";

  return (
    <div
      ref={containerRef}
      className="story-volume-control"
      data-open={isOpen ? "true" : "false"}
      data-story-interactive="true"
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
    >
      <button
        type="button"
        className="story-hud-btn story-volume-btn"
        onPointerDown={(event) => {
          lastPointerTypeRef.current = event.pointerType;
        }}
        onClick={() => {
          if (lastPointerTypeRef.current === "touch" && !isOpen) {
            setIsOpen(true);
            return;
          }
          onToggleMute();
        }}
        aria-label={effectiveVolume === 0 ? "Unmute audio" : "Mute audio"}
        aria-expanded={isOpen}
        title={effectiveVolume === 0 ? "Unmute (M)" : "Mute (M)"}
        data-story-interactive="true"
      >
        {icon}
      </button>

      <div className="story-volume-popover" data-story-interactive="true">
        <div className="story-volume-slider-wrap">
          <input
            type="range"
            className="story-volume-slider"
            min={0}
            max={1}
            step={0.05}
            value={effectiveVolume}
            onChange={(event) => onVolumeChange(Number(event.target.value))}
            aria-label="Volume"
            aria-valuetext={`${volumePercent}%`}
            style={{ "--volume-pct": `${volumePercent}%` } as CSSProperties}
            data-story-interactive="true"
          />
        </div>
      </div>
    </div>
  );
}
