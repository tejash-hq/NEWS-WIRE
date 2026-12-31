import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { NewsItem } from '../types';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Flame,
  Zap,
  Columns3,
} from 'lucide-react';
import { formatISTTime } from '../lib/timeUtils';
import { sanitizeNewsText } from '../lib/stringUtils';
import { getPublisherMeta } from '../lib/storyIntelligence';
import { getSafeExternalUrl } from '../lib/urlUtils';

const WALL_COLUMNS_STORAGE_KEY = 'live_wire_wall_columns_v1';
const INITIAL_COLUMN_LIMIT = 60;
const COLUMN_LOAD_STEP = 60;
const COLUMN_HYDRATION_CAP = 600;

export type WallColumnKey =
  | 'india_markets_reg'
  | 'global_macro'
  | 'india_world_tech'
  | 'flash_surge'
  | 'watchlist'
  | 'all'
  | 'india_markets'
  | 'global_business'
  | 'india'
  | 'world'
  | 'tech'
  | 'politics'
  | 'science'
  | 'sports'
  | 'entertainment'
  | 'culture';

const DEFAULT_WALL_COLUMNS: [WallColumnKey, WallColumnKey, WallColumnKey] = [
  'india_markets_reg',
  'global_macro',
  'india_world_tech',
];

const WALL_COLUMN_OPTIONS: { key: WallColumnKey; label: string; shortLabel: string }[] = [
  { key: 'india_markets_reg', label: 'INDIA MARKETS & REGULATORY', shortLabel: 'IN MKTS' },
  { key: 'global_macro', label: 'GLOBAL MACRO & MARKETS', shortLabel: 'GLB MACRO' },
  { key: 'india_world_tech', label: 'INDIA, WORLD & TECH WIRE', shortLabel: 'WIRE MIX' },
  { key: 'flash_surge', label: 'FLASH + SURGE ALERTS', shortLabel: 'FLASH/SURGE' },
  { key: 'watchlist', label: 'WATCHLIST MATCHES', shortLabel: 'WATCHLIST' },
  { key: 'all', label: 'ALL WIRES (FULL STREAM)', shortLabel: 'ALL' },
  { key: 'india_markets', label: 'INDIA MARKETS ONLY', shortLabel: 'IN MKTS' },
  { key: 'global_business', label: 'GLOBAL BUSINESS ONLY', shortLabel: 'GLB BIZ' },
  { key: 'india', label: 'INDIA NATIONAL', shortLabel: 'INDIA' },
  { key: 'world', label: 'WORLD DESK', shortLabel: 'WORLD' },
  { key: 'tech', label: 'TECH & AI', shortLabel: 'TECH' },
  { key: 'politics', label: 'POLITICS & POLICY', shortLabel: 'POLITICS' },
  { key: 'science', label: 'SCIENCE & SPACE', shortLabel: 'SCIENCE' },
  { key: 'sports', label: 'SPORTS', shortLabel: 'SPORTS' },
  { key: 'entertainment', label: 'ENT & CULTURE', shortLabel: 'ENT·CULT' },
];

const VALID_COLUMN_KEYS = new Set<string>(WALL_COLUMN_OPTIONS.map((o) => o.key));

function loadSavedWallColumns(): [WallColumnKey, WallColumnKey, WallColumnKey] {
  if (typeof window === 'undefined') return DEFAULT_WALL_COLUMNS;
  try {
    const raw = localStorage.getItem(WALL_COLUMNS_STORAGE_KEY);
    if (!raw) return DEFAULT_WALL_COLUMNS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 3) {
      const migrated = parsed.map((k) => (k === 'culture' ? 'entertainment' : k));
      if (migrated.every((k) => typeof k === 'string' && VALID_COLUMN_KEYS.has(k))) {
        return [migrated[0] as WallColumnKey, migrated[1] as WallColumnKey, migrated[2] as WallColumnKey];
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_WALL_COLUMNS;
}

function matchesColumnKey(item: NewsItem, colKey: WallColumnKey): boolean {
  switch (colKey) {
    case 'india_markets_reg':
      return item.category === 'india_markets';
    case 'global_macro':
      return item.category === 'global_business';
    case 'india_world_tech':
      return (
        item.category === 'india' ||
        item.category === 'politics' ||
        item.category === 'world' ||
        item.category === 'tech'
      );
    case 'flash_surge':
      return item.urgency === 'flash' || Boolean(item.isSurge);
    case 'watchlist':
      return (item.matchedWatchlist?.length || 0) > 0;
    case 'all':
      return true;
    case 'entertainment':
      return item.category === 'entertainment' || item.category === 'culture';
    case 'culture':
      return item.category === 'culture' || item.subCategory === 'culture';
    default:
      return item.category === colKey;
  }
}

export function isStoryFreshArrival(item: NewsItem, freshArrivalIds?: Set<string>): boolean {
  if (!freshArrivalIds || freshArrivalIds.size === 0) return false;
  if (freshArrivalIds.has(item.id)) return true;
  const cluster = item.clusteredSources;
  if (cluster && cluster.length > 0) {
    for (let i = 0; i < cluster.length; i++) {
      if (freshArrivalIds.has(cluster[i].id)) return true;
    }
  }
  return false;
}

interface TerminalWallCardProps {
  item: NewsItem;
  isSelected: boolean;
  onOpenStory: (item: NewsItem) => void;
  onToggleBookmark: (id: string, e: React.MouseEvent) => void;
  onFilterSource?: (source: string) => void;
  activeSourceFilter?: string;
  isFreshArrival?: boolean;
}

const TerminalWallCard: React.FC<TerminalWallCardProps> = React.memo(
  ({
    item,
    isSelected,
    onOpenStory,
    onToggleBookmark,
    onFilterSource,
    activeSourceFilter = 'all',
    isFreshArrival = false,
  }) => {
    const istTime = formatISTTime(item.publishedAt, item.timestamp);
    const pubMeta = getPublisherMeta(item.source);
    const clusterCount = item.clusteredSources?.length || 0;
    const hasWatchlistMatch = (item.matchedWatchlist?.length || 0) > 0;
    const isFlash = item.urgency === 'flash';
    const isSurge = Boolean(item.isSurge);
    const wireCount = item.velocityWiresCount || clusterCount + 1;
    const surgeMins = item.surgeWindowMinutes || 1;
    const primarySignal = item.signalTags?.[0] || null;
    const figures = item.extractedFigures || [];
    const directUrl = getSafeExternalUrl(item.url, item.title, item.source);

    const isSourceFiltered =
      activeSourceFilter !== 'all' &&
      activeSourceFilter.toLowerCase() === item.source.toLowerCase();

    const leftSpineClass = isSelected
      ? 'border-l-[3px] border-l-[var(--accent-primary)]'
      : isFlash || hasWatchlistMatch
      ? 'border-l-[3px] border-l-[var(--accent-urgent)]'
      : isSurge
      ? 'border-l-[3px] border-l-[var(--accent-warning)]'
      : '';

    return (
      <div
        onClick={() => onOpenStory(item)}
        className={`wire-card-opt group px-3 py-2.5 transition-colors duration-150 cursor-pointer space-y-1.5 ${
          isSelected
            ? 'bg-[var(--bg-hover)]'
            : 'wire-row-surface'
        } ${leftSpineClass} ${isFreshArrival ? 'wire-fresh-arrival' : ''}`}
      >
        {/* Top Meta Line */}
        <div className="relative z-[1] flex flex-wrap items-center gap-1.5 text-[10px]">
          <span
            className={`font-body font-semibold tabular-nums transition-colors duration-500 whitespace-nowrap ${
              isFreshArrival
                ? 'text-[var(--accent-primary)]'
                : 'text-[var(--text-primary)]'
            }`}
          >
            {istTime}
          </span>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFilterSource?.(item.source);
            }}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-body text-[10px] font-semibold text-[var(--text-primary)] border transition-colors cursor-pointer ${
              isSourceFiltered ? 'ring-1 ring-[var(--accent-primary)]' : ''
            }`}
            style={{
              borderColor: isSourceFiltered ? 'var(--accent-primary)' : pubMeta.borderColor,
              backgroundColor: pubMeta.bgTint,
            }}
            title={`Filter by ${item.source}`}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: pubMeta.dotColor }}
            />
            <span className="truncate max-w-[115px]">{item.source}</span>
            {clusterCount > 0 && (
              <span className="font-bold tabular-nums text-[9px] text-[var(--text-primary)]">
                +{clusterCount}
              </span>
            )}
          </button>

          {isFlash && (
            <span className="font-display inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)] bg-[var(--accent-urgent-soft)] border border-[var(--accent-urgent-border)]">
              <Flame className="w-2.5 h-2.5" />
              FLASH
            </span>
          )}

          {isSurge && (
            <span className="font-display inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider text-[var(--accent-warning)] bg-[var(--accent-warning-soft)] border border-[var(--accent-warning-border)]">
              <Zap className="w-2.5 h-2.5" />
              {wireCount}W/{surgeMins}m
            </span>
          )}
        </div>

        {/* 2-Line Montserrat Bold Headline */}
        <h4
          className={`relative z-[1] font-display text-xs sm:text-[13px] ${
            isFlash || isSurge ? 'font-semibold' : 'font-medium'
          } text-[var(--text-primary)] leading-snug tracking-tight line-clamp-2 break-words`}
        >
          {sanitizeNewsText(item.title)}
        </h4>

        {/* Bottom Signal/Figure Chips & Quick Actions */}
        <div className="relative z-[1] flex items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            {primarySignal && (
              <span className="font-display text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)] truncate">
                {primarySignal}
              </span>
            )}
            {figures.slice(0, 2).map((fig) => (
              <span
                key={fig}
                className="font-body text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--accent-primary)] border border-[var(--border-subtle)]"
              >
                {fig}
              </span>
            ))}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={(e) => onToggleBookmark(item.id, e)}
              className={`p-1 rounded border transition-colors cursor-pointer ${
                item.bookmarked
                  ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
              }`}
              title={item.bookmarked ? 'Remove from Saved' : 'Save story'}
              aria-label="Toggle save"
            >
              {item.bookmarked ? (
                <BookmarkCheck className="w-3 h-3" />
              ) : (
                <Bookmark className="w-3 h-3" />
              )}
            </button>
            <a
              href={directUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="p-1 rounded bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
              title={`Open original article on ${item.source}`}
              aria-label={`Open ${item.source}`}
            >
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>
    );
  }
);

TerminalWallCard.displayName = 'TerminalWallCard';

interface WallColumnPaneProps {
  columnIndex: number;
  columnKey: WallColumnKey;
  items: NewsItem[];
  selectedStoryId: string | null;
  isVisibleOnMobile: boolean;
  onChangeColumnKey: (index: number, nextKey: WallColumnKey) => void;
  onOpenStory: (item: NewsItem) => void;
  onToggleBookmark: (id: string, e: React.MouseEvent) => void;
  onFilterSource?: (source: string) => void;
  activeSourceFilter?: string;
  freshArrivalIds?: Set<string>;
}

const WallColumnPane: React.FC<WallColumnPaneProps> = ({
  columnIndex,
  columnKey,
  items,
  selectedStoryId,
  isVisibleOnMobile,
  onChangeColumnKey,
  onOpenStory,
  onToggleBookmark,
  onFilterSource,
  activeSourceFilter,
  freshArrivalIds,
}) => {
  const [limit, setLimit] = useState<number>(INITIAL_COLUMN_LIMIT);

  useEffect(() => {
    setLimit(INITIAL_COLUMN_LIMIT);
  }, [columnKey]);

  // Proactive idle background micro-slice hydration for zero column bottom stall
  useEffect(() => {
    const targetMax = Math.min(items.length, COLUMN_HYDRATION_CAP);
    if (limit >= targetMax) return;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;

    const hydrateNextSlice = () => {
      if (cancelled) return;
      React.startTransition(() => {
        setLimit((prev) => Math.min(targetMax, prev + COLUMN_LOAD_STEP));
      });
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleId = (window as any).requestIdleCallback(hydrateNextSlice, { timeout: 140 });
    } else {
      timerId = setTimeout(hydrateNextSlice, 70);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        (window as any).cancelIdleCallback(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [limit, items.length]);

  const urgentCount = useMemo(() => {
    let count = 0;
    for (let i = 0; i < items.length; i++) {
      if (items[i].urgency === 'flash' || items[i].isSurge) count++;
    }
    return count;
  }, [items]);

  const windowed = useMemo(() => items.slice(0, limit), [items, limit]);

  return (
    <section
      className={`${
        isVisibleOnMobile ? 'flex' : 'hidden lg:flex'
      } flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden min-w-0 theme-surface`}
      aria-label={`Terminal Wall Column ${columnIndex + 1}`}
    >
      {/* Compact Sticky Column Header */}
      <div className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] px-3 py-2 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="font-display text-[10px] font-extrabold tabular-nums px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--accent-primary)] shrink-0">
            0{columnIndex + 1}
          </span>
          <select
            value={columnKey}
            onChange={(e) => onChangeColumnKey(columnIndex, e.target.value as WallColumnKey)}
            className="bg-transparent font-display text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-primary)] focus:outline-none cursor-pointer min-w-0 truncate"
            aria-label={`Select desk for column ${columnIndex + 1}`}
          >
            {WALL_COLUMN_OPTIONS.map((opt) => (
              <option
                key={opt.key}
                value={opt.key}
                className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
              >
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {urgentCount > 0 && (
            <span className="font-body text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border border-[var(--accent-urgent-border)]">
              {urgentCount}⚡
            </span>
          )}
          <span className="font-body text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
            {items.length}
          </span>
        </div>
      </div>

      {/* Independent Scrollable Wire Feed */}
      <div className="overflow-y-auto overscroll-contain lg:max-h-[calc(100dvh-230px)] divide-y divide-[var(--border-subtle)] flex-1">
        {windowed.length === 0 ? (
          <div className="p-8 text-center font-body text-xs text-[var(--text-muted)]">
            No dispatches match this desk and active filters.
          </div>
        ) : (
          windowed.map((item) => (
            <TerminalWallCard
              key={item.id}
              item={item}
              isSelected={selectedStoryId === item.id}
              onOpenStory={onOpenStory}
              onToggleBookmark={onToggleBookmark}
              onFilterSource={onFilterSource}
              activeSourceFilter={activeSourceFilter}
              isFreshArrival={isStoryFreshArrival(item, freshArrivalIds)}
            />
          ))
        )}
      </div>
    </section>
  );
};

interface TerminalWallViewProps {
  items: NewsItem[];
  selectedStoryId: string | null;
  isSplitOpen: boolean;
  onOpenStory: (item: NewsItem) => void;
  onToggleBookmark: (id: string, e: React.MouseEvent) => void;
  onFilterSource?: (source: string) => void;
  activeSourceFilter?: string;
  freshArrivalIds?: Set<string>;
}

export const TerminalWallView: React.FC<TerminalWallViewProps> = ({
  items,
  selectedStoryId,
  isSplitOpen,
  onOpenStory,
  onToggleBookmark,
  onFilterSource,
  activeSourceFilter = 'all',
  freshArrivalIds,
}) => {
  const [columnKeys, setColumnKeys] =
    useState<[WallColumnKey, WallColumnKey, WallColumnKey]>(loadSavedWallColumns);
  const [mobileColumnIndex, setMobileColumnIndex] = useState<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem(WALL_COLUMNS_STORAGE_KEY, JSON.stringify(columnKeys));
    } catch {
      // ignore storage quota errors
    }
  }, [columnKeys]);

  const handleChangeColumnKey = useCallback((idx: number, nextKey: WallColumnKey) => {
    setColumnKeys((prev) => {
      const updated: [WallColumnKey, WallColumnKey, WallColumnKey] = [...prev] as [
        WallColumnKey,
        WallColumnKey,
        WallColumnKey
      ];
      updated[idx] = nextKey;
      return updated;
    });
  }, []);

  const columnItems = useMemo(() => {
    return columnKeys.map((key) => items.filter((item) => matchesColumnKey(item, key)));
  }, [items, columnKeys]);

  return (
    <div className="space-y-3">
      {/* Mobile/Tablet (< lg) 3-Pill Column Switcher */}
      <div className="lg:hidden flex items-center gap-1.5 bg-[var(--bg-surface)] p-1 rounded-xl border border-[var(--border-subtle)] overflow-x-auto scrollbar-none">
        <Columns3 className="w-3.5 h-3.5 text-[var(--accent-primary)] ml-1.5 shrink-0" />
        {columnKeys.map((colKey, idx) => {
          const opt = WALL_COLUMN_OPTIONS.find((o) => o.key === colKey);
          const isActive = mobileColumnIndex === idx;
          return (
            <button
              key={`${colKey}-${idx}`}
              type="button"
              onClick={() => setMobileColumnIndex(idx)}
              className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg font-display text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'wire-accent-btn'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span>{opt?.shortLabel || `COL ${idx + 1}`}</span>
              <span className="font-body tabular-nums opacity-85">
                ({columnItems[idx].length})
              </span>
            </button>
          );
        })}
      </div>

      {/* 3-Column Desktop Grid (adapts cleanly when 40% Split Reader opens) */}
      <div
        className={`grid grid-cols-1 gap-3 ${
          isSplitOpen ? 'lg:grid-cols-2 xl:grid-cols-3' : 'lg:grid-cols-3'
        }`}
      >
        {columnKeys.map((colKey, idx) => (
          <WallColumnPane
            key={idx}
            columnIndex={idx}
            columnKey={colKey}
            items={columnItems[idx]}
            selectedStoryId={selectedStoryId}
            isVisibleOnMobile={mobileColumnIndex === idx}
            onChangeColumnKey={handleChangeColumnKey}
            onOpenStory={onOpenStory}
            onToggleBookmark={onToggleBookmark}
            onFilterSource={onFilterSource}
            activeSourceFilter={activeSourceFilter}
            freshArrivalIds={freshArrivalIds}
          />
        ))}
      </div>
    </div>
  );
};
