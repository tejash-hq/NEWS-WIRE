import React, { useState, useEffect, useRef } from 'react';
import { Flame, Activity, Bell, Server, ChevronUp, ChevronDown } from 'lucide-react';
import { NewsItem, SourceHealthEntry } from '../types';
import { formatISTTime } from '../lib/timeUtils';

const COMPACT_KPI_STORAGE_KEY = 'live_wire_compact_kpis_v1';

function loadCompactKpiPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem(COMPACT_KPI_STORAGE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    return window.innerWidth < 768;
  } catch {
    return false;
  }
}

function useAnimatedNumber(targetValue: number, durationMs = 260): number {
  const [displayValue, setDisplayValue] = useState<number>(targetValue);
  const currentRef = useRef<number>(targetValue);

  useEffect(() => {
    const startValue = currentRef.current;
    if (startValue === targetValue) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || typeof requestAnimationFrame === 'undefined') {
      currentRef.current = targetValue;
      setDisplayValue(targetValue);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const delta = targetValue - startValue;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextValue = Math.round(startValue + delta * eased);
      currentRef.current = nextValue;
      setDisplayValue(nextValue);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = targetValue;
        setDisplayValue(targetValue);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [targetValue, durationMs]);

  return displayValue;
}

interface RiverStatsBannerProps {
  items: NewsItem[];
  onFilterFlash: () => void;
  isFlashActive: boolean;
  watchlistMatchCount: number;
  watchlistKeywordCount: number;
  onToggleWatchlistOnly: () => void;
  isWatchlistOnly: boolean;
  sourceHealth: SourceHealthEntry[];
  lastSyncTime: string | null;
  onOpenSourceStatus: () => void;
}

export const RiverStatsBanner: React.FC<RiverStatsBannerProps> = ({
  items,
  onFilterFlash,
  isFlashActive,
  watchlistMatchCount,
  watchlistKeywordCount,
  onToggleWatchlistOnly,
  isWatchlistOnly,
  sourceHealth,
  lastSyncTime,
  onOpenSourceStatus,
}) => {
  const [isCompact, setIsCompact] = useState<boolean>(loadCompactKpiPref);

  const toggleCompact = () => {
    setIsCompact((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COMPACT_KPI_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const totalCount = items.length;
  const flashCount = items.filter((i) => i.urgency === 'flash').length;
  const animatedTotalCount = useAnimatedNumber(totalCount, 260);
  const animatedFlashCount = useAnimatedNumber(flashCount, 260);
  const animatedWatchlistCount = useAnimatedNumber(watchlistMatchCount, 260);
  const latestItem = items[0];

  const activeFeeds = sourceHealth.filter(
    (s) => s.status === 'live' || s.status === 'failover'
  ).length;
  const healedFeeds = sourceHealth.filter(
    (s) => s.healedViaLiveSearch || s.status === 'failover'
  ).length;
  const staleFeeds = sourceHealth.filter((s) => s.status === 'stale').length;
  const totalFeeds = sourceHealth.length;
  const syncLabel = lastSyncTime
    ? lastSyncTime.includes('IST')
      ? lastSyncTime
      : formatISTTime(lastSyncTime)
    : latestItem
    ? formatISTTime(latestItem.publishedAt, latestItem.timestamp)
    : 'Syncing...';

  const isWatchlistMuted = watchlistMatchCount === 0 && !isWatchlistOnly;
  const isFlashMuted = flashCount === 0 && !isFlashActive;

  if (isCompact) {
    return (
      <div className="h-[34px] bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] px-3 sm:px-4 flex items-center theme-surface">
        <div className="max-w-[1600px] w-full mx-auto flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto scrollbar-none min-w-0 text-[10px] sm:text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-display font-extrabold uppercase tracking-wider text-[var(--text-primary)] whitespace-nowrap shrink-0">
              <Activity className="w-3 h-3 text-[var(--accent-primary)]" />
              <span className="tabular-nums">{animatedTotalCount.toLocaleString()}</span>
              <span className="text-[var(--text-muted)] font-bold">DISPATCHES</span>
            </span>

            <span className="text-[var(--border-strong)]" aria-hidden="true">
              ·
            </span>

            <button
              type="button"
              onClick={onFilterFlash}
              className={`inline-flex items-center gap-1 font-display font-extrabold uppercase tracking-wider whitespace-nowrap shrink-0 px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                isFlashActive
                  ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border border-[var(--accent-urgent-border)]'
                  : isFlashMuted
                  ? 'text-[var(--text-muted)] opacity-65 hover:opacity-100'
                  : 'text-[var(--accent-urgent)] hover:bg-[var(--accent-urgent-soft)]'
              }`}
              title="Click to toggle Urgent & Flash filter"
            >
              <Flame className="w-3 h-3" />
              <span className="tabular-nums">{animatedFlashCount}</span>
              <span>URGENT &amp; FLASH</span>
            </button>

            <span className="text-[var(--border-strong)]" aria-hidden="true">
              ·
            </span>

            <button
              type="button"
              onClick={onToggleWatchlistOnly}
              className={`inline-flex items-center gap-1 font-display font-extrabold uppercase tracking-wider whitespace-nowrap shrink-0 px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                isWatchlistOnly
                  ? 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border border-[var(--accent-warning-border)]'
                  : isWatchlistMuted
                  ? 'text-[var(--text-muted)] opacity-60 hover:opacity-100'
                  : 'text-[var(--accent-warning)] hover:bg-[var(--accent-warning-soft)]'
              }`}
              title="Click to toggle Watchlist matches filter"
            >
              <Bell className="w-3 h-3" />
              <span className="tabular-nums">{animatedWatchlistCount}</span>
              <span>WATCHLIST</span>
            </button>

            <span className="text-[var(--border-strong)]" aria-hidden="true">
              ·
            </span>

            <button
              type="button"
              onClick={onOpenSourceStatus}
              className="inline-flex items-center gap-1 font-display font-extrabold uppercase tracking-wider whitespace-nowrap shrink-0 text-[var(--accent-positive)] hover:underline cursor-pointer"
              title="Open Source Directory & wire freshness telemetry"
            >
              <Server className="w-3 h-3" />
              <span className="tabular-nums">
                {totalFeeds > 0 ? `${activeFeeds}/${totalFeeds}` : 'LIVE'}
              </span>
              <span className="text-[var(--text-muted)] font-bold">ACTIVE WIRES</span>
              <span className="hidden md:inline font-body font-semibold text-[var(--text-muted)] tabular-nums ml-1">
                ({syncLabel})
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={toggleCompact}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] font-display text-[9px] font-extrabold uppercase tracking-wider whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            title="Expand 4 KPI Cards"
            aria-label="Expand KPI cards"
          >
            <span className="hidden sm:inline">KPI CARDS</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] py-2 sm:py-2.5 px-3 sm:px-4 theme-surface">
      <div className="max-w-[1600px] mx-auto flex items-stretch gap-2">
        <div className="flex-1 grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 min-w-0">
          {/* KPI 1: Total Dispatches */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] border-t-2 border-t-[var(--accent-primary)] rounded-xl p-2.5 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-2 theme-surface min-w-0">
            <div className="min-w-0">
              <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] truncate">
                TOTAL DISPATCHES
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-display text-lg sm:text-2xl font-extrabold tabular-nums text-[var(--text-primary)] leading-none">
                  {animatedTotalCount.toLocaleString()}
                </span>
                {latestItem && (
                  <span className="font-body text-[11px] font-medium text-[var(--text-muted)] tabular-nums truncate hidden sm:inline">
                    Latest {formatISTTime(latestItem.publishedAt, latestItem.timestamp)}
                  </span>
                )}
              </div>
            </div>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] flex items-center justify-center shrink-0">
              <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--accent-primary)]" />
            </div>
          </div>

          {/* KPI 2: Urgent & Flash */}
          <button
            onClick={onFilterFlash}
            className={`bg-[var(--bg-surface)] border border-t-2 border-t-[var(--accent-urgent)] rounded-xl p-2.5 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer theme-surface min-w-0 ${
              isFlashActive
                ? 'border-[var(--accent-urgent-border)] bg-[var(--accent-urgent-soft)]'
                : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
            } ${isFlashMuted ? 'opacity-65' : ''}`}
            title="Click to toggle Urgent & Flash filter"
          >
            <div className="min-w-0">
              <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)] truncate">
                URGENT &amp; FLASH
              </div>
              <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2 min-w-0">
                <span className="font-display text-lg sm:text-2xl font-extrabold tabular-nums text-[var(--text-primary)] leading-none">
                  {animatedFlashCount}
                </span>
                <span className="font-body text-[10px] sm:text-[11px] font-semibold text-[var(--accent-urgent)] truncate">
                  {isFlashActive ? 'Filtered' : 'High-Impact'}
                </span>
              </div>
            </div>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[var(--accent-urgent-soft)] border border-[var(--accent-urgent-border)] flex items-center justify-center shrink-0">
              <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--accent-urgent)]" />
            </div>
          </button>

          {/* KPI 3: Watchlist Matches */}
          <button
            onClick={onToggleWatchlistOnly}
            className={`bg-[var(--bg-surface)] border border-t-2 border-t-[var(--accent-warning)] rounded-xl p-2.5 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer theme-surface min-w-0 ${
              isWatchlistOnly
                ? 'border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)]'
                : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
            } ${isWatchlistMuted ? 'opacity-60 hover:opacity-90' : ''}`}
            title="Click to toggle Watchlist matches filter"
          >
            <div className="min-w-0">
              <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] truncate">
                WATCHLIST MATCHES
              </div>
              <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2 min-w-0">
                <span
                  className={`font-display text-lg sm:text-2xl font-extrabold tabular-nums leading-none ${
                    isWatchlistMuted ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {animatedWatchlistCount}
                </span>
                <span className="font-body text-[10px] sm:text-[11px] font-medium text-[var(--text-muted)] tabular-nums truncate">
                  {isWatchlistOnly ? 'Filtered' : `${watchlistKeywordCount} tracked`}
                </span>
              </div>
            </div>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[var(--accent-warning-soft)] border border-[var(--accent-warning-border)] flex items-center justify-center shrink-0">
              <Bell className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--accent-warning)]" />
            </div>
          </button>

          {/* KPI 4: Active Sources / Sync */}
          <button
            onClick={onOpenSourceStatus}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] border-t-2 border-t-[var(--accent-positive)] hover:bg-[var(--bg-hover)] rounded-xl p-2.5 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer theme-surface min-w-0"
            title="Open Source Directory, wire freshness telemetry & publisher mute desk"
          >
            <div className="min-w-0">
              <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] truncate">
                ACTIVE WIRES / SYNC
              </div>
              <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2 min-w-0">
                <span className="font-display text-lg sm:text-2xl font-extrabold tabular-nums text-[var(--text-primary)] leading-none shrink-0">
                  {totalFeeds > 0 ? `${activeFeeds}/${totalFeeds}` : 'LIVE'}
                </span>
                <span className="font-body text-[10px] sm:text-[11px] font-semibold tabular-nums text-[var(--accent-positive)] truncate">
                  {syncLabel}
                  {healedFeeds > 0 ? ` · ${healedFeeds} healed` : ''}
                  {staleFeeds > 0 ? ` · ${staleFeeds} stale` : ''}
                </span>
              </div>
            </div>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[var(--accent-positive-soft)] border border-[var(--accent-positive-border)] flex items-center justify-center shrink-0">
              <Server className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--accent-positive)]" />
            </div>
          </button>
        </div>

        {/* Collapse to Compact Bar Toggle */}
        <button
          type="button"
          onClick={toggleCompact}
          className="px-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          title="Collapse to compact 34px KPI bar"
          aria-label="Collapse KPI cards to compact bar"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

