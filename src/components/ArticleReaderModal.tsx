import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import { NewsItem, ExtractedArticlePayload } from '../types';
import { formatISTTime } from '../lib/timeUtils';
import { sanitizeNewsText, cleanFullContent } from '../lib/stringUtils';
import {
  getPublisherMeta,
  buildDeterministicBrief,
  formatCategoryLabel,
  extractMacroFigures,
} from '../lib/storyIntelligence';
import { getSafeExternalUrl } from '../lib/urlUtils';
import { speechController } from '../lib/speechController';
import {
  synthesizeClusterTextRankBrief,
  recordUserStoryAffinity,
} from '../lib/wireQuantEngine';
import {
  computeTimelineInformationGain,
  type TimelineDeltaInsight,
} from '../lib/livingBrainEngine';
import { triggerHaptic } from '../lib/haptics';
import {
  X,
  ExternalLink,
  Play,
  Pause,
  Bookmark,
  BookmarkCheck,
  Share2,
  Check,
  Layers,
  FileText,
  Flame,
  ShieldCheck,
  Clock,
  Tag,
  Zap,
  FileSearch,
  RefreshCw,
  History,
} from 'lucide-react';

const AUTO_EXTRACT_STORAGE_KEY = 'live_wire_auto_extract_v1';
const CLIENT_EXTRACT_CACHE_MAX = 150;
const CLIENT_EXTRACT_CACHE = new Map<string, ExtractedArticlePayload>();

function cacheExtractedClient(url: string, payload: ExtractedArticlePayload): void {
  if (CLIENT_EXTRACT_CACHE.has(url)) {
    CLIENT_EXTRACT_CACHE.delete(url);
  } else if (CLIENT_EXTRACT_CACHE.size >= CLIENT_EXTRACT_CACHE_MAX) {
    const oldest = CLIENT_EXTRACT_CACHE.keys().next().value;
    if (oldest) CLIENT_EXTRACT_CACHE.delete(oldest);
  }
  CLIENT_EXTRACT_CACHE.set(url, payload);
}

function isExtractableArticleUrl(rawUrl?: string): boolean {
  if (!rawUrl || rawUrl === '#') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'news.google.com' &&
      /\/(?:rss\/)?articles\/[A-Za-z0-9_-]+/i.test(parsed.pathname)
    ) {
      return true;
    }
    if (
      host === 'google.com' ||
      host === 'www.google.com' ||
      host === 'news.google.com' ||
      host.endsWith('.google.com')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

interface ArticleReaderModalProps {
  item: NewsItem | null;
  isOpen: boolean;
  onClose: () => void;
  onToggleBookmark: (id: string) => void;
  allRiverItems: NewsItem[];
  rawRiverItems?: NewsItem[];
  watchlistKeywords?: string[];
  onSelectRelatedStory: (item: NewsItem) => void;
}

export const ArticleReaderModal: React.FC<ArticleReaderModalProps> = ({
  item: propItem,
  isOpen,
  onClose,
  onToggleBookmark,
  allRiverItems,
  rawRiverItems,
  watchlistKeywords = [],
  onSelectRelatedStory,
}) => {
  const lastValidItemRef = useRef<NewsItem | null>(propItem);
  if (propItem) {
    lastValidItemRef.current = propItem;
  }
  const item = propItem || lastValidItemRef.current;
  const drawerOpen = isOpen && Boolean(item);
  const wasAlreadyOpenRef = useRef<boolean>(false);
  const [activeTab, setActiveTab] = useState<'brief' | 'sources'>('brief');
  const [sourceSortOrder, setSourceSortOrder] = useState<'evolution' | 'latest'>('evolution');
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [extractedArticle, setExtractedArticle] = useState<ExtractedArticlePayload | null>(null);
  const [isExtracting, setIsExtracting] = useState<boolean>(false);
  const [autoExtractEnabled, setAutoExtractEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_EXTRACT_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const activeExtractUrlRef = useRef<string>('');
  const [isMobileSheet, setIsMobileSheet] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);
  const [dragOffsetX, setDragOffsetX] = useState<number>(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState<boolean>(false);
  const [isDrawerSettled, setIsDrawerSettled] = useState<boolean>(false);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const gestureStartRef = useRef<{ x: number; y: number; axis: 'none' | 'x' | 'y'; allowY: boolean }>({
    x: 0,
    y: 0,
    axis: 'none',
    allowY: false,
  });

  useLayoutEffect(() => {
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
  }, [item?.id, isOpen, activeTab]);

  useEffect(() => {
    if (!isOpen) {
      wasAlreadyOpenRef.current = false;
      const resetTimer = window.setTimeout(() => {
        setIsDrawerSettled(false);
      }, 320);
      return () => window.clearTimeout(resetTimer);
    }
    if (wasAlreadyOpenRef.current) {
      setIsDrawerSettled(true);
      return;
    }
    wasAlreadyOpenRef.current = true;
    setIsDrawerSettled(false);
    const settleTimer = window.setTimeout(() => {
      setIsDrawerSettled(true);
    }, 180);
    return () => window.clearTimeout(settleTimer);
  }, [isOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobileSheet(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  const handleSheetTouchStart = useCallback(
    (e: React.TouchEvent, allowY: boolean) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      gestureStartRef.current = { x: t.clientX, y: t.clientY, axis: 'none', allowY };
    },
    []
  );

  const handleSheetTouchMove = useCallback((e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const g = gestureStartRef.current;
    const t = e.touches[0];
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;

    if (g.axis === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      const scrollTop = bodyScrollRef.current?.scrollTop ?? 0;
      if (g.allowY && scrollTop <= 0 && dy > Math.abs(dx) && dy > 0) {
        g.axis = 'y';
        setIsDraggingSheet(true);
      } else if (dx > Math.abs(dy) * 1.5 && dx > 14 && (g.allowY || Math.abs(dy) < 10)) {
        g.axis = 'x';
        setIsDraggingSheet(true);
      } else {
        return;
      }
    }

    if (g.axis === 'y' && dy > 0) {
      setDragOffsetY(dy);
    } else if (g.axis === 'x' && dx > 0) {
      setDragOffsetX(dx);
    }
  }, []);

  const handleSheetTouchEnd = useCallback(() => {
    const g = gestureStartRef.current;
    const shouldCloseY = g.axis === 'y' && dragOffsetY > 90;
    const shouldCloseX = g.axis === 'x' && dragOffsetX > 85;
    setIsDraggingSheet(false);
    setDragOffsetY(0);
    setDragOffsetX(0);
    gestureStartRef.current = { x: 0, y: 0, axis: 'none', allowY: false };

    if (shouldCloseY || shouldCloseX) {
      triggerHaptic('light');
      speechController.stop('reader');
      onClose();
    }
  }, [dragOffsetY, dragOffsetX, onClose]);

  const cleanTitle = item ? sanitizeNewsText(item.title) : '';
  const cleanedFullText = item ? cleanFullContent(item.fullContent || item.summary) : '';

  const directWebpageUrl = item
    ? getSafeExternalUrl(item.url, cleanTitle, item.source)
    : '';
  const resolvedExternalUrl =
    extractedArticle?.url && !extractedArticle.url.includes('news.google.com')
      ? getSafeExternalUrl(extractedArticle.url, cleanTitle, item?.source || '')
      : directWebpageUrl;
  const canExtract = Boolean(item && isExtractableArticleUrl(item.url));

  const deterministicBrief = useMemo(() => {
    if (!item) return null;
    return buildDeterministicBrief(item, allRiverItems);
  }, [item, allRiverItems]);

  const textRankSynthesis = useMemo(() => {
    if (!item || !isDrawerSettled) return null;
    const clustered = item.clusteredSources || [];
    const lookupPool = rawRiverItems && rawRiverItems.length > 0 ? rawRiverItems : allRiverItems;
    const byId = new Map<string, NewsItem>();
    for (let i = 0; i < lookupPool.length; i++) {
      byId.set(lookupPool[i].id, lookupPool[i]);
    }
    const corroboratingItems: NewsItem[] = clustered.map((src) => {
      const fullMatch = byId.get(src.id);
      if (fullMatch) return fullMatch;
      return {
        id: src.id,
        title: src.title,
        summary: '',
        fullContent: '',
        source: src.source,
        category: item.category,
        urgency: item.urgency,
        timestamp: src.timestamp,
        publishedAt: src.publishedAt,
        url: src.url,
        readTime: '1 min read',
        isGoogleNews: src.isGoogleNews,
      };
    });
    const activeExtractedParagraphs =
      extractedArticle &&
      extractedArticle.url === item.url?.trim() &&
      extractedArticle.paragraphs.length >= 2
        ? extractedArticle.paragraphs
        : undefined;
    return synthesizeClusterTextRankBrief(item, corroboratingItems, {
      extractedParagraphs: activeExtractedParagraphs,
      watchlistKeywords,
    });
  }, [item, isDrawerSettled, rawRiverItems, allRiverItems, extractedArticle, watchlistKeywords]);

  const handleToggleAutoExtract = useCallback(() => {
    setAutoExtractEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AUTO_EXTRACT_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleExtractArticle = useCallback(async () => {
    const rawUrl = item?.url?.trim();
    if (!rawUrl || !isExtractableArticleUrl(rawUrl)) return;

    const cached = CLIENT_EXTRACT_CACHE.get(rawUrl);
    if (cached) {
      setExtractedArticle(cached);
      return;
    }

    activeExtractUrlRef.current = rawUrl;
    setIsExtracting(true);
    try {
      const res = await fetch(`/api/article/extract?url=${encodeURIComponent(rawUrl)}`);
      const payload = (await res.json()) as ExtractedArticlePayload;
      if (payload && payload.success) {
        cacheExtractedClient(rawUrl, payload);
        if (item) {
          recordUserStoryAffinity(item, 1.4);
        }
        if (activeExtractUrlRef.current === rawUrl) {
          setExtractedArticle(payload);
        }
      } else if (activeExtractUrlRef.current === rawUrl) {
        setExtractedArticle({
          success: true,
          url: rawUrl,
          paragraphs: [],
          wordCount: 0,
          readTimeMinutes: 1,
          isPartialOrPaywalled: true,
        });
      }
    } catch {
      if (activeExtractUrlRef.current === rawUrl) {
        setExtractedArticle({
          success: true,
          url: rawUrl,
          paragraphs: [],
          wordCount: 0,
          readTimeMinutes: 1,
          isPartialOrPaywalled: true,
        });
      }
    } finally {
      if (activeExtractUrlRef.current === rawUrl) {
        setIsExtracting(false);
      }
    }
  }, [item]);

  useEffect(() => {
    const unsubscribe = speechController.subscribe((snap) => {
      setIsPlayingAudio(
        Boolean(item) &&
          snap.owner === 'reader' &&
          snap.itemId === item?.id &&
          snap.status === 'playing'
      );
    });
    return () => {
      unsubscribe();
    };
  }, [item?.id]);

  useEffect(() => {
    return () => {
      speechController.stop('reader');
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !item) {
      speechController.stop('reader');
      return;
    }
    const affinityTimer = window.setTimeout(() => {
      recordUserStoryAffinity(item, 1.0);
    }, 220);
    setActiveTab('brief');
    speechController.stop('reader');
    const rawUrl = item.url?.trim() || '';
    activeExtractUrlRef.current = rawUrl;
    setIsExtracting(false);

    if (rawUrl && CLIENT_EXTRACT_CACHE.has(rawUrl)) {
      setExtractedArticle(CLIENT_EXTRACT_CACHE.get(rawUrl) || null);
    } else {
      setExtractedArticle(null);
      if (autoExtractEnabled && isExtractableArticleUrl(rawUrl)) {
        void handleExtractArticle();
      }
    }
    return () => {
      window.clearTimeout(affinityTimer);
    };
  }, [isOpen, item?.id, item?.url, autoExtractEnabled, handleExtractArticle]);

  useEffect(() => {
    if (!isOpen || !item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName?.toUpperCase();
      if (
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.key === 'e' || e.key === 'E') && canExtract) {
        e.preventDefault();
        void handleExtractArticle();
      } else if ((e.key === 'o' || e.key === 'O') && resolvedExternalUrl) {
        e.preventDefault();
        window.open(resolvedExternalUrl, '_blank', 'noopener,noreferrer');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, item, canExtract, handleExtractArticle, resolvedExternalUrl]);

  const clusteredSources = item?.clusteredSources || [];
  const totalSources = item ? 1 + clusteredSources.length : 0;

  const formatElapsedTag = (mins: number) => {
    if (mins <= 0) return 'T+0m';
    if (mins < 60) return `T+${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `T+${h}h ${m}m` : `T+${h}h`;
  };

  const formatStepLabel = (mins: number) => {
    if (mins <= 0) return 'SAME MIN';
    if (mins < 60) return `+${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `+${h}h ${m}m` : `+${h}h`;
  };

  const rawMatrixEntries = useMemo(() => {
    if (!item) return [];
    return [
      {
        id: item.id,
        source: item.source,
        title: cleanTitle,
        url: directWebpageUrl,
        timestamp: item.timestamp,
        publishedAt: item.publishedAt,
        isGoogleNews: item.isGoogleNews,
        isPrimary: true,
      },
      ...(item.clusteredSources || []).map((src) => ({
        id: src.id,
        source: src.source,
        title: sanitizeNewsText(src.title),
        url: getSafeExternalUrl(src.url, src.title, src.source),
        timestamp: src.timestamp,
        publishedAt: src.publishedAt,
        isGoogleNews: src.isGoogleNews,
        isPrimary: false,
      })),
    ];
  }, [item, cleanTitle, directWebpageUrl]);

  const chronologicalMatrix = useMemo(
    () =>
      [...rawMatrixEntries].sort(
        (a, b) =>
          (new Date(b.publishedAt).getTime() || 0) -
          (new Date(a.publishedAt).getTime() || 0)
      ),
    [rawMatrixEntries]
  );

  const riverStoryById = useMemo(() => {
    const map = new Map<string, NewsItem>();
    if (!isDrawerSettled) return map;
    const pool = rawRiverItems && rawRiverItems.length > 0 ? rawRiverItems : allRiverItems;
    for (const story of pool) {
      map.set(story.id, story);
    }
    return map;
  }, [isDrawerSettled, rawRiverItems, allRiverItems]);

  const evolutionTimeline = useMemo(() => {
    if (!item || !isDrawerSettled || totalSources < 2) {
      return { entries: [], spanLabel: '', originSource: '', latestSource: '' };
    }
    const asc = [...rawMatrixEntries].sort(
      (a, b) =>
        (new Date(a.publishedAt).getTime() || 0) -
        (new Date(b.publishedAt).getTime() || 0)
    );
    const originTs = new Date(asc[0]?.publishedAt || 0).getTime() || 0;
    const latestTs = new Date(asc[asc.length - 1]?.publishedAt || 0).getTime() || originTs;
    const totalSpanMin = Math.max(0, Math.round((latestTs - originTs) / 60000));
    const spanLabel =
      totalSpanMin < 1
        ? `${totalSources} wires within 1 min`
        : totalSpanMin < 60
        ? `${totalSources} wires across ${totalSpanMin} ${totalSpanMin === 1 ? 'min' : 'mins'}`
        : `${totalSources} wires across ${Math.floor(totalSpanMin / 60)}h ${totalSpanMin % 60}m`;

    const deltaMap = computeTimelineInformationGain(
      asc.map((entry) => {
        const matched = entry.id === item.id ? item : riverStoryById.get(entry.id) || null;
        return {
          id: entry.id,
          title: entry.title,
          summary: matched?.summary || '',
          source: entry.source,
        };
      }),
      extractMacroFigures
    );

    const entries = asc.map((entry, idx) => {
      const currTs = new Date(entry.publishedAt).getTime() || originTs;
      const prevTs = idx > 0 ? new Date(asc[idx - 1].publishedAt).getTime() || originTs : currTs;
      const deltaFromOriginMin = Math.max(0, Math.round((currTs - originTs) / 60000));
      const deltaFromPrevMin = Math.max(0, Math.round((currTs - prevTs) / 60000));
      const isCurrent = entry.id === item.id;
      const matchedStory = isCurrent ? item : riverStoryById.get(entry.id) || null;
      const deltaInsight: TimelineDeltaInsight | null = deltaMap.get(entry.id) || null;
      return {
        ...entry,
        isOrigin: idx === 0,
        isLatest: idx === asc.length - 1,
        isCurrent,
        matchedStory,
        deltaInsight,
        deltaFromOriginMin,
        deltaFromPrevMin,
        elapsedTag: formatElapsedTag(deltaFromOriginMin),
        stepLabel: idx === 0 ? 'ORIGIN WIRE · T+0m' : formatStepLabel(deltaFromPrevMin),
      };
    });

    return {
      entries,
      spanLabel,
      originSource: asc[0]?.source || '',
      latestSource: asc[asc.length - 1]?.source || '',
    };
  }, [item, isDrawerSettled, rawMatrixEntries, totalSources, riverStoryById]);

  const pubMeta = item ? getPublisherMeta(item.source) : null;

  const hasFullExtractedBody = Boolean(
    extractedArticle &&
      !extractedArticle.isPartialOrPaywalled &&
      extractedArticle.paragraphs.length >= 2
  );

  const getReaderSpeechText = () => {
    if (!item || !deterministicBrief) return '';
    if (extractedArticle && extractedArticle.paragraphs.length >= 2) {
      return `${cleanTitle}. From ${item.source}. ${extractedArticle.paragraphs.join(' ')}`;
    }
    return `${cleanTitle}. From ${item.source}. ${deterministicBrief.leadDispatch} ${deterministicBrief.corroboration.summary}`;
  };

  const toggleSpeech = () => {
    if (!item) return;
    if (isPlayingAudio) {
      speechController.stop('reader');
    } else {
      speechController.speak({
        owner: 'reader',
        itemId: item.id,
        text: getReaderSpeechText(),
        rate: playbackRate,
      });
    }
  };

  const handleRateChange = (newRate: number) => {
    setPlaybackRate(newRate);
    if (isPlayingAudio && item) {
      speechController.speak({
        owner: 'reader',
        itemId: item.id,
        text: getReaderSpeechText(),
        rate: newRate,
      });
    }
  };

  const handleShare = () => {
    if (!resolvedExternalUrl) return;
    navigator.clipboard?.writeText(resolvedExternalUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <>
      {/* Mobile backdrop only; desktop keeps left live river fully interactive */}
      <div
        data-open={drawerOpen ? 'true' : 'false'}
        onClick={() => {
          speechController.stop('reader');
          onClose();
        }}
        className="wire-reader-backdrop fixed inset-0 z-40 bg-black/70 lg:hidden"
        aria-hidden="true"
      />

      {/* Persistent GPU-Composited Drawer Shell (0ms mount on click, locked 120 FPS slide) */}
      <aside
        role="complementary"
        aria-label="Dispatch Slide-Over Reader"
        aria-hidden={!drawerOpen}
        inert={!drawerOpen || undefined}
        data-open={drawerOpen ? 'true' : 'false'}
        data-dragging={isDraggingSheet ? 'true' : 'false'}
        onTouchStart={(e) => handleSheetTouchStart(e, false)}
        onTouchMove={handleSheetTouchMove}
        onTouchEnd={handleSheetTouchEnd}
        onTouchCancel={handleSheetTouchEnd}
        className="wire-reader-drawer fixed inset-x-0 bottom-0 top-auto z-50 h-[92dvh] w-full rounded-t-2xl border-t border-[var(--border-strong)] md:inset-y-0 md:left-auto md:right-0 md:h-[100dvh] md:w-[70%] md:rounded-none md:border-t-0 md:border-l md:shadow-[-16px_0_32px_-12px_rgba(0,0,0,0.45)] lg:w-[40%] lg:min-w-[440px] bg-[var(--bg-surface)] flex flex-col pwa-safe-drawer theme-surface overflow-hidden"
        style={{
          transform:
            dragOffsetY > 0
              ? `translate3d(0, ${dragOffsetY}px, 0)`
              : dragOffsetX > 0
              ? `translate3d(${dragOffsetX}px, 0, 0)`
              : undefined,
        }}
      >
        {item && deterministicBrief && pubMeta ? (
          <>
        {/* Mobile Drag Handle Pill */}
        <div
          onTouchStart={(e) => {
            e.stopPropagation();
            handleSheetTouchStart(e, true);
          }}
          className="md:hidden w-full flex justify-center pt-2 pb-1 bg-[var(--bg-elevated)] shrink-0 touch-none"
          aria-hidden="true"
        >
          <span className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>

        {/* Top Drawer Bar */}
        <div
          onTouchStart={(e) => {
            if (isMobileSheet) {
              e.stopPropagation();
              handleSheetTouchStart(e, true);
            }
          }}
          className="bg-[var(--bg-elevated)] px-4 py-2.5 md:py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-body font-semibold tabular-nums text-xs text-[var(--text-primary)] whitespace-nowrap">
              {formatISTTime(item.publishedAt, item.timestamp)}
            </span>

            <span className="text-[var(--border-strong)]">|</span>

            <span
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-body text-[11px] font-semibold text-[var(--text-primary)] border"
              style={{
                borderColor: pubMeta.borderColor,
                backgroundColor: pubMeta.bgTint,
              }}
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
            </span>

            {item.urgency === 'flash' && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)] bg-[var(--accent-urgent-soft)] border border-[var(--accent-urgent-border)]">
                <Flame className="w-3 h-3" />
                FLASH
              </span>
            )}

            {item.isSurge && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-warning)] bg-[var(--accent-warning-soft)] border border-[var(--accent-warning-border)]">
                <Zap className="w-3 h-3" />
                SURGE · {item.velocityWiresCount || totalSources}W/{item.surgeWindowMinutes || 1}m
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => onToggleBookmark(item.id)}
              className={`p-1.5 rounded-md border text-xs flex items-center gap-1 transition-colors cursor-pointer ${
                item.bookmarked
                  ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
              }`}
              title="Toggle Save (S)"
            >
              {item.bookmarked ? (
                <BookmarkCheck className="w-4 h-4" />
              ) : (
                <Bookmark className="w-4 h-4" />
              )}
            </button>

            <button
              onClick={handleShare}
              className="p-1.5 rounded-md bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
              title="Copy original link"
            >
              {copiedLink ? (
                <Check className="w-4 h-4 text-[var(--accent-positive)]" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
            </button>

            <button
              onClick={() => {
                speechController.stop('reader');
                onClose();
              }}
              className="p-1.5 rounded-md bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--accent-urgent)] border border-[var(--border-subtle)] hover:border-[var(--accent-urgent)] transition-colors cursor-pointer"
              title="Close reader (Esc)"
              aria-label="Close reader"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-Bar: Instant Tabs + Audio Controls */}
        <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-4 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-5 font-display text-[11px] font-extrabold uppercase tracking-wider">
            <button
              onClick={() => setActiveTab('brief')}
              className={`py-2.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'brief'
                  ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              DISPATCH BRIEF
            </button>
            <button
              onClick={() => setActiveTab('sources')}
              className={`py-2.5 border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'sources'
                  ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>SOURCE MATRIX</span>
              <span className="tabular-nums px-1.5 py-0.2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10px]">
                {totalSources}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={toggleSpeech}
              className={`font-display flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                isPlayingAudio
                  ? 'wire-accent-btn border-transparent'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
              }`}
            >
              {isPlayingAudio ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{isPlayingAudio ? 'PAUSE' : 'LISTEN'}</span>
            </button>

            <div className="hidden sm:flex items-center gap-0.5 bg-[var(--bg-elevated)] p-0.5 rounded border border-[var(--border-subtle)]">
              {[1.0, 1.25, 1.5].map((rate) => (
                <button
                  key={rate}
                  onClick={() => handleRateChange(rate)}
                  className={`px-1.5 py-0.5 rounded font-body text-[10px] font-semibold tabular-nums cursor-pointer ${
                    playbackRate === rate
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          ref={bodyScrollRef}
          className="p-5 overflow-y-auto overscroll-y-contain flex-1 space-y-5"
          style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
        >
          <div key={item.id} className="wire-story-crossfade space-y-5">
          {activeTab === 'brief' ? (
            <>
              {/* Headline */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 font-display text-[10px] font-extrabold text-[var(--text-muted)] uppercase tracking-wider">
                  <span>[{formatCategoryLabel(item.category)}]</span>
                  {item.location && (
                    <>
                      <span>·</span>
                      <span>{item.location}</span>
                    </>
                  )}
                  {item.matchedWatchlist && item.matchedWatchlist.length > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-[var(--accent-urgent)]">
                        WATCHLIST: {item.matchedWatchlist.join(', ')}
                      </span>
                    </>
                  )}
                </div>

                <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-snug break-words">
                  {cleanTitle}
                </h2>

                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                  <a
                    href={resolvedExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-display inline-flex items-center gap-2 px-4 py-2 rounded-lg wire-accent-btn text-[11px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    <span>OPEN ORIGINAL DISPATCH</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <span className="font-body text-[11px] font-medium text-[var(--text-muted)]">
                    via {item.source}
                  </span>
                </div>
              </div>

              {/* 3-Point Deterministic Wire Intelligence Card (Instant <1ms) */}
              <section className="rounded-xl overflow-hidden border border-[var(--accent-primary-border)] bg-[var(--bg-elevated)]">
                <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 bg-[var(--bg-surface)]">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-md wire-accent-btn flex items-center justify-center">
                      <ShieldCheck className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h3 className="font-display text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-primary)]">
                        DETERMINISTIC WIRE INTELLIGENCE
                      </h3>
                      <p className="font-body text-[10px] font-medium text-[var(--text-muted)]">
                        Instant 3-Point Desk Verification · Zero Latency
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  {/* 01 Lead Dispatch */}
                  <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--accent-primary-border)] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-primary)]">
                        01 · LEAD DISPATCH
                      </span>
                      {textRankSynthesis && textRankSynthesis.rankedPoints.length >= 1 && (
                        <span className="font-display text-[9px] font-extrabold uppercase tracking-wider tabular-nums px-1.5 py-0.5 rounded bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)]">
                          TEXTRANK · {textRankSynthesis.wiresSynthesizedCount}{' '}
                          {textRankSynthesis.wiresSynthesizedCount === 1 ? 'WIRE' : 'WIRES'}
                        </span>
                      )}
                    </div>
                    <p className="font-body text-xs sm:text-[13px] font-semibold text-[var(--text-primary)] leading-relaxed">
                      {deterministicBrief.leadDispatch}
                    </p>
                    {textRankSynthesis && textRankSynthesis.rankedPoints.length >= 2 && (
                      <ul className="space-y-1.5 pt-1.5 border-t border-[var(--border-subtle)]">
                        {textRankSynthesis.rankedPoints.slice(0, 3).map((pt, idx) => (
                          <li
                            key={`${pt.source}-${idx}`}
                            className="font-body text-[12px] text-[var(--text-secondary)] leading-relaxed flex items-start gap-2"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] shrink-0 mt-1.5"
                              aria-hidden="true"
                            />
                            <span className="min-w-0">
                              <span>{pt.text}</span>{' '}
                              <span className="font-display text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)] whitespace-nowrap">
                                [{pt.source}]
                              </span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* 02 Corroboration & Coverage */}
                  <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-positive)]">
                        02 · CORROBORATION &amp; COVERAGE
                      </span>
                      <span className="font-display text-[10px] font-extrabold tabular-nums text-[var(--text-muted)]">
                        {deterministicBrief.corroboration.sourceCount}{' '}
                        {deterministicBrief.corroboration.sourceCount === 1 ? 'WIRE' : 'WIRES'}
                      </span>
                    </div>
                    <p className="font-body text-xs sm:text-[13px] font-normal text-[var(--text-secondary)] leading-relaxed">
                      {deterministicBrief.corroboration.summary}
                    </p>
                  </div>

                  {/* 03 Desk Classification */}
                  <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5">
                    <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-warning)]">
                      03 · DESK CLASSIFICATION
                    </div>
                    <p className="font-body text-xs sm:text-[13px] font-normal text-[var(--text-secondary)] leading-relaxed">
                      {deterministicBrief.deskClassification.signalReason}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="font-display text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                        URGENCY: {deterministicBrief.deskClassification.urgency}
                      </span>
                      <span className="font-display text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                        DESK: {deterministicBrief.deskClassification.categoryLabel}
                      </span>
                      <span className="font-display text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                        REGION: {deterministicBrief.deskClassification.locationLabel}
                      </span>
                      {(item.signalTags || []).map((sig) => (
                        <span
                          key={sig}
                          className="font-display text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] text-[var(--accent-primary)]"
                        >
                          {sig}
                        </span>
                      ))}
                      {(item.extractedFigures || []).map((fig) => (
                        <span
                          key={fig}
                          className="font-body text-[11px] font-bold tabular-nums px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--accent-primary)]"
                        >
                          {fig}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Developing Story Evolution Timeline (Shown automatically when 2+ wires corroborate) */}
              {totalSources >= 2 && evolutionTimeline.entries.length >= 2 && (
                <section className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)]">
                    <div className="flex items-center gap-2">
                      <History className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                      <h3 className="font-display text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-primary)]">
                        DEVELOPING STORY TIMELINE
                      </h3>
                    </div>
                    <span className="font-display text-[10px] font-extrabold uppercase tracking-wider tabular-nums px-2 py-0.5 rounded bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)]">
                      {evolutionTimeline.spanLabel}
                    </span>
                  </div>

                  {/* Origin -> Latest progression strip */}
                  <div className="px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 flex items-center gap-2 text-[10px] font-body text-[var(--text-muted)]">
                    <span className="font-display font-bold uppercase tracking-wider text-[var(--accent-positive)] truncate max-w-[40%]">
                      {evolutionTimeline.originSource}
                    </span>
                    <div className="flex-1 flex items-center gap-1 min-w-[36px]" aria-hidden="true">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-positive)] shrink-0" />
                      <span className="h-[2px] flex-1 bg-gradient-to-r from-[var(--accent-positive)] via-[var(--accent-primary)] to-[var(--accent-warning)] rounded-full opacity-70" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-warning)] shrink-0" />
                    </div>
                    <span className="font-display font-bold uppercase tracking-wider text-[var(--accent-warning)] truncate max-w-[40%]">
                      {evolutionTimeline.latestSource}
                    </span>
                  </div>

                  <div className="p-4">
                    <ol className="relative border-l-2 border-[var(--border-strong)] ml-2.5 pl-4 space-y-3">
                      {evolutionTimeline.entries.map((node) => {
                        const meta = getPublisherMeta(node.source);
                        const canSwitchInApp = Boolean(node.matchedStory && !node.isCurrent);
                        return (
                          <li key={node.id} className="relative">
                            <span
                              className={`absolute -left-[22px] top-2 w-2.5 h-2.5 rounded-full border-2 border-[var(--bg-elevated)] ${
                                node.isCurrent ? 'ring-2 ring-[var(--accent-primary)]' : ''
                              }`}
                              style={{ backgroundColor: meta.dotColor }}
                              aria-hidden="true"
                            />
                            <div
                              className={`rounded-lg px-2.5 py-2 -mx-1.5 border transition-colors ${
                                node.isCurrent
                                  ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary-border)]'
                                  : 'border-transparent hover:bg-[var(--bg-hover)] hover:border-[var(--border-subtle)]'
                              }`}
                            >
                              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                <span className="font-body text-[10px] font-semibold tabular-nums text-[var(--text-muted)]">
                                  {formatISTTime(node.publishedAt, node.timestamp)}
                                </span>
                                <span
                                  className={`font-display text-[9px] font-extrabold uppercase tracking-wider tabular-nums px-1.5 py-0.5 rounded border ${
                                    node.isOrigin
                                      ? 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                                      : node.isLatest
                                      ? 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-[var(--accent-warning-border)]'
                                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                                  }`}
                                >
                                  {node.isOrigin
                                    ? node.stepLabel
                                    : node.isLatest
                                    ? `${node.elapsedTag} · LATEST UPDATE`
                                    : `${node.elapsedTag} · ${node.stepLabel}`}
                                </span>
                                {!node.isOrigin && node.deltaInsight && (
                                  <span
                                    className={`font-display text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border max-w-full truncate ${
                                      node.deltaInsight.kind === 'reversal'
                                        ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                                        : node.deltaInsight.kind === 'new_data'
                                        ? 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                                        : node.deltaInsight.kind === 'new_angle'
                                        ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                                        : 'text-[var(--text-muted)] bg-[var(--bg-surface)] border-[var(--border-subtle)] opacity-80'
                                    }`}
                                    title={node.deltaInsight.badgeLabel}
                                  >
                                    {node.deltaInsight.badgeLabel}
                                  </span>
                                )}
                                {node.isCurrent && (
                                  <span className="font-display text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]">
                                    READING
                                  </span>
                                )}
                                <span className="font-display text-[10px] font-extrabold text-[var(--text-primary)]">
                                  {node.source}
                                </span>
                              </div>

                              <div className="flex items-start justify-between gap-2">
                                {canSwitchInApp && node.matchedStory ? (
                                  <button
                                    type="button"
                                    onClick={() => onSelectRelatedStory(node.matchedStory!)}
                                    className="text-left font-body text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-primary)] leading-snug transition-colors cursor-pointer flex-1 min-w-0"
                                    title={`Read ${node.source}'s dispatch in reader`}
                                  >
                                    {node.title}
                                  </button>
                                ) : (
                                  <a
                                    href={node.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`font-body text-xs font-semibold leading-snug transition-colors flex-1 min-w-0 ${
                                      node.isCurrent
                                        ? 'text-[var(--text-primary)]'
                                        : 'text-[var(--text-secondary)] hover:text-[var(--accent-primary)]'
                                    }`}
                                  >
                                    {node.title}
                                  </a>
                                )}
                                <a
                                  href={node.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-surface)] transition-colors shrink-0"
                                  title={`Open ${node.source} article`}
                                  aria-label={`Open ${node.source} article`}
                                >
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                </section>
              )}

              {/* RSS Dispatch Full Available Text + On-Demand Zero-AI Full-Article Extractor */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    <span>FULL WIRE DISPATCH</span>
                  </h3>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleAutoExtract}
                      aria-pressed={autoExtractEnabled}
                      className={`font-display px-2 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                        autoExtractEnabled
                          ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                      }`}
                      title="Automatically extract full article body when opening a dispatch"
                    >
                      AUTO-EXTRACT: {autoExtractEnabled ? 'ON' : 'OFF'}
                    </button>

                    {canExtract && (
                      <button
                        type="button"
                        onClick={() => void handleExtractArticle()}
                        disabled={isExtracting}
                        className="font-display inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider wire-accent-btn transition-colors cursor-pointer disabled:opacity-60"
                        title="Extract full clean article text (Shortcut: E)"
                      >
                        {isExtracting ? (
                          <RefreshCw className="w-3 h-3 animate-spin" />
                        ) : (
                          <FileSearch className="w-3 h-3" />
                        )}
                        <span>
                          {isExtracting
                            ? 'EXTRACTING...'
                            : hasFullExtractedBody
                            ? 'EXTRACTED (E)'
                            : 'EXTRACT FULL ARTICLE'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {extractedArticle && (
                  <div className="flex flex-wrap items-center gap-2">
                    {hasFullExtractedBody ? (
                      <span className="font-display inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border border-[var(--accent-positive-border)] tabular-nums">
                        FULL DISPATCH EXTRACTED · {extractedArticle.wordCount} WORDS ·{' '}
                        {extractedArticle.readTimeMinutes} MIN READ
                        {extractedArticle.byline ? ` · BY ${extractedArticle.byline}` : ''}
                      </span>
                    ) : (
                      <span className="font-display inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                        PUBLISHER SUMMARY ONLY (PAYWALL / PROTECTED)
                      </span>
                    )}
                  </div>
                )}

                {extractedArticle && extractedArticle.paragraphs.length >= 2 ? (
                  <div className="space-y-3.5 font-body text-[13.5px] sm:text-[14px] font-normal text-[var(--text-primary)]/90 leading-relaxed break-words">
                    {extractedArticle.paragraphs.map((para, idx) => (
                      <p key={idx}>{para}</p>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3 font-body text-xs sm:text-[13.5px] font-normal text-[var(--text-secondary)] leading-relaxed break-words">
                    {cleanedFullText
                      .split('\n\n')
                      .filter((p) => p.trim().length > 0)
                      .map((para, idx) => (
                        <p key={idx}>{para}</p>
                      ))}
                  </div>
                )}

                {item.tags && item.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2">
                    <Tag className="w-3 h-3 text-[var(--text-muted)]" />
                    {item.tags.slice(0, 6).map((tag) => (
                      <span
                        key={tag}
                        className="font-body text-[11px] font-medium px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* Related Dispatches */}
              {deterministicBrief.relatedDispatches.length > 0 && (
                <section className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5">
                  <h3 className="font-display text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                    RELATED DISPATCHES ON WIRE
                  </h3>
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-lg overflow-hidden bg-[var(--bg-elevated)]">
                    {deterministicBrief.relatedDispatches.map((rel) => (
                      <button
                        key={rel.id}
                        onClick={() => onSelectRelatedStory(rel)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--bg-hover)] transition-colors space-y-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 font-body text-[10px]">
                          <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatISTTime(rel.publishedAt, rel.timestamp)}
                          </span>
                          <span className="font-medium text-[var(--text-muted)]">
                            · {rel.source}
                          </span>
                        </div>
                        <div className="font-display text-xs font-bold text-[var(--text-primary)] line-clamp-2 leading-snug">
                          {sanitizeNewsText(rel.title)}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : (
            /* SOURCE MATRIX TAB */
            <div className="space-y-4">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[var(--accent-primary)]" />
                    <h3 className="font-display font-extrabold text-xs uppercase tracking-wider text-[var(--text-primary)]">
                      COVERAGE ACROSS{' '}
                      <span className="tabular-nums">{totalSources}</span>{' '}
                      {totalSources === 1 ? 'WIRE' : 'WIRES'}
                    </h3>
                  </div>
                  <span className="font-body text-[11px] font-medium text-[var(--text-muted)]">
                    {totalSources >= 2 && evolutionTimeline.spanLabel
                      ? evolutionTimeline.spanLabel
                      : 'Chronological comparison'}
                  </span>
                </div>
                <p className="font-body text-xs text-[var(--text-secondary)]">
                  Compare headline framing and publication timestamps across every corroborating publisher carrying this dispatch.
                </p>

                {totalSources >= 2 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSourceSortOrder('evolution')}
                      className={`font-display px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                        sourceSortOrder === 'evolution'
                          ? 'wire-accent-btn border-transparent'
                          : 'bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      EVOLUTION TIMELINE (OLDEST → NEWEST)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSourceSortOrder('latest')}
                      className={`font-display px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                        sourceSortOrder === 'latest'
                          ? 'wire-accent-btn border-transparent'
                          : 'bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      LATEST FIRST
                    </button>
                  </div>
                )}
              </div>

              {totalSources >= 2 && sourceSortOrder === 'evolution' ? (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
                  <ol className="relative border-l-2 border-[var(--border-strong)] ml-2.5 pl-4 space-y-3.5">
                    {evolutionTimeline.entries.map((entry) => {
                      const meta = getPublisherMeta(entry.source);
                      const canSwitchInApp = Boolean(entry.matchedStory && !entry.isCurrent);
                      return (
                        <li key={entry.id} className="relative">
                          <span
                            className={`absolute -left-[22px] top-2 w-2.5 h-2.5 rounded-full border-2 border-[var(--bg-elevated)] ${
                              entry.isCurrent ? 'ring-2 ring-[var(--accent-primary)]' : ''
                            }`}
                            style={{ backgroundColor: meta.dotColor }}
                            aria-hidden="true"
                          />
                          <div
                            className={`flex items-start justify-between gap-3 rounded-lg p-2 -mx-2 border transition-colors ${
                              entry.isCurrent
                                ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary-border)]'
                                : 'border-transparent hover:bg-[var(--bg-hover)] hover:border-[var(--border-subtle)]'
                            }`}
                          >
                            <div className="min-w-0 space-y-1.5 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 font-body text-[11px]">
                                <span className="font-bold text-[var(--text-primary)]">
                                  {entry.source}
                                </span>
                                <span
                                  className={`font-display text-[9px] font-extrabold uppercase tracking-wider tabular-nums px-1.5 py-0.5 rounded border ${
                                    entry.isOrigin
                                      ? 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                                      : entry.isLatest
                                      ? 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-[var(--accent-warning-border)]'
                                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                                  }`}
                                >
                                  {entry.isOrigin
                                    ? entry.stepLabel
                                    : entry.isLatest
                                    ? `${entry.elapsedTag} · LATEST UPDATE`
                                    : `${entry.elapsedTag} · ${entry.stepLabel}`}
                                </span>
                                {!entry.isOrigin && entry.deltaInsight && (
                                  <span
                                    className={`font-display text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border max-w-full truncate ${
                                      entry.deltaInsight.kind === 'reversal'
                                        ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                                        : entry.deltaInsight.kind === 'new_data'
                                        ? 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                                        : entry.deltaInsight.kind === 'new_angle'
                                        ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                                        : 'text-[var(--text-muted)] bg-[var(--bg-surface)] border-[var(--border-subtle)] opacity-80'
                                    }`}
                                    title={entry.deltaInsight.badgeLabel}
                                  >
                                    {entry.deltaInsight.badgeLabel}
                                  </span>
                                )}
                                {entry.isCurrent && (
                                  <span className="font-display text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]">
                                    READING
                                  </span>
                                )}
                                {entry.isGoogleNews && (
                                  <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded font-display text-[9px] font-extrabold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)]">
                                    G
                                  </span>
                                )}
                                <span className="font-semibold tabular-nums text-[var(--text-muted)] inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {formatISTTime(entry.publishedAt, entry.timestamp)}
                                </span>
                              </div>
                              {canSwitchInApp && entry.matchedStory ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectRelatedStory(entry.matchedStory!)}
                                  className="text-left font-display text-xs sm:text-[13px] font-bold text-[var(--text-primary)] hover:text-[var(--accent-primary)] leading-snug transition-colors cursor-pointer"
                                  title={`Read ${entry.source}'s dispatch in reader`}
                                >
                                  {entry.title}
                                </button>
                              ) : (
                                <p className="font-display text-xs sm:text-[13px] font-bold text-[var(--text-primary)] leading-snug">
                                  {entry.title}
                                </p>
                              )}
                            </div>
                            <a
                              href={entry.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-surface)] transition-colors shrink-0"
                              title={`Open ${entry.source} article`}
                              aria-label={`Open ${entry.source} article`}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-elevated)]">
                  {chronologicalMatrix.map((entry) => {
                    const meta = getPublisherMeta(entry.source);
                    return (
                      <a
                        key={entry.id}
                        href={entry.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-hover)] transition-colors"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2 font-body text-[11px]">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: meta.dotColor }}
                            />
                            <span className="font-bold text-[var(--text-primary)]">
                              {entry.source}
                            </span>
                            {entry.isPrimary && (
                              <span className="font-display text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)]">
                                LEAD WIRE
                              </span>
                            )}
                            {entry.isGoogleNews && (
                              <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded font-display text-[9px] font-extrabold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)]">
                                G
                              </span>
                            )}
                            <span className="font-semibold tabular-nums text-[var(--text-muted)] inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatISTTime(entry.publishedAt, entry.timestamp)}
                            </span>
                          </div>
                          <p className="font-display text-xs sm:text-[13px] font-bold text-[var(--text-primary)] leading-snug">
                            {entry.title}
                          </p>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-1" />
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          </div>
        </div>
          </>
        ) : null}
      </aside>
    </>
  );
};
