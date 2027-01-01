import React from 'react';
import { NewsItem } from '../types';
import { ExternalLink, Bookmark, BookmarkCheck, Flame, Zap } from 'lucide-react';
import { formatISTTime, formatWireTimeCompact } from '../lib/timeUtils';
import { sanitizeNewsText } from '../lib/stringUtils';
import { getPublisherMeta } from '../lib/storyIntelligence';
import { getSafeExternalUrl } from '../lib/urlUtils';

interface NewsCardWireProps {
  item: NewsItem;
  isFocused?: boolean;
  isSelected?: boolean;
  onOpenStory: (item: NewsItem) => void;
  onToggleBookmark: (id: string, e: React.MouseEvent) => void;
  onFilterSource?: (source: string) => void;
  activeSourceFilter?: string;
  isFreshArrival?: boolean;
}

function formatCategoryShort(cat: string): string {
  if (cat === 'india_markets') return 'IN MKTS';
  if (cat === 'global_business') return 'GLB BIZ';
  if (cat === 'tech') return 'TECH·AI';
  if (cat === 'entertainment' || cat === 'culture') return 'ENT·CULT';
  return cat.toUpperCase();
}

export const NewsCardWire: React.FC<NewsCardWireProps> = React.memo(
  ({
    item,
    isFocused = false,
    isSelected = false,
    onOpenStory,
    onToggleBookmark,
    onFilterSource,
    activeSourceFilter = 'all',
    isFreshArrival = false,
  }) => {
    const fullIstTime = formatISTTime(item.publishedAt, item.timestamp);
    const compactTime = formatWireTimeCompact(item.publishedAt);
    const pubMeta = getPublisherMeta(item.source);
    const clusterCount = item.clusteredSources?.length || 0;
    const watchlistMatches = item.matchedWatchlist || [];
    const hasWatchlistMatch = watchlistMatches.length > 0;
    const isFlash = item.urgency === 'flash';
    const isSurge = Boolean(item.isSurge);
    const primarySignalTag = item.signalTags?.[0] || null;
    const isSourceFiltered =
      activeSourceFilter !== 'all' &&
      activeSourceFilter.toLowerCase() === item.source.toLowerCase();

    const directUrl = getSafeExternalUrl(item.url, item.title, item.source);

    const leftSpineClass = isSelected
      ? 'border-l-[3px] border-l-[var(--accent-primary)]'
      : isFlash || hasWatchlistMatch
      ? 'border-l-[3px] border-l-[var(--accent-urgent)]'
      : isSurge
      ? 'border-l-[3px] border-l-[var(--accent-warning)]'
      : 'border-l-[3px] border-l-transparent';

    const clusterPillClass =
      clusterCount >= 5
        ? isSurge
          ? 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border border-[var(--accent-warning-border)] px-1.5 py-0.2 rounded'
          : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] px-1.5 py-0.2 rounded'
        : 'text-[var(--text-primary)]';

    return (
      <div
        onClick={() => onOpenStory(item)}
        className={`wire-ticker-row-opt group border-b border-[var(--border-subtle)] px-3 py-2 sm:px-4 transition-colors duration-150 ease-out cursor-pointer flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 text-xs ${
          isSelected
            ? 'bg-[var(--bg-hover)]'
            : isFocused
            ? 'bg-[var(--bg-hover)]'
            : 'wire-row-surface'
        } ${leftSpineClass} ${isFreshArrival ? 'wire-fresh-arrival' : ''}`}
      >
        {/* Fixed Terminal Columns: Time (56px / 64px) + Category (68px / 78px) */}
        <div className="relative z-[1] flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
          <span
            title={fullIstTime}
            className={`font-body font-semibold text-[11px] w-[56px] sm:w-[64px] shrink-0 tabular-nums text-left whitespace-nowrap text-[var(--text-muted)] group-hover:text-[var(--text-primary)] ${
              isFreshArrival ? 'wire-fresh-time-muted' : ''
            }`}
          >
            {compactTime}
          </span>

          <span className="font-mono font-bold text-[var(--text-muted)] uppercase text-[10px] w-[68px] sm:w-[78px] shrink-0 text-left whitespace-nowrap overflow-hidden tracking-tight">
            [{formatCategoryShort(item.category)}]
          </span>

          <span className="md:hidden inline-flex items-center gap-1 min-w-0">
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: pubMeta.dotColor }}
            />
            <span className="max-w-[135px] truncate font-body font-semibold text-[11px] text-[var(--text-secondary)]">
              {item.source}
            </span>
            {clusterCount > 0 && (
              <span className="font-body font-bold tabular-nums text-[10px] text-[var(--text-muted)] shrink-0">
                +{clusterCount}
              </span>
            )}
          </span>
        </div>

        {/* Column 3: Strict Aligned Headline Cell with Inline Priority Badges */}
        <div className="relative z-[1] flex items-center justify-between sm:justify-start gap-2 min-w-0 flex-1">
          <div className="min-w-0 flex-1 flex items-center gap-1.5">
            {isFlash && (
              <span className="font-display inline-flex items-center gap-0.5 bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] font-extrabold px-1.5 py-0.5 rounded border border-[var(--accent-urgent-border)] uppercase text-[9px] shrink-0 leading-none">
                <Flame className="w-2.5 h-2.5" />
                FLASH
              </span>
            )}

            {isSurge && (
              <span className="font-display inline-flex items-center gap-0.5 bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] font-extrabold px-1.5 py-0.5 rounded border border-[var(--accent-warning-border)] uppercase text-[9px] shrink-0 leading-none">
                <Zap className="w-2.5 h-2.5" />
                SURGE
              </span>
            )}

            {typeof item.quantScore === 'number' && (
              <span
                className="font-display inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider tabular-nums bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] whitespace-nowrap shrink-0 leading-none"
                title={item.quantReason || 'Priority Score'}
              >
                QUANT {item.quantScore}
              </span>
            )}

            <span
              className={`font-display ${
                isFlash || isSurge ? 'font-semibold' : 'font-medium'
              } text-[var(--text-primary)] line-clamp-2 sm:truncate text-xs sm:text-[13px] leading-snug tracking-tight break-words`}
            >
              {sanitizeNewsText(item.title)}
            </span>
          </div>

          {/* Column 4: Right Publisher & Graduated Corroboration Rail */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto pl-2 md:min-w-[210px] md:justify-end">
            {primarySignalTag && (
              <span className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded font-display text-[9px] font-extrabold uppercase tracking-wider bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)] whitespace-nowrap">
                {primarySignalTag}
              </span>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFilterSource?.(item.source);
              }}
              className={`hidden md:inline-flex items-center gap-1.5 font-body font-semibold text-[var(--text-primary)] text-[11px] px-2 py-0.5 rounded border whitespace-nowrap transition-colors cursor-pointer ${
                isSourceFiltered ? 'ring-1 ring-[var(--accent-primary)]' : ''
              }`}
              style={{
                borderColor: isSourceFiltered ? 'var(--accent-primary)' : pubMeta.borderColor,
                backgroundColor: pubMeta.bgTint,
              }}
              title={
                isSourceFiltered
                  ? `Clear filter for ${item.source}`
                  : `Filter stream by ${item.source}`
              }
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: pubMeta.dotColor }}
              />
              <span className="max-w-[125px] truncate">{item.source}</span>
              {item.isGoogleNews && (
                <span
                  className="inline-flex items-center justify-center w-3.5 h-3.5 rounded font-display text-[9px] font-extrabold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] shrink-0"
                  title="Aggregated live via Google News RSS"
                >
                  G
                </span>
              )}
              {clusterCount > 0 && (
                <span
                  className={`font-body font-bold tabular-nums text-[10px] leading-tight ${clusterPillClass}`}
                  title={`Corroborated by ${clusterCount + 1} publishers`}
                >
                  +{clusterCount}
                </span>
              )}
            </button>

            <button
              onClick={(e) => onToggleBookmark(item.id, e)}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
              aria-label="Toggle save"
            >
              {item.bookmarked ? (
                <BookmarkCheck className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              ) : (
                <Bookmark className="w-3.5 h-3.5" />
              )}
            </button>

            <a
              href={directUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              title={`Open original article on ${item.source}`}
              aria-label={`Open ${item.source}`}
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    );
  }
);

NewsCardWire.displayName = 'NewsCardWire';

