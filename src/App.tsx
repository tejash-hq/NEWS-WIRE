import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  NewsItem,
  ViewDensity,
  RiverFilterState,
  SourceHealthEntry,
  ThemeId,
  ThemeMode,
} from './types';
import { MarketTickerBar } from './components/MarketTickerBar';
import { Header } from './components/Header';
import { RiverStatsBanner } from './components/RiverStatsBanner';
import { TopicFilters } from './components/TopicFilters';
import { NewsRiverList } from './components/NewsRiverList';
import { ArticleReaderModal } from './components/ArticleReaderModal';
import { WireDigestModal } from './components/WireDigestModal';
import { BookmarksModal } from './components/BookmarksModal';
import { AudioPlayerGlobal } from './components/AudioPlayerGlobal';
import { INITIAL_NEWS_RIVER } from './data/mockNewsRiver';
import {
  processNewsRiver,
  matchesMarketSubFilter,
  getPublisherMeta,
  isEnglishOnlyItem,
} from './lib/storyIntelligence';
import { speechController } from './lib/speechController';
import {
  loadThemePrefs,
  applyThemeToDom,
  saveThemePrefs,
} from './lib/themeConfig';

const DEFAULT_WATCHLIST_KEYWORDS = ['RBI', 'Nifty', 'SEBI', 'Supreme Court', 'ISRO', 'Chennai'];
const LAST_SEEN_STORAGE_KEY = 'live_wire_last_seen_ts';
const MUTED_SOURCES_STORAGE_KEY = 'live_wire_muted_sources';
const SAVED_SNAPSHOTS_STORAGE_KEY = 'live_wire_saved_snapshots_v1';
const LEGACY_BOOKMARKS_STORAGE_KEY = 'news_river_bookmarks';
const RIVER_CACHE_STORAGE_KEY = 'live_wire_cached_river_v2';
const MAX_CACHED_RIVER_ITEMS = 120;
const MAX_CLIENT_RIVER_ITEMS = 1500;
const MAX_SAVED_SNAPSHOTS = 200;
const DELTA_POLL_INTERVAL_MS = 25000;

function toCompactSnapshot(item: NewsItem): NewsItem {
  return {
    ...item,
    fullContent: (item.fullContent || item.summary || '').slice(0, 2500),
    bookmarked: true,
  };
}

function loadCachedRiverItems(): NewsItem[] {
  if (typeof window === 'undefined') return INITIAL_NEWS_RIVER;
  try {
    const raw = localStorage.getItem(RIVER_CACHE_STORAGE_KEY);
    if (!raw) return INITIAL_NEWS_RIVER;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const valid = parsed.filter(
        (it): it is NewsItem =>
          Boolean(it) &&
          typeof it.id === 'string' &&
          typeof it.title === 'string' &&
          typeof it.publishedAt === 'string' &&
          isEnglishOnlyItem(it)
      );
      if (valid.length > 0) return valid;
    }
  } catch {
    // ignore corrupt cache
  }
  return INITIAL_NEWS_RIVER;
}

function persistRiverCache(items: NewsItem[]): void {
  if (typeof window === 'undefined') return;
  const realItems = items.filter((it) => !it.id.startsWith('mock-'));
  if (realItems.length === 0) return;
  try {
    const compact = realItems.slice(0, MAX_CACHED_RIVER_ITEMS).map((it) => ({
      ...it,
      fullContent: (it.fullContent || it.summary || '').slice(0, 1200),
      clusteredSources: undefined,
      matchedWatchlist: undefined,
    }));
    localStorage.setItem(RIVER_CACHE_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // ignore quota errors
  }
}

function loadSavedSnapshots(): Record<string, NewsItem> {
  try {
    const raw = localStorage.getItem(SAVED_SNAPSHOTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const cleaned: Record<string, NewsItem> = {};
      for (const [id, value] of Object.entries(parsed)) {
        if (value && typeof value === 'object' && typeof (value as NewsItem).title === 'string') {
          cleaned[id] = { ...(value as NewsItem), id, bookmarked: true };
        }
      }
      return cleaned;
    }
    return {};
  } catch {
    return {};
  }
}

function loadLegacyBookmarkIds(): string[] {
  try {
    const raw = localStorage.getItem(LEGACY_BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function getISTDateKey(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function mergeRiverDispatches(
  prev: NewsItem[],
  incoming: NewsItem[]
): {
  merged: NewsItem[];
  addedCount: number;
} {
  if (!incoming || incoming.length === 0) {
    return { merged: prev, addedCount: 0 };
  }

  const hasIncomingReal = incoming.some((it) => it && it.id && !it.id.startsWith('mock-'));
  const byId = new Map<string, NewsItem>();

  for (const item of prev) {
    if (hasIncomingReal && item.id.startsWith('mock-')) continue;
    byId.set(item.id, item);
  }

  let addedCount = 0;
  for (const item of incoming) {
    if (!item || !item.id) continue;
    if (!byId.has(item.id)) {
      addedCount++;
    }
    byId.set(item.id, item);
  }

  const merged = Array.from(byId.values())
    .sort((a, b) => {
      const ta = new Date(a.publishedAt).getTime() || 0;
      const tb = new Date(b.publishedAt).getTime() || 0;
      return tb - ta;
    })
    .slice(0, MAX_CLIENT_RIVER_ITEMS);

  return { merged, addedCount };
}

export default function App() {
  // Multi-Theme + Smooth Light/Dark Mode (Dark Mode + Obsidian Carbon default)
  const initialThemePrefs = useMemo(() => loadThemePrefs(), []);
  const [themeId, setThemeId] = useState<ThemeId>(initialThemePrefs.theme);
  const [themeMode, setThemeMode] = useState<ThemeMode>(initialThemePrefs.mode);

  useEffect(() => {
    applyThemeToDom(themeId, themeMode);
    saveThemePrefs(themeId, themeMode);
  }, [themeId, themeMode]);

  const handleSelectTheme = useCallback((nextTheme: ThemeId) => {
    setThemeId(nextTheme);
  }, []);

  const handleToggleThemeMode = useCallback(() => {
    setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // 0ms Instant First Paint from localStorage snapshot (fallback to INITIAL_NEWS_RIVER)
  const [items, setItems] = useState<NewsItem[]>(loadCachedRiverItems);
  const [density, setDensity] = useState<ViewDensity>('compact');

  // Filter state
  const [filters, setFilters] = useState<RiverFilterState>({
    category: 'all',
    subFilter: 'all',
    source: 'all',
    urgency: 'all',
    searchQuery: '',
    timeRange: 'all_day',
    watchlistOnly: false,
  });

  // Slide-over split reader & modal states
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [isDigestOpen, setIsDigestOpen] = useState<boolean>(false);
  const [isBookmarksOpen, setIsBookmarksOpen] = useState<boolean>(false);
  const [isSourceStatusOpen, setIsSourceStatusOpen] = useState<boolean>(false);

  // Source Health & Sync Status
  const [sourceHealth, setSourceHealth] = useState<SourceHealthEntry[]>([]);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);

  // Per-publisher muted sources persisted in localStorage
  const [mutedSources, setMutedSources] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(MUTED_SOURCES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
      return [];
    } catch {
      return [];
    }
  });

  // "NEW DISPATCHES" divider timestamp
  const [sessionDividerTs, setSessionDividerTs] = useState<number | null>(() => {
    try {
      const saved = localStorage.getItem(LAST_SEEN_STORAGE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (!Number.isNaN(parsed) && parsed > 0) return parsed;
      }
      return Date.now() - 15 * 60 * 1000;
    } catch {
      return null;
    }
  });

  // Adaptive Transport (SSE in persistent Node vs 25s Delta Poll on Vercel serverless)
  const [isAutoStreaming, setIsAutoStreaming] = useState<boolean>(true);
  const [isSseConnected, setIsSseConnected] = useState<boolean>(false);
  const [transportMode, setTransportMode] = useState<'sse' | 'poll'>('sse');
  const [isAudioSquawkEnabled, setIsAudioSquawkEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('live_wire_audio_squawk') === 'true';
    } catch {
      return false;
    }
  });
  const [isSyncingGoogleNews, setIsSyncingGoogleNews] = useState<boolean>(false);
  const [isPullingGoogleNews, setIsPullingGoogleNews] = useState<boolean>(false);
  const [googleNewsNotice, setGoogleNewsNotice] = useState<string | null>(null);
  const [newWireAlertCount, setNewWireAlertCount] = useState<number>(0);

  // Custom Keyword Watchlist
  const [watchlistKeywords, setWatchlistKeywords] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('live_wire_watchlist_keywords');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
      return DEFAULT_WATCHLIST_KEYWORDS;
    } catch {
      return DEFAULT_WATCHLIST_KEYWORDS;
    }
  });

  // Snapshot-based persistent bookmarks
  const [savedSnapshots, setSavedSnapshots] =
    useState<Record<string, NewsItem>>(loadSavedSnapshots);
  const pendingLegacyBookmarkIdsRef = useRef<string[]>(loadLegacyBookmarkIds());

  // Audio speech player state
  const [playingAudioItem, setPlayingAudioItem] = useState<NewsItem | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const seenItemIdsRef = useRef<Set<string>>(new Set(items.map((i) => i.id)));
  const hasHydratedRiverRef = useRef<boolean>(false);
  const latestPublishedMsRef = useRef<number>(0);

  // Track latest published timestamp for lightweight ?since=<ms> delta polling
  useEffect(() => {
    let maxTs = 0;
    for (const it of items) {
      if (it.id.startsWith('mock-')) continue;
      const ts = new Date(it.publishedAt).getTime();
      if (!Number.isNaN(ts) && ts > maxTs) maxTs = ts;
    }
    latestPublishedMsRef.current = maxTs;
  }, [items]);

  // Persist compact top-120 river snapshot for 0ms startup on next visit
  useEffect(() => {
    const timer = setTimeout(() => {
      persistRiverCache(items);
    }, 800);
    return () => clearTimeout(timer);
  }, [items]);

  // Subscribe to unified speech controller
  useEffect(() => {
    const unsubscribe = speechController.subscribe((snap) => {
      if (snap.owner === 'global') {
        setIsPlayingAudio(snap.status === 'playing');
        if (snap.status === 'idle') {
          setPlayingAudioItem(null);
        }
      } else {
        setIsPlayingAudio(false);
        setPlayingAudioItem(null);
      }
    });
    return () => {
      unsubscribe();
      speechController.stop();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_SNAPSHOTS_STORAGE_KEY, JSON.stringify(savedSnapshots));
    } catch {}
  }, [savedSnapshots]);

  // Migrate any legacy ID-only bookmarks into snapshots
  useEffect(() => {
    const legacyIds = pendingLegacyBookmarkIdsRef.current;
    if (legacyIds.length === 0 || items.length === 0) return;

    const matched: NewsItem[] = [];
    const remaining: string[] = [];

    for (const id of legacyIds) {
      const found = items.find((it) => it.id === id);
      if (found) matched.push(found);
      else remaining.push(id);
    }

    if (matched.length > 0) {
      setSavedSnapshots((prev) => {
        const next = { ...prev };
        for (const item of matched) {
          if (!next[item.id]) {
            next[item.id] = toCompactSnapshot(item);
          }
        }
        return next;
      });
      pendingLegacyBookmarkIdsRef.current = remaining;
      try {
        if (remaining.length === 0) {
          localStorage.removeItem(LEGACY_BOOKMARKS_STORAGE_KEY);
        } else {
          localStorage.setItem(LEGACY_BOOKMARKS_STORAGE_KEY, JSON.stringify(remaining));
        }
      } catch {}
    }
  }, [items]);

  useEffect(() => {
    try {
      localStorage.setItem('live_wire_watchlist_keywords', JSON.stringify(watchlistKeywords));
    } catch {}
  }, [watchlistKeywords]);

  useEffect(() => {
    try {
      localStorage.setItem('live_wire_audio_squawk', String(isAudioSquawkEnabled));
    } catch {}
  }, [isAudioSquawkEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(MUTED_SOURCES_STORAGE_KEY, JSON.stringify(mutedSources));
    } catch {}
  }, [mutedSources]);

  useEffect(() => {
    const saveLastSeen = () => {
      try {
        localStorage.setItem(LAST_SEEN_STORAGE_KEY, String(Date.now()));
      } catch {}
    };
    window.addEventListener('beforeunload', saveLastSeen);
    return () => window.removeEventListener('beforeunload', saveLastSeen);
  }, []);

  useEffect(() => {
    if (newWireAlertCount === 0) return;
    const handleScroll = () => {
      if (window.scrollY < 100) {
        setNewWireAlertCount(0);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [newWireAlertCount]);

  const handleMarkCaughtUp = useCallback(() => {
    const now = Date.now();
    setSessionDividerTs(now);
    try {
      localStorage.setItem(LAST_SEEN_STORAGE_KEY, String(now));
    } catch {}
  }, []);

  const handleToggleMuteSource = useCallback((sourceKey: string) => {
    const key = sourceKey.toLowerCase();
    setMutedSources((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }, []);

  const handleClearMutedSources = useCallback(() => {
    setMutedSources([]);
  }, []);

  const handleFilterSource = useCallback((sourceName: string) => {
    const clean = sourceName.trim();
    if (!clean) return;
    setFilters((prev) => ({
      ...prev,
      source: prev.source.toLowerCase() === clean.toLowerCase() ? 'all' : clean,
    }));
  }, []);

  const handleAddWatchlistKeyword = (kw: string) => {
    const clean = kw.trim();
    if (!clean) return;
    setWatchlistKeywords((prev) =>
      prev.some((k) => k.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]
    );
  };

  const handleRemoveWatchlistKeyword = (kw: string) => {
    setWatchlistKeywords((prev) => prev.filter((k) => k !== kw));
  };

  // Full or delta river snapshot fetch (supports ?since=<ms> for lightweight serverless polling)
  const fetchRiverSnapshot = useCallback(
    async (respectScrollNotice = false, useDelta = false) => {
      try {
        const sinceMs = useDelta && latestPublishedMsRef.current > 0 ? latestPublishedMsRef.current : 0;
        const endpoint = sinceMs > 0 ? `/api/news/river?since=${sinceMs}` : '/api/news/river';
        const res = await fetch(endpoint);
        const data = await res.json();

        if (data.serverMode === 'serverless') {
          setTransportMode('poll');
        }

        if (data.success && Array.isArray(data.items)) {
          if (Array.isArray(data.sourceHealth) && data.sourceHealth.length > 0) {
            setSourceHealth(data.sourceHealth);
          }
          if (data.lastSyncTime) setLastSyncTime(data.lastSyncTime);

          if (data.items.length === 0) return;

          if (!hasHydratedRiverRef.current && !useDelta) {
            data.items.forEach((it: NewsItem) => seenItemIdsRef.current.add(it.id));
            hasHydratedRiverRef.current = true;
            setItems((prev) => mergeRiverDispatches(prev, data.items).merged);
            return;
          }

          setItems((prev) => {
            const { merged, addedCount } = mergeRiverDispatches(prev, data.items);
            if (respectScrollNotice && addedCount > 0 && window.scrollY >= 160) {
              setNewWireAlertCount((c) => c + addedCount);
            }
            return addedCount > 0 ? merged : prev;
          });
        }
      } catch {
        // Silent retry on next cycle
      }
    },
    []
  );

  // Manual / scheduled wire sync
  const handleSyncGoogleNews = useCallback(async () => {
    setIsSyncingGoogleNews(true);
    try {
      const syncRes = await fetch('/api/news/sync-google-news', { method: 'POST' });
      const syncData = await syncRes.json().catch(() => null);
      if (syncData?.sourceHealth) {
        setSourceHealth(syncData.sourceHealth);
      }
      if (syncData?.lastSyncTime) {
        setLastSyncTime(syncData.lastSyncTime);
      }
      await fetchRiverSnapshot(false, false);
    } catch {
      // silent
    } finally {
      setIsSyncingGoogleNews(false);
    }
  }, [fetchRiverSnapshot]);

  // Pull Live from Google News RSS search trigger
  const handlePullGoogleNewsSearch = useCallback(
    async (query: string) => {
      const q = query.trim();
      if (!q || isPullingGoogleNews) return;
      setIsPullingGoogleNews(true);
      setGoogleNewsNotice(null);
      try {
        const res = await fetch('/api/news/google-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, category: filters.category }),
        });
        const data = await res.json();
        if (data.success && Array.isArray(data.items)) {
          setItems((prev) => mergeRiverDispatches(prev, data.items).merged);
          if (data.lastSyncTime) setLastSyncTime(data.lastSyncTime);
          setGoogleNewsNotice(
            data.addedCount > 0
              ? `Pulled ${data.addedCount} new live Google News dispatch${
                  data.addedCount === 1 ? '' : 'es'
                } for "${q}".`
              : `Checked Google News for "${q}" — all ${
                  data.fetchedCount || 0
                } matching dispatches are already in your stream.`
          );
          setTimeout(() => setGoogleNewsNotice(null), 5000);
        } else {
          setGoogleNewsNotice(data.error || 'Could not pull from Google News right now.');
          setTimeout(() => setGoogleNewsNotice(null), 4000);
        }
      } catch {
        setGoogleNewsNotice('Network error while pulling live Google News dispatches.');
        setTimeout(() => setGoogleNewsNotice(null), 4000);
      } finally {
        setIsPullingGoogleNews(false);
      }
    },
    [filters.category, isPullingGoogleNews]
  );

  // Adaptive SSE connection (auto-falls back cleanly to 25s delta polling on Vercel HTTP 204)
  useEffect(() => {
    if (
      !isAutoStreaming ||
      transportMode !== 'sse' ||
      typeof window === 'undefined' ||
      !('EventSource' in window)
    ) {
      setIsSseConnected(false);
      return;
    }

    let closedIntentionally = false;
    let consecutiveErrors = 0;
    const eventSource = new EventSource('/api/news/stream');

    const handleOpen = () => {
      consecutiveErrors = 0;
      setIsSseConnected(true);
    };

    const handleNewDispatches = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data);
        if (Array.isArray(payload.sourceHealth)) {
          setSourceHealth(payload.sourceHealth);
        }
        if (payload.lastSyncTime) {
          setLastSyncTime(payload.lastSyncTime);
        }
        if (Array.isArray(payload.items) && payload.items.length > 0) {
          const incoming = payload.items as NewsItem[];
          setItems((prev) => {
            const { merged, addedCount } = mergeRiverDispatches(prev, incoming);
            if (addedCount > 0 && window.scrollY >= 160) {
              setNewWireAlertCount((c) => c + addedCount);
            }
            return addedCount > 0 ? merged : prev;
          });
        }
      } catch {
        // Ignore malformed SSE frames
      }
    };

    const handleError = () => {
      if (closedIntentionally) return;
      consecutiveErrors++;
      setIsSseConnected(false);
      // HTTP 204 (Vercel serverless) closes EventSource immediately; switch cleanly to delta poll
      if (eventSource.readyState === EventSource.CLOSED || consecutiveErrors >= 2) {
        closedIntentionally = true;
        eventSource.close();
        setTransportMode('poll');
      }
    };

    eventSource.addEventListener('open', handleOpen);
    eventSource.addEventListener('new_dispatches', handleNewDispatches as EventListener);
    eventSource.addEventListener('error', handleError);

    return () => {
      closedIntentionally = true;
      eventSource.removeEventListener('open', handleOpen);
      eventSource.removeEventListener('new_dispatches', handleNewDispatches as EventListener);
      eventSource.removeEventListener('error', handleError);
      eventSource.close();
      setIsSseConnected(false);
    };
  }, [isAutoStreaming, transportMode]);

  // 25-Second Lightweight Delta Poll when in serverless 'poll' mode or while SSE is disconnected
  useEffect(() => {
    if (!isAutoStreaming) return;
    if (transportMode === 'sse' && isSseConnected) return;

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchRiverSnapshot(true, true);
      }
    }, DELTA_POLL_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [isAutoStreaming, transportMode, isSseConnected, fetchRiverSnapshot]);

  // Auto 2-Minute Full Sync when tab is visible
  useEffect(() => {
    const syncTimer = setInterval(() => {
      if (isAutoStreaming && document.visibilityState === 'visible') {
        handleSyncGoogleNews();
      }
    }, 120000);
    return () => clearInterval(syncTimer);
  }, [isAutoStreaming, handleSyncGoogleNews]);

  // Immediate delta refresh when returning to tab
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isAutoStreaming) {
        fetchRiverSnapshot(true, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isAutoStreaming, fetchRiverSnapshot]);

  // Initial startup fetch (fast SWR snapshot first; backend triggers sweep automatically if stale)
  useEffect(() => {
    fetchRiverSnapshot(false, false);
  }, [fetchRiverSnapshot]);

  // 1. Chronological Intelligence Pipeline
  const clusteredRiver = useMemo(() => {
    return processNewsRiver(items, watchlistKeywords, mutedSources);
  }, [items, watchlistKeywords, mutedSources]);

  // 2. O(N) Bookmark Overlay
  const processedRiver = useMemo(() => {
    return clusteredRiver.map((item) => ({
      ...item,
      bookmarked: Boolean(savedSnapshots[item.id]),
    }));
  }, [clusteredRiver, savedSnapshots]);

  // Toggle snapshot bookmark
  const handleToggleBookmark = useCallback(
    (id: string, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      setSavedSnapshots((prev) => {
        if (prev[id]) {
          const next = { ...prev };
          delete next[id];
          return next;
        }
        const sourceItem =
          processedRiver.find((it) => it.id === id) || items.find((it) => it.id === id);
        if (!sourceItem) return prev;
        const next = { ...prev, [id]: toCompactSnapshot(sourceItem) };
        const keys = Object.keys(next);
        if (keys.length > MAX_SAVED_SNAPSHOTS) {
          const sortedIds = keys.sort((a, b) => {
            const ta = new Date(next[a].publishedAt).getTime() || 0;
            const tb = new Date(next[b].publishedAt).getTime() || 0;
            return tb - ta;
          });
          for (const dropId of sortedIds.slice(MAX_SAVED_SNAPSHOTS)) {
            delete next[dropId];
          }
        }
        return next;
      });
    },
    [processedRiver, items]
  );

  // Unified Audio Speech Reader controls
  const handlePlayAudio = useCallback(
    (item: NewsItem, e: React.MouseEvent) => {
      e.stopPropagation();

      if (playingAudioItem?.id === item.id && isPlayingAudio) {
        speechController.stop('global');
      } else {
        const text = `${item.title}. ${item.summary}. ${item.fullContent}`;
        const started = speechController.speak({
          owner: 'global',
          itemId: item.id,
          text,
        });
        if (started) {
          setPlayingAudioItem(item);
        }
      }
    },
    [playingAudioItem?.id, isPlayingAudio]
  );

  const handleStopAudio = useCallback(() => {
    speechController.stop('global');
  }, []);

  const handleTogglePlayPauseAudio = useCallback(() => {
    if (!playingAudioItem) return;
    if (isPlayingAudio) {
      speechController.pause();
    } else {
      speechController.resume();
    }
  }, [playingAudioItem, isPlayingAudio]);

  // Audio Squawk on newly arrived FLASH or Watchlist items
  const speakSquawk = useCallback((headline: string, prefix: string) => {
    speechController.speak({
      owner: 'squawk',
      text: `${prefix}. ${headline}`,
      rate: 1.08,
    });
  }, []);

  useEffect(() => {
    if (!hasHydratedRiverRef.current) {
      processedRiver.forEach((it) => seenItemIdsRef.current.add(it.id));
      return;
    }

    const newlyArrived = processedRiver.filter((it) => !seenItemIdsRef.current.has(it.id));
    newlyArrived.forEach((it) => seenItemIdsRef.current.add(it.id));

    if (!isAutoStreaming || !isAudioSquawkEnabled || isPlayingAudio || newlyArrived.length === 0) {
      return;
    }

    const squawkCandidates = newlyArrived.filter(
      (it) => it.urgency === 'flash' || (it.matchedWatchlist && it.matchedWatchlist.length > 0)
    );

    if (squawkCandidates.length > 0) {
      const topAlert = squawkCandidates[0];
      const prefix =
        topAlert.urgency === 'flash'
          ? `Flash Alert from ${topAlert.source}`
          : `Watchlist Alert on ${topAlert.matchedWatchlist?.[0]}`;
      speakSquawk(topAlert.title, prefix);
    }
  }, [processedRiver, isAutoStreaming, isAudioSquawkEnabled, isPlayingAudio, speakSquawk]);

  const handleTestSquawk = () => {
    const sample =
      processedRiver.find((it) => it.urgency === 'flash') ||
      processedRiver.find((it) => (it.matchedWatchlist?.length || 0) > 0) ||
      processedRiver[0];
    if (sample) {
      speechController.stop();
      const prefix =
        sample.urgency === 'flash'
          ? `Flash Alert from ${sample.source}`
          : sample.matchedWatchlist?.length
          ? `Watchlist Alert on ${sample.matchedWatchlist[0]}`
          : `Live Wire Dispatch from ${sample.source}`;
      speakSquawk(sample.title, prefix);
    }
  };

  // 3. Apply UI Filters (Strict chronological publish-time descending order preserved)
  const filteredItems = useMemo(() => {
    const nowMs = Date.now();
    const todayISTKey = filters.timeRange === 'morning' ? getISTDateKey(new Date(nowMs)) : '';
    const sourceFilterLower =
      filters.source !== 'all' ? filters.source.trim().toLowerCase() : '';
    const sourceFilterCanonical = sourceFilterLower
      ? getPublisherMeta(filters.source).canonicalKey
      : '';
    const searchTokens = filters.searchQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return processedRiver.filter((item) => {
      if (filters.category !== 'all' && item.category !== filters.category) {
        return false;
      }
      if (
        (filters.category === 'india_markets' || filters.category === 'global_business') &&
        filters.subFilter !== 'all' &&
        !matchesMarketSubFilter(item, filters.subFilter)
      ) {
        return false;
      }
      if (filters.urgency !== 'all' && item.urgency !== filters.urgency) {
        return false;
      }
      if (
        filters.watchlistOnly &&
        (!item.matchedWatchlist || item.matchedWatchlist.length === 0)
      ) {
        return false;
      }
      if (filters.timeRange !== 'all_day') {
        const pubMs = new Date(item.publishedAt).getTime();
        if (Number.isNaN(pubMs)) return false;
        if (filters.timeRange === 'last_hour' && nowMs - pubMs > 60 * 60 * 1000) {
          return false;
        }
        if (filters.timeRange === 'past_3_hours' && nowMs - pubMs > 3 * 60 * 60 * 1000) {
          return false;
        }
        if (filters.timeRange === 'morning' && getISTDateKey(new Date(pubMs)) !== todayISTKey) {
          return false;
        }
      }
      if (sourceFilterLower) {
        const matchesSourceName = (name: string) => {
          const lower = name.trim().toLowerCase();
          if (lower === sourceFilterLower) return true;
          const metaKey = getPublisherMeta(name).canonicalKey;
          return metaKey === sourceFilterCanonical;
        };
        const matchesPrimary = matchesSourceName(item.source);
        const matchesCluster = (item.clusteredSources || []).some((c) =>
          matchesSourceName(c.source)
        );
        if (!matchesPrimary && !matchesCluster) {
          return false;
        }
      }
      if (searchTokens.length > 0) {
        const searchableText = [
          item.title,
          item.summary,
          item.source,
          ...(item.tags || []),
          ...(item.clusteredSources || []).flatMap((c) => [c.source, c.title]),
        ]
          .join(' ')
          .toLowerCase();

        for (const token of searchTokens) {
          if (!searchableText.includes(token)) {
            return false;
          }
        }
      }
      return true;
    });
  }, [processedRiver, filters]);

  const selectedStory = useMemo(() => {
    if (!selectedStoryId) return null;
    return (
      processedRiver.find((i) => i.id === selectedStoryId) ||
      savedSnapshots[selectedStoryId] ||
      null
    );
  }, [processedRiver, savedSnapshots, selectedStoryId]);

  useEffect(() => {
    if (focusedIndex >= filteredItems.length) {
      setFocusedIndex(filteredItems.length > 0 ? 0 : -1);
    }
  }, [filteredItems.length, focusedIndex]);

  // Terminal Keyboard Navigation: J / K / Enter / S / / / Esc
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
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

      const key = e.key;

      if (key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (key === 'Escape') {
        if (isDigestOpen) {
          speechController.stop('briefing');
          setIsDigestOpen(false);
        } else if (isBookmarksOpen) {
          setIsBookmarksOpen(false);
        } else if (isSourceStatusOpen) {
          setIsSourceStatusOpen(false);
        } else if (selectedStoryId) {
          speechController.stop('reader');
          setSelectedStoryId(null);
        }
        return;
      }

      if (isDigestOpen || isBookmarksOpen) return;

      if (key === 'j' || key === 'J') {
        e.preventDefault();
        if (filteredItems.length === 0) return;
        setFocusedIndex((prev) => {
          const next = prev < 0 ? 0 : Math.min(prev + 1, filteredItems.length - 1);
          if (selectedStoryId) {
            setSelectedStoryId(filteredItems[next].id);
          }
          return next;
        });
        return;
      }

      if (key === 'k' || key === 'K') {
        e.preventDefault();
        if (filteredItems.length === 0) return;
        setFocusedIndex((prev) => {
          const next = prev <= 0 ? 0 : prev - 1;
          if (selectedStoryId) {
            setSelectedStoryId(filteredItems[next].id);
          }
          return next;
        });
        return;
      }

      if (key === 'Enter') {
        if (filteredItems.length === 0) return;
        e.preventDefault();
        const activeIdx = focusedIndex >= 0 ? focusedIndex : 0;
        const targetStory = filteredItems[activeIdx];
        if (!targetStory) return;
        setFocusedIndex(activeIdx);
        if (selectedStoryId === targetStory.id) {
          setSelectedStoryId(null);
        } else {
          setSelectedStoryId(targetStory.id);
        }
        return;
      }

      if (key === 's' || key === 'S') {
        e.preventDefault();
        const targetId =
          (focusedIndex >= 0 && filteredItems[focusedIndex]?.id) || selectedStoryId;
        if (targetId) {
          handleToggleBookmark(targetId);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    filteredItems,
    focusedIndex,
    selectedStoryId,
    isDigestOpen,
    isBookmarksOpen,
    isSourceStatusOpen,
    handleToggleBookmark,
  ]);

  const itemCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    processedRiver.forEach((item) => {
      counts[item.category] = (counts[item.category] || 0) + 1;
    });
    return counts;
  }, [processedRiver]);

  const watchlistMatchCount = useMemo(() => {
    return processedRiver.filter((item) => (item.matchedWatchlist?.length || 0) > 0).length;
  }, [processedRiver]);

  const bookmarkedItems = useMemo(() => {
    const snapshots = Object.values(savedSnapshots) as NewsItem[];
    return snapshots.sort((a, b) => {
      const ta = new Date(a.publishedAt).getTime() || 0;
      const tb = new Date(b.publishedAt).getTime() || 0;
      return tb - ta;
    });
  }, [savedSnapshots]);

  const isSplitOpen = Boolean(selectedStory);

  return (
    <div className="min-h-screen w-full max-w-full font-body flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] theme-surface">
      {/* Unified Sticky Top Stack: 34px Market Ticker + Broadcast Header */}
      <div className="sticky top-0 z-40 w-full max-w-full">
        <MarketTickerBar />
        <Header
          density={density}
          setDensity={setDensity}
          searchQuery={filters.searchQuery}
          setSearchQuery={(q) => setFilters((prev) => ({ ...prev, searchQuery: q }))}
          searchInputRef={searchInputRef}
          isAutoStreaming={isAutoStreaming}
          setIsAutoStreaming={setIsAutoStreaming}
          isSseConnected={isSseConnected}
          transportMode={transportMode}
          isAudioSquawkEnabled={isAudioSquawkEnabled}
          setIsAudioSquawkEnabled={setIsAudioSquawkEnabled}
          watchlistKeywords={watchlistKeywords}
          onAddWatchlistKeyword={handleAddWatchlistKeyword}
          onRemoveWatchlistKeyword={handleRemoveWatchlistKeyword}
          watchlistMatchCount={watchlistMatchCount}
          watchlistOnly={Boolean(filters.watchlistOnly)}
          setWatchlistOnly={(val) => setFilters((prev) => ({ ...prev, watchlistOnly: val }))}
          onTestSquawk={handleTestSquawk}
          onSyncGoogleNews={handleSyncGoogleNews}
          isSyncingGoogleNews={isSyncingGoogleNews}
          onPullGoogleNewsSearch={handlePullGoogleNewsSearch}
          isPullingGoogleNews={isPullingGoogleNews}
          onOpenBriefing={() => setIsDigestOpen(true)}
          onOpenBookmarks={() => setIsBookmarksOpen(true)}
          bookmarkedCount={bookmarkedItems.length}
          sourceHealth={sourceHealth}
          mutedSources={mutedSources}
          onToggleMuteSource={handleToggleMuteSource}
          onClearMutedSources={handleClearMutedSources}
          isSourceStatusOpen={isSourceStatusOpen}
          setIsSourceStatusOpen={setIsSourceStatusOpen}
          themeId={themeId}
          themeMode={themeMode}
          onSelectTheme={handleSelectTheme}
          onToggleThemeMode={handleToggleThemeMode}
        />
      </div>

      {/* 4 Architectural Executive KPI Tiles */}
      <RiverStatsBanner
        items={processedRiver}
        onFilterFlash={() =>
          setFilters((prev) => ({
            ...prev,
            urgency: prev.urgency === 'flash' ? 'all' : 'flash',
          }))
        }
        isFlashActive={filters.urgency === 'flash'}
        watchlistMatchCount={watchlistMatchCount}
        watchlistKeywordCount={watchlistKeywords.length}
        onToggleWatchlistOnly={() =>
          setFilters((prev) => ({ ...prev, watchlistOnly: !prev.watchlistOnly }))
        }
        isWatchlistOnly={Boolean(filters.watchlistOnly)}
        sourceHealth={sourceHealth}
        lastSyncTime={lastSyncTime}
        onOpenSourceStatus={() => setIsSourceStatusOpen(true)}
      />

      {/* Category Tabs, Time-Window Pills, Source Chip & Sub-Filters */}
      <TopicFilters
        filters={filters}
        setFilters={setFilters}
        itemCounts={itemCounts}
        totalCount={processedRiver.length}
      />

      {/* Google News Search Feedback Strip */}
      {googleNewsNotice && (
        <div className="bg-[var(--accent-primary-soft)] border-b border-[var(--accent-primary-border)] px-4 py-2 font-body text-xs font-semibold text-[var(--accent-primary)] text-center">
          {googleNewsNotice}
        </div>
      )}

      {/* Main Split-Capable River Viewport */}
      <div className={`flex-1 transition-all duration-200 ${isSplitOpen ? 'lg:pr-[40%]' : ''}`}>
        <main className="max-w-[1600px] w-full mx-auto px-3 sm:px-4 py-4 sm:py-5">
          <NewsRiverList
            items={filteredItems}
            density={density}
            focusedIndex={focusedIndex}
            selectedStoryId={selectedStoryId}
            isSplitOpen={isSplitOpen}
            onOpenStory={(story, idx) => {
              if (typeof idx === 'number') setFocusedIndex(idx);
              setSelectedStoryId(story.id);
            }}
            onToggleBookmark={handleToggleBookmark}
            onPlayAudio={handlePlayAudio}
            onFilterSource={handleFilterSource}
            activeSourceFilter={filters.source}
            playingAudioId={playingAudioItem?.id || null}
            onResetFilters={() =>
              setFilters({
                category: 'all',
                subFilter: 'all',
                source: 'all',
                urgency: 'all',
                searchQuery: '',
                timeRange: 'all_day',
                watchlistOnly: false,
              })
            }
            newWireAlertCount={newWireAlertCount}
            onJumpToNewWires={() => {
              setNewWireAlertCount(0);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            sessionDividerTs={sessionDividerTs}
            onMarkCaughtUp={handleMarkCaughtUp}
            searchQuery={filters.searchQuery}
            onPullGoogleNewsSearch={handlePullGoogleNewsSearch}
            isPullingGoogleNews={isPullingGoogleNews}
          />
        </main>
      </div>

      {/* Global Voice Reader Bar */}
      <AudioPlayerGlobal
        currentPlayingItem={playingAudioItem}
        isPlaying={isPlayingAudio}
        onTogglePlayPause={handleTogglePlayPauseAudio}
        onStop={handleStopAudio}
      />

      {/* Right-Side 40% Slide-Over Split Reader Drawer */}
      {selectedStory && (
        <ArticleReaderModal
          item={selectedStory}
          onClose={() => setSelectedStoryId(null)}
          onToggleBookmark={(id) => handleToggleBookmark(id)}
          allRiverItems={processedRiver}
          onSelectRelatedStory={(story) => {
            const idx = filteredItems.findIndex((i) => i.id === story.id);
            if (idx >= 0) setFocusedIndex(idx);
            setSelectedStoryId(story.id);
          }}
        />
      )}

      {/* Instant Client-Side 1-Hour Wire Digest Modal */}
      {isDigestOpen && (
        <WireDigestModal
          items={processedRiver}
          activeCategory={filters.category}
          onClose={() => setIsDigestOpen(false)}
          onOpenStory={(story) => {
            const idx = filteredItems.findIndex((i) => i.id === story.id);
            if (idx >= 0) setFocusedIndex(idx);
            setSelectedStoryId(story.id);
          }}
        />
      )}

      {/* Saved Bookmarks Modal */}
      {isBookmarksOpen && (
        <BookmarksModal
          items={bookmarkedItems}
          onClose={() => setIsBookmarksOpen(false)}
          onOpenStory={(story) => {
            setSelectedStoryId(story.id);
          }}
          onRemoveBookmark={(id) => handleToggleBookmark(id)}
        />
      )}

      {/* Broadcast Footer */}
      <footer
        className={`mt-auto border-t border-[var(--border-subtle)] py-5 px-4 text-xs bg-[var(--bg-surface)] text-[var(--text-muted)] transition-all duration-200 theme-surface ${
          isSplitOpen ? 'lg:pr-[40%]' : ''
        }`}
      >
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-display font-black uppercase tracking-tight text-[var(--text-primary)]">
              LIVE WIRE
            </span>
            <span className="opacity-40">·</span>
            <span className="font-body font-medium">
              Zero-Latency Real-Time Broadcast News Terminal
            </span>
          </div>
          <div className="hidden md:block font-body font-medium text-[var(--text-muted)]">
            Shortcuts: J/K Navigate · Enter Read · S Save · / Search · Esc Close
          </div>
        </div>
      </footer>
    </div>
  );
}
