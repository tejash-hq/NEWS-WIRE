import React from 'react';
import { NewsItem } from '../types';
import { Bookmark, BookmarkCheck, ExternalLink, Flame, Volume2, Layers, Zap } from 'lucide-react';
import { formatISTTime } from '../lib/timeUtils';
import { sanitizeNewsText } from '../lib/stringUtils';
import { getPublisherMeta } from '../lib/storyIntelligence';
import { getSafeExternalUrl } from '../lib/urlUtils';

interface NewsCardCompactProps {
  item: NewsItem;
  isFocused?: boolean;
  isSelected?: boolean;
  onOpenStory: (item: NewsItem) => void;
  onToggleBookmark: (id: string, e: React.MouseEvent) => void;
  onPlayAudio: (item: NewsItem, e: React.MouseEvent) => void;
  onFilterSource?: (source: string) => void;
  activeSourceFilter?: string;
  isPlayingAudio: boolean;
  isFreshArrival?: boolean;
}

function formatCategoryBadge(cat: string): string {
  if (cat === 'india_markets') return 'INDIA MARKETS';
  if (cat === 'global_business') return 'GLOBAL BIZ';
  if (cat === 'tech') return 'TECH & AI';
  if (cat === 'entertainment' || cat === 'culture') return 'ENT & CULTURE';
  return cat.toUpperCase();
}

export const NewsCardCompact: React.FC<NewsCardCompactProps> = React.memo(
  ({
    item,
    isFocused = false,
    isSelected = false,
    onOpenStory,
    onToggleBookmark,
    onPlayAudio,
    onFilterSource,
    activeSourceFilter = 'all',
    isPlayingAudio,
    isFreshArrival = false,
  }) => {
    const istTime = formatISTTime(item.publishedAt, item.timestamp);
    const pubMeta = getPublisherMeta(item.source);
    const clusterCount = item.clusteredSources?.length || 0;
    const watchlistMatches = item.matchedWatchlist || [];
    const hasWatchlistMatch = watchlistMatches.length > 0;
    const isFlash = item.urgency === 'flash';
    const isSurge = Boolean(item.isSurge);
    const wireCount = item.velocityWiresCount || clusterCount + 1;
    const surgeMins = item.surgeWindowMinutes || 1;
    const signalTags = item.signalTags || [];
    const extractedFigures = item.extractedFigures || [];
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
      : '';

    return (
      <div
        onClick={() => onOpenStory(item)}
        className={`wire-row-opt group relative rounded-xl px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors duration-150 ease-out cursor-pointer border ${
          isSelected
            ? 'bg-[var(--bg-hover)] border-[var(--accent-primary-border)]'
            : isFocused
            ? 'bg-[var(--bg-hover)] border-[var(--border-strong)]'
            : 'wire-row-surface border-[var(--border-subtle)]'
        } ${leftSpineClass} ${isFreshArrival ? 'wire-fresh-arrival' : ''}`}
      >
        <div className="relative z-[1] flex flex-col md:flex-row md:items-start justify-between gap-3">
          {/* Main Content */}
          <div className="flex-1 space-y-1.5 min-w-0">
            {/* Meta Rail (Plus Jakarta Sans + Uppercase Montserrat Badges) */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span
                className={`font-body font-semibold tabular-nums transition-colors duration-500 text-[11px] sm:text-xs whitespace-nowrap ${
                  isFreshArrival
                    ? 'text-[var(--accent-primary)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {istTime}
              </span>

              <span className="text-[var(--border-strong)]" aria-hidden="true">
                |
              </span>

              {/* Clickable Publisher Pill */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFilterSource?.(item.source);
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-body text-[11px] font-semibold text-[var(--text-primary)] border transition-colors cursor-pointer ${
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
                  aria-hidden="true"
                />
                <span className="truncate max-w-[160px]">{item.source}</span>
                {item.isGoogleNews && (
                  <span
                    className="inline-flex items-center justify-center w-4 h-4 rounded font-display text-[9px] font-extrabold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] shrink-0"
                    title="Aggregated live via Google News RSS"
                  >
                    G
                  </span>
                )}
                {clusterCount > 0 && (
                  <span
                    className="font-body font-bold tabular-nums text-[10px] text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-1.5 rounded ml-0.5"
                    title={`Covered by ${clusterCount + 1} publishers — click row to view Source Matrix`}
                  >
                    +{clusterCount}
                  </span>
                )}
              </button>

              <span className="font-display font-extrabold text-[var(--text-muted)] text-[10px] uppercase tracking-wider">
                [{formatCategoryBadge(item.category)}]
              </span>

              {isFlash && (
                <span className="font-display inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)] bg-[var(--accent-urgent-soft)] border border-[var(--accent-urgent-border)]">
                  <Flame className="w-3 h-3" />
                  FLASH
                </span>
              )}

              {isSurge && (
                <span className="font-display inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-warning)] bg-[var(--accent-warning-soft)] border border-[var(--accent-warning-border)]">
                  <Zap className="w-3 h-3" />
                  SURGE · {wireCount}W/{surgeMins}m
                </span>
              )}

              {typeof item.quantScore === 'number' && (
                <span
                  className="font-display inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider tabular-nums bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)]"
                  title={item.quantReason || 'Priority Score'}
                >
                  QUANT {item.quantScore}
                </span>
              )}

              {signalTags.slice(0, 2).map((sig) => (
                <span
                  key={sig}
                  className="font-display inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                >
                  {sig}
                </span>
              ))}

              {item.urgency === 'developing' && (
                <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-primary)]">
                  · DEVELOPING
                </span>
              )}

              {hasWatchlistMatch && (
                <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)]">
                  · WATCHLIST: {watchlistMatches.slice(0, 2).join(', ')}
                </span>
              )}

              {clusterCount > 0 && (
                <span className="hidden sm:inline-flex items-center gap-1 font-body text-[11px] font-semibold tabular-nums text-[var(--text-muted)]">
                  <Layers className="w-3 h-3 text-[var(--accent-primary)]" />+{clusterCount}{' '}
                  {clusterCount === 1 ? 'Wire' : 'Wires'}
                </span>
              )}
            </div>

            {/* Headline — Montserrat Bold */}
            <h3
              className={`font-display text-sm sm:text-[15px] ${
                isFlash || isSurge ? 'font-semibold' : 'font-medium'
              } text-[var(--text-primary)] leading-snug tracking-tight break-words`}
            >
              {sanitizeNewsText(item.title)}
            </h3>

            {/* Summary — Plus Jakarta Sans */}
            <p className="font-body text-xs sm:text-[13px] font-normal text-[var(--text-secondary)] line-clamp-2 leading-relaxed break-words">
              {sanitizeNewsText(item.summary)}
            </p>

            {extractedFigures.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {extractedFigures.slice(0, 3).map((fig) => (
                  <span
                    key={fig}
                    className="font-body text-[11px] font-bold tabular-nums px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--accent-primary)] border border-[var(--border-subtle)]"
                  >
                    {fig}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Right Quick Actions */}
          <div className="flex md:flex-col items-center md:items-end justify-between md:justify-start gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-[var(--border-subtle)] shrink-0">
            <div className="flex items-center gap-1.5">
              <button
                onClick={(e) => onPlayAudio(item, e)}
                className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                  isPlayingAudio
                    ? 'wire-accent-btn border-transparent'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                }`}
                title="Listen to this dispatch"
                aria-label="Listen to dispatch"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={(e) => onToggleBookmark(item.id, e)}
                className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                  item.bookmarked
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                }`}
                title={item.bookmarked ? 'Remove from Saved (S)' : 'Save story (S)'}
                aria-label="Toggle save"
              >
                {item.bookmarked ? (
                  <BookmarkCheck className="w-3.5 h-3.5" />
                ) : (
                  <Bookmark className="w-3.5 h-3.5" />
                )}
              </button>

              <a
                href={directUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="p-1.5 rounded-md bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                title={`Open original article on ${item.source}`}
                aria-label={`Open ${item.source}`}
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {isFocused && (
              <span className="hidden md:inline font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-primary)]">
                ENTER TO READ
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }
);

NewsCardCompact.displayName = 'NewsCardCompact';
