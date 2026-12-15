import React from 'react';
import { Flame, Activity, Bell, Server } from 'lucide-react';
import { NewsItem, SourceHealthEntry } from '../types';
import { formatISTTime } from '../lib/timeUtils';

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
  const totalCount = items.length;
  const flashCount = items.filter((i) => i.urgency === 'flash').length;
  const latestItem = items[0];

  const activeFeeds = sourceHealth.filter(
    (s) => s.status === 'live' || s.status === 'failover'
  ).length;
  const totalFeeds = sourceHealth.length;
  const syncLabel = lastSyncTime
    ? lastSyncTime.includes('IST')
      ? lastSyncTime
      : formatISTTime(lastSyncTime)
    : latestItem
    ? formatISTTime(latestItem.publishedAt, latestItem.timestamp)
    : 'Syncing...';

  return (
    <div className="bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] py-3 px-3 sm:px-4 theme-surface">
      <div className="max-w-[1600px] mx-auto grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {/* KPI 1: Total Dispatches */}
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] border-t-2 border-t-[var(--accent-primary)] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 theme-surface">
          <div className="min-w-0">
            <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
              TOTAL DISPATCHES
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-display text-xl sm:text-2xl font-extrabold tabular-nums text-[var(--text-primary)] leading-none">
                {totalCount}
              </span>
              {latestItem && (
                <span className="font-body text-[11px] font-medium text-[var(--text-muted)] tabular-nums truncate hidden sm:inline">
                  Latest {formatISTTime(latestItem.publishedAt, latestItem.timestamp)}
                </span>
              )}
            </div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4 text-[var(--accent-primary)]" />
          </div>
        </div>

        {/* KPI 2: Urgent & Flash */}
        <button
          onClick={onFilterFlash}
          className={`bg-[var(--bg-surface)] border border-t-2 border-t-[var(--accent-urgent)] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer theme-surface ${
            isFlashActive
              ? 'border-[var(--accent-urgent-border)] bg-[var(--accent-urgent-soft)]'
              : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
          }`}
          title="Click to toggle Urgent & Flash filter"
        >
          <div className="min-w-0">
            <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)]">
              URGENT &amp; FLASH
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-display text-xl sm:text-2xl font-extrabold tabular-nums text-[var(--text-primary)] leading-none">
                {flashCount}
              </span>
              <span className="font-body text-[11px] font-semibold text-[var(--accent-urgent)]">
                {isFlashActive ? 'Filtered' : 'High-Impact'}
              </span>
            </div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-[var(--accent-urgent-soft)] border border-[var(--accent-urgent-border)] flex items-center justify-center shrink-0">
            <Flame className="w-4 h-4 text-[var(--accent-urgent)]" />
          </div>
        </button>

        {/* KPI 3: Watchlist Matches */}
        <button
          onClick={onToggleWatchlistOnly}
          className={`bg-[var(--bg-surface)] border border-t-2 border-t-[var(--accent-warning)] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer theme-surface ${
            isWatchlistOnly
              ? 'border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)]'
              : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
          }`}
          title="Click to toggle Watchlist matches filter"
        >
          <div className="min-w-0">
            <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
              WATCHLIST MATCHES
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-display text-xl sm:text-2xl font-extrabold tabular-nums text-[var(--text-primary)] leading-none">
                {watchlistMatchCount}
              </span>
              <span className="font-body text-[11px] font-medium text-[var(--text-muted)] tabular-nums truncate">
                {isWatchlistOnly ? 'Filtered' : `${watchlistKeywordCount} tracked`}
              </span>
            </div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-[var(--accent-warning-soft)] border border-[var(--accent-warning-border)] flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4 text-[var(--accent-warning)]" />
          </div>
        </button>

        {/* KPI 4: Active Sources / Sync */}
        <button
          onClick={onOpenSourceStatus}
          className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] border-t-2 border-t-[var(--accent-positive)] hover:bg-[var(--bg-hover)] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer theme-surface"
          title="Open Source Directory & publisher mute desk"
        >
          <div className="min-w-0">
            <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
              ACTIVE WIRES / SYNC
            </div>
            <div className="mt-1 flex items-baseline gap-2 min-w-0">
              <span className="font-display text-xl sm:text-2xl font-extrabold tabular-nums text-[var(--text-primary)] leading-none">
                {totalFeeds > 0 ? `${activeFeeds}/${totalFeeds}` : 'LIVE'}
              </span>
              <span className="font-body text-[11px] font-semibold tabular-nums text-[var(--accent-positive)] truncate">
                {syncLabel}
              </span>
            </div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-[var(--accent-positive-soft)] border border-[var(--accent-positive-border)] flex items-center justify-center shrink-0">
            <Server className="w-4 h-4 text-[var(--accent-positive)]" />
          </div>
        </button>
      </div>
    </div>
  );
};
