import React, { useMemo, useState, useEffect } from 'react';
import { NewsItem } from '../types';
import { Zap, Flame, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { formatISTTime } from '../lib/timeUtils';
import { sanitizeNewsText } from '../lib/stringUtils';

interface BreakingSurgeRibbonProps {
  items: NewsItem[];
  onOpenStory: (item: NewsItem) => void;
}

const SURGE_RIBBON_WINDOW_MS = 45 * 60 * 1000;
const MAX_RIBBON_ALERTS = 5;
const ROTATION_INTERVAL_MS = 8000;

export const BreakingSurgeRibbon: React.FC<BreakingSurgeRibbonProps> = ({
  items,
  onOpenStory,
}) => {
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [dismissedTopId, setDismissedTopId] = useState<string | null>(null);

  const alerts = useMemo(() => {
    const now = Date.now();
    const eligible: { item: NewsItem; pubMs: number }[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.isSurge && item.urgency !== 'flash') continue;
      const pubMs = new Date(item.publishedAt).getTime();
      if (Number.isNaN(pubMs) || now - pubMs > SURGE_RIBBON_WINDOW_MS) continue;
      eligible.push({ item, pubMs });
    }

    eligible.sort((a, b) => {
      const aSurge = a.item.isSurge ? 1 : 0;
      const bSurge = b.item.isSurge ? 1 : 0;
      if (bSurge !== aSurge) return bSurge - aSurge;
      return b.pubMs - a.pubMs;
    });

    return eligible.slice(0, MAX_RIBBON_ALERTS).map((entry) => entry.item);
  }, [items]);

  useEffect(() => {
    if (activeIndex >= alerts.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, alerts.length]);

  useEffect(() => {
    if (alerts.length <= 1 || isPaused) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % alerts.length);
    }, ROTATION_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [alerts.length, isPaused]);

  if (alerts.length === 0 || dismissedTopId === alerts[0].id) {
    return null;
  }

  const safeIndex = activeIndex < alerts.length ? activeIndex : 0;
  const current = alerts[safeIndex];
  const istTime = formatISTTime(current.publishedAt, current.timestamp);
  const wireCount = current.velocityWiresCount || (current.clusteredSources?.length || 0) + 1;
  const windowMins = current.surgeWindowMinutes || 1;

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      className="bg-[var(--bg-surface)] border-b border-[var(--accent-urgent-border)] theme-surface"
      role="region"
      aria-label="Live breaking and surge alerts"
    >
      <div className="max-w-[1840px] mx-auto px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2.5 min-w-0">
        {/* Left Urgent Indicator + Timestamp + Source + Clickable Headline */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className="w-2 h-2 rounded-full bg-[var(--accent-urgent)] animate-pulse shrink-0"
            aria-hidden="true"
          />

          {current.isSurge ? (
            <span className="font-display inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-warning)] bg-[var(--accent-warning-soft)] border border-[var(--accent-warning-border)] shrink-0 whitespace-nowrap">
              <Zap className="w-3 h-3" />
              <span className="sm:hidden">
                SURGE · {wireCount}W/{windowMins}m
              </span>
              <span className="hidden sm:inline">
                SURGE · {wireCount} WIRES / {windowMins}M
              </span>
            </span>
          ) : (
            <span className="font-display inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)] bg-[var(--accent-urgent-soft)] border border-[var(--accent-urgent-border)] shrink-0 whitespace-nowrap">
              <Flame className="w-3 h-3" />
              <span className="sm:hidden">FLASH</span>
              <span className="hidden sm:inline">FLASH ALERT</span>
            </span>
          )}

          <span className="hidden sm:inline font-body font-semibold tabular-nums text-[11px] text-[var(--text-muted)] shrink-0 whitespace-nowrap">
            {istTime}
          </span>

          <span className="hidden md:inline font-body font-semibold text-[11px] text-[var(--text-secondary)] shrink-0 max-w-[140px] truncate">
            {current.source}
          </span>

          <span className="hidden md:inline text-[var(--border-strong)] shrink-0" aria-hidden="true">
            ·
          </span>

          <button
            type="button"
            onClick={() => onOpenStory(current)}
            className="font-display font-bold text-[11.5px] sm:text-xs leading-snug text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors line-clamp-2 sm:truncate text-left cursor-pointer min-w-0 flex-1"
            title={sanitizeNewsText(current.title)}
          >
            {sanitizeNewsText(current.title)}
          </button>
        </div>

        {/* Right Cycle & Dismiss Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {alerts.length > 1 && (
            <div className="flex items-center gap-0.5 bg-[var(--bg-elevated)] rounded-md border border-[var(--border-subtle)] px-1 py-0.5">
              <button
                type="button"
                onClick={() =>
                  setActiveIndex((prev) => (prev - 1 + alerts.length) % alerts.length)
                }
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                title="Previous alert"
                aria-label="Previous breaking alert"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-body text-[10px] font-semibold tabular-nums text-[var(--text-secondary)] px-1">
                {safeIndex + 1}/{alerts.length}
              </span>
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev + 1) % alerts.length)}
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                title="Next alert"
                aria-label="Next breaking alert"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setDismissedTopId(alerts[0].id)}
            className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
            title="Dismiss alert ribbon until a new surge or flash arrives"
            aria-label="Dismiss breaking alert ribbon"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
