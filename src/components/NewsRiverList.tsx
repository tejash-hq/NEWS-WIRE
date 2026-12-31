import React, { useEffect, useRef, useMemo, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { NewsItem, ViewDensity } from '../types';
import { NewsCardCompact } from './NewsCardCompact';
import { NewsCardRich } from './NewsCardRich';
import { NewsCardWire } from './NewsCardWire';
import { TerminalWallView, isStoryFreshArrival } from './TerminalWallView';
import { SwipeableRow } from './SwipeableRow';
import { Radio, Clock, RotateCcw, Globe, CheckCheck } from 'lucide-react';
import { formatISTTime } from '../lib/timeUtils';
import { isEnglishOnlyItem, getPublisherMeta } from '../lib/storyIntelligence';
import { getTickerMeta } from '../lib/tickerIntelligence';

const INITIAL_RENDER_LIMIT = 90;
const MICRO_SLICE_STEP = 120;
const PROACTIVE_HYDRATION_CAP = 2000;

interface NewsRiverListProps {
  items: NewsItem[];
  density: ViewDensity;
  focusedIndex: number;
  selectedStoryId: string | null;
  isSplitOpen: boolean;
  onOpenStory: (item: NewsItem, index?: number) => void;
  onToggleBookmark: (id: string, e: React.MouseEvent) => void;
  onSwipeBookmark?: (id: string) => void;
  onMuteSource?: (sourceKey: string) => void;
  onPlayAudio: (item: NewsItem, e: React.MouseEvent) => void;
  onFilterSource?: (source: string) => void;
  activeSourceFilter?: string;
  playingAudioId: string | null;
  onResetFilters?: () => void;
  newWireAlertCount: number;
  onJumpToNewWires: () => void;
  sessionDividerTs: number | null;
  onMarkCaughtUp: () => void;
  searchQuery?: string;
  onPullGoogleNewsSearch?: (query: string) => void;
  isPullingGoogleNews?: boolean;
  activeTickerSymbol?: string | null;
  activeClusterMode?: 'clustered' | 'raw';
  wallItems?: NewsItem[];
  freshArrivalIds?: Set<string>;
}

export const NewsRiverList: React.FC<NewsRiverListProps> = ({
  items,
  density,
  focusedIndex,
  selectedStoryId,
  isSplitOpen,
  onOpenStory,
  onToggleBookmark,
  onSwipeBookmark,
  onMuteSource,
  onPlayAudio,
  onFilterSource,
  activeSourceFilter = 'all',
  playingAudioId,
  onResetFilters,
  newWireAlertCount,
  onJumpToNewWires,
  sessionDividerTs,
  onMarkCaughtUp,
  searchQuery = '',
  onPullGoogleNewsSearch,
  isPullingGoogleNews = false,
  activeTickerSymbol = null,
  activeClusterMode = 'clustered',
  wallItems,
  freshArrivalIds,
}) => {
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [renderLimit, setRenderLimit] = useState<number>(INITIAL_RENDER_LIMIT);

  // Defensive frontend English-only gatekeeper
  const visibleItems = useMemo(() => items.filter((item) => isEnglishOnlyItem(item)), [items]);
  const visibleWallItems = useMemo(
    () => (wallItems ? wallItems.filter((item) => isEnglishOnlyItem(item)) : visibleItems),
    [wallItems, visibleItems]
  );
  const activeTickerMeta = getTickerMeta(activeTickerSymbol);

  const onOpenStoryRef = useRef(onOpenStory);
  onOpenStoryRef.current = onOpenStory;
  const visibleItemsRef = useRef(visibleItems);
  visibleItemsRef.current = visibleItems;
  const handleOpenStoryStable = useCallback((story: NewsItem) => {
    const idx = visibleItemsRef.current.indexOf(story);
    onOpenStoryRef.current(story, idx >= 0 ? idx : undefined);
  }, []);

  const onSwipeBookmarkRef = useRef(onSwipeBookmark);
  onSwipeBookmarkRef.current = onSwipeBookmark;
  const handleSwipeBookmarkStable = useCallback((id: string) => {
    if (onSwipeBookmarkRef.current) {
      onSwipeBookmarkRef.current(id);
    }
  }, []);

  const onMuteSourceRef = useRef(onMuteSource);
  onMuteSourceRef.current = onMuteSource;
  const handleSwipeMuteStable = useCallback((sourceKey: string) => {
    if (onMuteSourceRef.current) {
      onMuteSourceRef.current(sourceKey);
    }
  }, []);

  useEffect(() => {
    setRenderLimit(INITIAL_RENDER_LIMIT);
  }, [searchQuery, activeSourceFilter, activeTickerSymbol, activeClusterMode, density]);

  useEffect(() => {
    if (focusedIndex >= renderLimit - 5 && renderLimit < visibleItems.length) {
      setRenderLimit((prev) =>
        Math.min(visibleItems.length, Math.max(prev + MICRO_SLICE_STEP, focusedIndex + 20))
      );
    }
  }, [focusedIndex, renderLimit, visibleItems.length]);

  // Mechanism A: Proactive idle background micro-slice hydration (zero bottom gap)
  useEffect(() => {
    const targetMax = Math.min(visibleItems.length, PROACTIVE_HYDRATION_CAP);
    if (renderLimit >= targetMax) return;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;

    const hydrateNextSlice = () => {
      if (cancelled) return;
      React.startTransition(() => {
        setRenderLimit((prev) => Math.min(targetMax, prev + MICRO_SLICE_STEP));
      });
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleId = (window as any).requestIdleCallback(hydrateNextSlice, { timeout: 120 });
    } else {
      timerId = setTimeout(hydrateNextSlice, 65);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        (window as any).cancelIdleCallback(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [renderLimit, visibleItems.length]);

  // Mechanism B: Fast-flick mid-scroll lookahead (pure math, zero layout reflow)
  useEffect(() => {
    const targetMax = Math.min(visibleItems.length, PROACTIVE_HYDRATION_CAP);
    if (renderLimit >= targetMax) return;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const scrolledPlusViewport = (window.scrollY || 0) + window.innerHeight * 2.5;
        const approxRenderedPx = renderLimit * (density === 'headline_wire' ? 38 : 96);
        if (scrolledPlusViewport >= approxRenderedPx * 0.6) {
          React.startTransition(() => {
            setRenderLimit((prev) => Math.min(targetMax, prev + MICRO_SLICE_STEP * 2));
          });
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [renderLimit, visibleItems.length, density]);

  useEffect(() => {
    if (focusedIndex < 0) return;
    const el = rowRefs.current.get(focusedIndex);
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [focusedIndex, renderLimit]);

  const windowedItems = useMemo(
    () => visibleItems.slice(0, renderLimit),
    [visibleItems, renderLimit]
  );

  const dividerInfo = useMemo(() => {
    if (!sessionDividerTs || visibleItems.length === 0) {
      return { newCount: 0, splitIndex: -1 };
    }
    let firstOlderIdx = -1;
    let newCount = 0;
    for (let i = 0; i < visibleItems.length; i++) {
      const ts = new Date(visibleItems[i].publishedAt).getTime() || 0;
      if (ts > sessionDividerTs) {
        newCount++;
      } else {
        firstOlderIdx = i;
        break;
      }
    }
    return { newCount, splitIndex: newCount > 0 ? firstOlderIdx : -1 };
  }, [visibleItems, sessionDividerTs]);

  const isWallEmpty = density === 'terminal_wall' ? visibleWallItems.length === 0 : visibleItems.length === 0;

  if (isWallEmpty) {
    return (
      <div className="py-20 text-center space-y-4 max-w-md mx-auto">
        <div className="w-12 h-12 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] flex items-center justify-center mx-auto">
          <Clock className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h3 className="font-display text-base font-extrabold uppercase tracking-tight text-[var(--text-primary)]">
            NO DISPATCHES MATCH FILTER
          </h3>
          <p className="font-body text-xs font-medium text-[var(--text-muted)]">
            Adjust your category, time window, urgency, source, or muted wires — or pull live
            stories directly from Google News.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {activeTickerMeta && onPullGoogleNewsSearch && (
            <button
              onClick={() => onPullGoogleNewsSearch(activeTickerMeta.googleSearchQuery)}
              disabled={isPullingGoogleNews}
              className="font-display inline-flex items-center gap-2 wire-accent-btn font-extrabold uppercase tracking-wider text-[11px] px-4 py-2 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>
                {isPullingGoogleNews
                  ? 'PULLING LIVE...'
                  : `PULL LIVE G-NEWS FOR ${activeTickerMeta.label}`}
              </span>
            </button>
          )}
          {searchQuery.trim() && onPullGoogleNewsSearch && (
            <button
              onClick={() => onPullGoogleNewsSearch(searchQuery.trim())}
              disabled={isPullingGoogleNews}
              className="font-display inline-flex items-center gap-2 wire-accent-btn font-extrabold uppercase tracking-wider text-[11px] px-4 py-2 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>
                {isPullingGoogleNews
                  ? 'PULLING LIVE...'
                  : `PULL GOOGLE NEWS: "${searchQuery.trim()}"`}
              </span>
            </button>
          )}
          {onResetFilters && (
            <button
              onClick={onResetFilters}
              className="font-display inline-flex items-center gap-2 bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-extrabold uppercase tracking-wider text-[11px] px-4 py-2 rounded-lg border border-[var(--border-subtle)] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[var(--accent-urgent)]" />
              <span>RESET ALL FILTERS</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const renderNewDispatchesDivider = (isTopBanner = false) => {
    if (!sessionDividerTs || dividerInfo.newCount === 0) return null;
    const cutoffLabel = formatISTTime(new Date(sessionDividerTs).toISOString());

    return (
      <div className="flex items-center gap-3 py-2 px-1 select-none">
        <div className="h-px flex-1 bg-[var(--border-strong)]" />
        <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--accent-urgent-border)] font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-primary)]">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-urgent)]" />
          <span className="tabular-nums">
            {isTopBanner
              ? `${dividerInfo.newCount} NEW DISPATCH${dividerInfo.newCount === 1 ? '' : 'ES'} SINCE ${cutoffLabel}`
              : `NEW DISPATCHES ABOVE (${dividerInfo.newCount}) · LAST SEEN ${cutoffLabel}`}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMarkCaughtUp();
            }}
            className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--accent-primary)] text-[var(--text-secondary)] hover:text-[var(--accent-primary-fg)] transition-colors cursor-pointer"
            title="Mark all current dispatches as seen"
          >
            <CheckCheck className="w-3 h-3" />
            <span>CAUGHT UP</span>
          </button>
        </div>
        <div className="h-px flex-1 bg-[var(--border-strong)]" />
      </div>
    );
  };

  const effectiveRichSplitIndex =
    dividerInfo.splitIndex > 0 && dividerInfo.splitIndex < windowedItems.length
      ? dividerInfo.splitIndex
      : -1;

  return (
    <div className="space-y-3">
      {/* New Wire Incoming Alert Banner */}
      <AnimatePresence>
        {newWireAlertCount > 0 && (
          <motion.button
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            onClick={onJumpToNewWires}
            className="sticky top-[104px] z-30 w-full bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 font-display text-[11px] font-extrabold uppercase tracking-wider transition-colors border border-[var(--accent-urgent-border)] cursor-pointer"
            style={{ boxShadow: 'var(--shadow-elevated)' }}
          >
            <Radio className="w-3.5 h-3.5 animate-pulse text-[var(--accent-urgent)]" />
            <span className="tabular-nums">
              {newWireAlertCount} NEW BREAKING STOR{newWireAlertCount === 1 ? 'Y' : 'IES'} IN THE
              WIRE — JUMP TO TOP
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {dividerInfo.newCount > 0 && dividerInfo.splitIndex === -1 && renderNewDispatchesDivider(true)}

      {density === 'terminal_wall' ? (
        <TerminalWallView
          items={visibleWallItems}
          selectedStoryId={selectedStoryId}
          isSplitOpen={isSplitOpen}
          onOpenStory={handleOpenStoryStable}
          onToggleBookmark={onToggleBookmark}
          onFilterSource={onFilterSource}
          activeSourceFilter={activeSourceFilter}
          freshArrivalIds={freshArrivalIds}
        />
      ) : density === 'rich' ? (
        <div className="space-y-3">
          {effectiveRichSplitIndex > 0 ? (
            <>
              <div
                className={`grid grid-cols-1 gap-3.5 ${
                  isSplitOpen ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {windowedItems.slice(0, effectiveRichSplitIndex).map((item, idx) => (
                  <div
                    key={item.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(idx, el);
                      else rowRefs.current.delete(idx);
                    }}
                  >
                    <NewsCardRich
                      item={item}
                      isFocused={focusedIndex === idx}
                      isSelected={selectedStoryId === item.id}
                      onOpenStory={handleOpenStoryStable}
                      onToggleBookmark={onToggleBookmark}
                      onPlayAudio={onPlayAudio}
                      onFilterSource={onFilterSource}
                      activeSourceFilter={activeSourceFilter}
                      isPlayingAudio={playingAudioId === item.id}
                      isFreshArrival={isStoryFreshArrival(item, freshArrivalIds)}
                    />
                  </div>
                ))}
              </div>
              {renderNewDispatchesDivider(false)}
              <div
                className={`grid grid-cols-1 gap-3.5 ${
                  isSplitOpen ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {windowedItems.slice(effectiveRichSplitIndex).map((item, offset) => {
                  const idx = effectiveRichSplitIndex + offset;
                  return (
                    <div
                      key={item.id}
                      ref={(el) => {
                        if (el) rowRefs.current.set(idx, el);
                        else rowRefs.current.delete(idx);
                      }}
                    >
                      <NewsCardRich
                        item={item}
                        isFocused={focusedIndex === idx}
                        isSelected={selectedStoryId === item.id}
                        onOpenStory={handleOpenStoryStable}
                        onToggleBookmark={onToggleBookmark}
                        onPlayAudio={onPlayAudio}
                        onFilterSource={onFilterSource}
                        activeSourceFilter={activeSourceFilter}
                        isPlayingAudio={playingAudioId === item.id}
                        isFreshArrival={isStoryFreshArrival(item, freshArrivalIds)}
                      />
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div
              className={`grid grid-cols-1 gap-3.5 ${
                isSplitOpen ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {windowedItems.map((item, idx) => (
                <div
                  key={item.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(idx, el);
                    else rowRefs.current.delete(idx);
                  }}
                >
                  <NewsCardRich
                    item={item}
                    isFocused={focusedIndex === idx}
                    isSelected={selectedStoryId === item.id}
                    onOpenStory={handleOpenStoryStable}
                    onToggleBookmark={onToggleBookmark}
                    onPlayAudio={onPlayAudio}
                    onFilterSource={onFilterSource}
                    activeSourceFilter={activeSourceFilter}
                    isPlayingAudio={playingAudioId === item.id}
                    isFreshArrival={isStoryFreshArrival(item, freshArrivalIds)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      ) : density === 'headline_wire' ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          {windowedItems.map((item, idx) => (
            <React.Fragment key={item.id}>
              {dividerInfo.splitIndex === idx && (
                <div className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] px-3">
                  {renderNewDispatchesDivider(false)}
                </div>
              )}
              <div
                className="wire-outer-ticker-item"
                ref={(el) => {
                  if (el) rowRefs.current.set(idx, el);
                  else rowRefs.current.delete(idx);
                }}
              >
                <SwipeableRow
                  itemId={item.id}
                  sourceKey={getPublisherMeta(item.source).canonicalKey}
                  isBookmarked={Boolean(item.bookmarked)}
                  roundedClass="rounded-none"
                  onSwipeBookmark={handleSwipeBookmarkStable}
                  onSwipeMute={onMuteSource ? handleSwipeMuteStable : undefined}
                >
                  <NewsCardWire
                    item={item}
                    isFocused={focusedIndex === idx}
                    isSelected={selectedStoryId === item.id}
                    onOpenStory={handleOpenStoryStable}
                    onToggleBookmark={onToggleBookmark}
                    onFilterSource={onFilterSource}
                    activeSourceFilter={activeSourceFilter}
                    isFreshArrival={isStoryFreshArrival(item, freshArrivalIds)}
                  />
                </SwipeableRow>
              </div>
            </React.Fragment>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {windowedItems.map((item, idx) => (
            <React.Fragment key={item.id}>
              {dividerInfo.splitIndex === idx && renderNewDispatchesDivider(false)}
              <div
                className="wire-outer-compact-item"
                ref={(el) => {
                  if (el) rowRefs.current.set(idx, el);
                  else rowRefs.current.delete(idx);
                }}
              >
                <SwipeableRow
                  itemId={item.id}
                  sourceKey={getPublisherMeta(item.source).canonicalKey}
                  isBookmarked={Boolean(item.bookmarked)}
                  roundedClass="rounded-xl"
                  onSwipeBookmark={handleSwipeBookmarkStable}
                  onSwipeMute={onMuteSource ? handleSwipeMuteStable : undefined}
                >
                  <NewsCardCompact
                    item={item}
                    isFocused={focusedIndex === idx}
                    isSelected={selectedStoryId === item.id}
                    onOpenStory={handleOpenStoryStable}
                    onToggleBookmark={onToggleBookmark}
                    onPlayAudio={onPlayAudio}
                    onFilterSource={onFilterSource}
                    activeSourceFilter={activeSourceFilter}
                    isPlayingAudio={playingAudioId === item.id}
                    isFreshArrival={isStoryFreshArrival(item, freshArrivalIds)}
                  />
                </SwipeableRow>
              </div>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};
