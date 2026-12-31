import React from 'react';
import { NewsItem } from '../types';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Flame,
  Volume2,
  Clock,
  Layers,
  Zap,
} from 'lucide-react';
import { formatISTTime } from '../lib/timeUtils';
import { sanitizeNewsText } from '../lib/stringUtils';
import { getContextualImageUrl, getCuratedStockFallbackUrl } from '../lib/imageUtils';
import { getPublisherMeta } from '../lib/storyIntelligence';
import { getSafeExternalUrl } from '../lib/urlUtils';

interface NewsCardRichProps {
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

export const NewsCardRich: React.FC<NewsCardRichProps> = React.memo(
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
    const imageUrl = getContextualImageUrl(item);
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
        className={`wire-card-opt group rounded-xl overflow-hidden transition-colors duration-150 ease-out cursor-pointer flex flex-col justify-between border h-full ${
          isSelected
            ? 'bg-[var(--bg-hover)] border-[var(--accent-primary-border)]'
            : isFocused
            ? 'bg-[var(--bg-hover)] border-[var(--border-strong)]'
            : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
        } ${leftSpineClass} ${isFreshArrival ? 'wire-fresh-arrival' : ''}`}
      >
        {/* Top Media Banner */}
        {imageUrl && (
          <div className="relative z-[1] h-40 w-full overflow-hidden bg-[var(--bg-elevated)]">
            <img
              src={imageUrl}
              alt={sanitizeNewsText(item.title)}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-150 ease-out"
              loading="lazy"
              onError={(e) => {
                e.currentTarget.src = getCuratedStockFallbackUrl(item);
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />

            {/* Top Left Timestamp, FLASH & SURGE */}
            <div className="absolute top-2.5 left-2.5 right-20 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center font-body font-semibold tabular-nums text-[11px] text-white bg-black/75 px-2 py-0.5 rounded border border-white/15">
                {isFreshArrival && <span className="wire-fresh-pip mr-1.5" aria-label="New dispatch" />}
                {istTime}
              </span>
              {isFlash && (
                <span className="font-display inline-flex items-center gap-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-black/80 text-[#FB7185] px-2 py-0.5 rounded border border-[#F43F5E]/70">
                  <Flame className="w-2.5 h-2.5" />
                  FLASH
                </span>
              )}
              {isSurge && (
                <span className="font-display inline-flex items-center gap-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-black/80 text-[#FBBF24] px-2 py-0.5 rounded border border-[#F59E0B]/70">
                  <Zap className="w-2.5 h-2.5" />
                  SURGE · {wireCount}W/{surgeMins}m
                </span>
              )}
            </div>

            {/* Top Right Actions */}
            <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
              <a
                href={directUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="p-1.5 rounded-md bg-black/75 text-white/85 hover:text-white border border-white/15 transition-colors cursor-pointer"
                title={`Open original article on ${item.source}`}
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                onClick={(e) => onToggleBookmark(item.id, e)}
                className="p-1.5 rounded-md bg-black/75 text-white/85 hover:text-white border border-white/15 transition-colors cursor-pointer"
                aria-label="Toggle save"
              >
                {item.bookmarked ? (
                  <BookmarkCheck className="w-3.5 h-3.5 text-[#60A5FA]" />
                ) : (
                  <Bookmark className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        )}

        {/* Content Body */}
        <div className="relative z-[1] p-4 space-y-2.5 flex-1 flex flex-col justify-between">
          <div className="space-y-2">
            {/* Publisher + Category */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFilterSource?.(item.source);
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-body font-semibold text-[var(--text-primary)] border transition-colors cursor-pointer ${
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
                <span className="truncate max-w-[140px]">{item.source}</span>
                {item.isGoogleNews && (
                  <span
                    className="inline-flex items-center justify-center w-4 h-4 rounded font-display text-[9px] font-extrabold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] shrink-0"
                    title="Aggregated live via Google News RSS"
                  >
                    G
                  </span>
                )}
                {clusterCount > 0 && (
                  <span className="font-body font-bold tabular-nums text-[10px] text-[var(--text-primary)]">
                    +{clusterCount}
                  </span>
                )}
              </button>

              <span className="inline-flex items-center gap-1.5 font-display font-extrabold text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                {!imageUrl && isFreshArrival && (
                  <span className="wire-fresh-pip" aria-label="New dispatch" />
                )}
                [{formatCategoryBadge(item.category)}]
              </span>
            </div>

            {(!imageUrl && isSurge) ||
            typeof item.quantScore === 'number' ||
            signalTags.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {!imageUrl && isSurge && (
                  <span className="font-display inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider text-[var(--accent-warning)] bg-[var(--accent-warning-soft)] border border-[var(--accent-warning-border)]">
                    <Zap className="w-2.5 h-2.5" />
                    SURGE · {wireCount}W/{surgeMins}m
                  </span>
                )}
                {typeof item.quantScore === 'number' && (
                  <span
                    className="font-display inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider tabular-nums bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)]"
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
              </div>
            ) : null}

            {hasWatchlistMatch && (
              <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)]">
                WATCHLIST: {watchlistMatches.slice(0, 2).join(', ')}
              </div>
            )}

            {/* Headline — Montserrat Bold */}
            <h3
              className={`font-display text-sm sm:text-[15px] ${
                isFlash || isSurge ? 'font-semibold' : 'font-medium'
              } text-[var(--text-primary)] leading-snug tracking-tight line-clamp-2 break-words`}
            >
              {sanitizeNewsText(item.title)}
            </h3>

            {/* Summary — Plus Jakarta Sans */}
            <p className="font-body text-xs sm:text-[13px] font-normal text-[var(--text-secondary)] line-clamp-3 leading-relaxed break-words">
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

          {/* Footer */}
          <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 font-body text-[var(--text-muted)] font-medium text-[11px]">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {item.readTime}
              </span>
              {clusterCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[var(--text-primary)] font-semibold tabular-nums">
                  <Layers className="w-3 h-3 text-[var(--accent-primary)]" />+{clusterCount}
                </span>
              )}
            </div>

            <button
              onClick={(e) => onPlayAudio(item, e)}
              className={`font-display flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                isPlayingAudio
                  ? 'wire-accent-btn border-transparent'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
              }`}
            >
              <Volume2 className="w-3 h-3" />
              <span>LISTEN</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
);

NewsCardRich.displayName = 'NewsCardRich';
