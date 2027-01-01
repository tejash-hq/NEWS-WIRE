import React, { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import {
  NewsItem,
  ClusteredSource,
  ViewDensity,
  RiverFilterState,
  SourceHealthEntry,
  ThemeId,
  ThemeMode,
  DeskWorkspace,
  CustomFeedDefinition,
} from './types';
import { MarketTickerBar } from './components/MarketTickerBar';
import { BreakingSurgeRibbon } from './components/BreakingSurgeRibbon';
import { Header } from './components/Header';
import { RiverStatsBanner } from './components/RiverStatsBanner';
import { TopicFilters } from './components/TopicFilters';
import { TopicSpikeBar } from './components/TopicSpikeBar';
import { NewsRiverList } from './components/NewsRiverList';
import { ArticleReaderModal } from './components/ArticleReaderModal';
import { WireDigestModal } from './components/WireDigestModal';
import { BookmarksModal } from './components/BookmarksModal';
import { AlertInboxModal } from './components/AlertInboxModal';
import { AudioPlayerGlobal } from './components/AudioPlayerGlobal';
import { ScrollToTopFab } from './components/ScrollToTopFab';
import { MobileBottomNav } from './components/MobileBottomNav';
import { INITIAL_NEWS_RIVER, isMockNewsItem } from './data/mockNewsRiver';
import {
  processNewsRiver,
  matchesDeskSubFilter,
  getPublisherMeta,
  applyFloodGuardPacing,
  isValidEditorialNewsItem,
} from './lib/storyIntelligence';
import { matchesTickerSymbol } from './lib/tickerIntelligence';
import {
  computeTopicVelocitySpikes,
  rankRiverByPriority,
  recordUserStoryAffinity,
  recordPublisherNegativeAffinity,
  TopicSpikeEntry,
} from './lib/wireQuantEngine';
import { speechController } from './lib/speechController';
import { triggerHaptic } from './lib/haptics';
import { rocketScrollToTop } from './lib/scrollUtils';
import { loadRiverFromIndexedDb, saveRiverToIndexedDb } from './lib/riverIndexedDb';
import {
  initLivingBrainFromIdb,
  hydratePpmiGraphOnMain,
  mergeWorkerScoopStatsOnMain,
  mergeWorkerArcsOnMain,
  mergeWorkerCausalGraphOnMain,
} from './lib/livingBrainEngine';
import { exportNbPriorsSnapshot } from './lib/categoryClassifier';
import type {
  WireIntelWorkerRequest,
  WireIntelWorkerResponse,
  WorkerItemPatch,
} from './workers/wireIntel.worker';
import {
  loadThemePrefs,
  applyThemeToDom,
  saveThemePrefs,
  getThemeCanvasHex,
  setMetaThemeColorHex,
  animateMetaThemeColor,
  isValidThemeId,
  isValidThemeMode,
} from './lib/themeConfig';
import {
  PRESET_WORKSPACES,
  loadCustomWorkspaces,
  saveCustomWorkspaces,
} from './lib/workspaces';
import {
  loadCustomFeeds,
  saveCustomFeeds,
  normalizeCustomFeedDefinition,
  MAX_CUSTOM_FEEDS,
} from './lib/customFeeds';
import { compileSearchQuery } from './lib/searchQueryParser';
import {
  AlertInboxEntry,
  loadAlertInbox,
  saveAlertInbox,
  appendAlertsToInbox,
  loadBrowserNotifPref,
  saveBrowserNotifPref,
  requestBrowserNotifPermission,
  sendBrowserAlertNotification,
} from './lib/alertInbox';

const DEFAULT_WATCHLIST_KEYWORDS = ['RBI', 'Nifty', 'SEBI', 'Supreme Court', 'ISRO', 'Chennai'];
const LAST_SEEN_STORAGE_KEY = 'live_wire_last_seen_ts';
const MUTED_SOURCES_STORAGE_KEY = 'live_wire_muted_sources';
const SAVED_SNAPSHOTS_STORAGE_KEY = 'live_wire_saved_snapshots_v1';
const LEGACY_BOOKMARKS_STORAGE_KEY = 'news_river_bookmarks';
const RIVER_CACHE_STORAGE_KEY = 'live_wire_cached_river_v2';
const VIEW_DENSITY_STORAGE_KEY = 'live_wire_view_density_v1';
const FLOOD_GUARD_STORAGE_KEY = 'live_wire_flood_guard_v1';
const SPIKE_BAR_STORAGE_KEY = 'live_wire_show_spike_bar_v1';
const MOBILE_TICKER_STORAGE_KEY = 'live_wire_mobile_ticker_v1';

function loadSpikeBarPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = localStorage.getItem(SPIKE_BAR_STORAGE_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

function loadMobileTickerPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(MOBILE_TICKER_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}
const MAX_CACHED_RIVER_ITEMS = 250;
const MAX_CLIENT_RIVER_ITEMS = 8000;
const MAX_SAVED_SNAPSHOTS = 200;
const DELTA_OVERLAP_MS = 3 * 60 * 1000;

function loadFloodGuardPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(FLOOD_GUARD_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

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
      const valid = parsed
        .filter(
          (it): it is NewsItem =>
            Boolean(it) &&
            typeof it.id === 'string' &&
            !isMockNewsItem(it.id) &&
            typeof it.title === 'string' &&
            typeof it.publishedAt === 'string' &&
            isValidEditorialNewsItem(it)
        )
        .map((it) => {
          if (it.category === 'culture') {
            return {
              ...it,
              category: 'entertainment' as const,
              subCategory: it.subCategory || 'culture',
            };
          }
          if (it.category === 'finance') {
            return {
              ...it,
              category: 'india_markets' as const,
            };
          }
          return it;
        });
      if (valid.length > 0) return valid;
    }
  } catch {
    // ignore corrupt cache
  }
  return INITIAL_NEWS_RIVER;
}

function persistRiverCache(items: NewsItem[]): void {
  if (typeof window === 'undefined') return;
  const realItems = items.filter((it) => !isMockNewsItem(it.id));
  if (realItems.length === 0) return;
  try {
    const compact = realItems.slice(0, MAX_CACHED_RIVER_ITEMS).map((it) => ({
      ...it,
      imageUrl: it.imageUrl?.startsWith('data:image/svg+xml') ? undefined : it.imageUrl,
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
  incoming: Array<Omit<NewsItem, 'fullContent'> & { fullContent?: string }>
): {
  merged: NewsItem[];
  addedCount: number;
  addedIds: string[];
} {
  if (!incoming || incoming.length === 0) {
    return { merged: prev, addedCount: 0, addedIds: [] };
  }

  const hasIncomingReal = incoming.some((it) => it && it.id && !isMockNewsItem(it.id));
  const byId = new Map<string, NewsItem>();

  for (const item of prev) {
    if (hasIncomingReal && isMockNewsItem(item.id)) continue;
    byId.set(item.id, item);
  }

  const addedIds: string[] = [];
  for (const rawItem of incoming) {
    if (!rawItem || !rawItem.id) continue;
    const restoredItem: NewsItem = {
      ...rawItem,
      fullContent: rawItem.fullContent || rawItem.summary || rawItem.title,
    };
    if (!byId.has(restoredItem.id)) {
      addedIds.push(restoredItem.id);
    }
    byId.set(restoredItem.id, restoredItem);
  }

  const merged = Array.from(byId.values())
    .sort((a, b) => {
      const ta = new Date(a.publishedAt).getTime() || 0;
      const tb = new Date(b.publishedAt).getTime() || 0;
      return tb - ta;
    })
    .slice(0, MAX_CLIENT_RIVER_ITEMS);

  return { merged, addedCount: addedIds.length, addedIds };
}

export default function App() {
  // Multi-Theme + Smooth Light/Dark Mode (Dark Mode + Obsidian Carbon default)
  const initialThemePrefs = useMemo(() => loadThemePrefs(), []);
  const [themeId, setThemeId] = useState<ThemeId>(initialThemePrefs.theme);
  const [themeMode, setThemeMode] = useState<ThemeMode>(initialThemePrefs.mode);

  const isAnimatingMetaColorRef = useRef<boolean>(false);
  const cancelMetaAnimRef = useRef<(() => void) | null>(null);
  const fallbackThemeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      cancelMetaAnimRef.current?.();
      cancelMetaAnimRef.current = null;
      if (fallbackThemeTimerRef.current !== null) {
        window.clearTimeout(fallbackThemeTimerRef.current);
        fallbackThemeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    applyThemeToDom(themeId, themeMode, {
      skipMetaThemeColor: isAnimatingMetaColorRef.current,
    });
    saveThemePrefs(themeId, themeMode);
  }, [themeId, themeMode]);

  const handleSelectTheme = useCallback((nextTheme: ThemeId) => {
    setThemeId(nextTheme);
  }, []);

  const handleToggleThemeMode = useCallback(
    (e?: React.MouseEvent<HTMLElement>) => {
      const nextMode: ThemeMode = themeMode === 'dark' ? 'light' : 'dark';
      const prevHex = getThemeCanvasHex(themeId, themeMode);
      const nextHex = getThemeCanvasHex(themeId, nextMode);

      cancelMetaAnimRef.current?.();
      cancelMetaAnimRef.current = null;
      if (fallbackThemeTimerRef.current !== null) {
        window.clearTimeout(fallbackThemeTimerRef.current);
        fallbackThemeTimerRef.current = null;
      }

      const rect = e?.currentTarget?.getBoundingClientRect();
      const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;
      const x = rect ? rect.left + rect.width / 2 : window.innerWidth - 48;
      const y = isMobileViewport
        ? rect
          ? Math.min(rect.top + rect.height / 2, 18)
          : 14
        : rect
        ? rect.top + rect.height / 2
        : 28;
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const root = document.documentElement;

      if (!prefersReducedMotion && typeof (document as any).startViewTransition === 'function') {
        const endRadius = Math.hypot(
          Math.max(x, window.innerWidth - x),
          Math.max(y, window.innerHeight - y)
        );
        const duration = 310;
        isAnimatingMetaColorRef.current = true;
        setMetaThemeColorHex(prevHex);
        root.classList.add('theme-transitioning');

        const transition = (document as any).startViewTransition(() => {
          flushSync(() => {
            applyThemeToDom(themeId, nextMode, { skipMetaThemeColor: true });
            setThemeMode(nextMode);
          });
        });

        transition.ready
          .then(() => {
            root.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${Math.ceil(endRadius)}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                pseudoElement: '::view-transition-new(root)',
              }
            );
            cancelMetaAnimRef.current = animateMetaThemeColor(prevHex, nextHex, 240, 25);
          })
          .catch(() => {});

        transition.finished.finally(() => {
          cancelMetaAnimRef.current?.();
          cancelMetaAnimRef.current = null;
          isAnimatingMetaColorRef.current = false;
          setMetaThemeColorHex(nextHex);
          root.classList.remove('theme-transitioning');
        });
        return;
      }

      if (prefersReducedMotion) {
        isAnimatingMetaColorRef.current = false;
        applyThemeToDom(themeId, nextMode);
        setThemeMode(nextMode);
        return;
      }

      isAnimatingMetaColorRef.current = true;
      setMetaThemeColorHex(prevHex);
      root.classList.add('theme-smooth-fallback');
      applyThemeToDom(themeId, nextMode, { skipMetaThemeColor: true });
      setThemeMode(nextMode);
      cancelMetaAnimRef.current = animateMetaThemeColor(prevHex, nextHex, 240, 0);
      fallbackThemeTimerRef.current = window.setTimeout(() => {
        cancelMetaAnimRef.current?.();
        cancelMetaAnimRef.current = null;
        isAnimatingMetaColorRef.current = false;
        setMetaThemeColorHex(nextHex);
        root.classList.remove('theme-smooth-fallback');
        fallbackThemeTimerRef.current = null;
      }, 260);
    },
    [themeId, themeMode]
  );

  // 0ms Instant First Paint from localStorage snapshot (fallback to INITIAL_NEWS_RIVER)
  const [items, setItems] = useState<NewsItem[]>(loadCachedRiverItems);
  const [density, setDensity] = useState<ViewDensity>(() => {
    try {
      const saved = localStorage.getItem(VIEW_DENSITY_STORAGE_KEY);
      if (
        saved === 'compact' ||
        saved === 'rich' ||
        saved === 'headline_wire' ||
        saved === 'terminal_wall'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'compact';
  });

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_DENSITY_STORAGE_KEY, density);
    } catch {
      // ignore storage errors
    }
  }, [density]);

  // Saved Desk Workspaces (Presets + Custom persisted in localStorage)
  const [customWorkspaces, setCustomWorkspaces] =
    useState<DeskWorkspace[]>(loadCustomWorkspaces);

  useEffect(() => {
    saveCustomWorkspaces(customWorkspaces);
  }, [customWorkspaces]);

  const allWorkspaces = useMemo(
    () => [...PRESET_WORKSPACES, ...customWorkspaces],
    [customWorkspaces]
  );

  // Filter state
  const [filters, setFilters] = useState<RiverFilterState>(() => ({
    category: 'all',
    subFilter: 'all',
    source: 'all',
    urgency: 'all',
    searchQuery: '',
    timeRange: 'all_day',
    watchlistOnly: false,
    tickerSymbol: null,
    clusterMode: 'clustered',
    sortMode: 'chrono',
    spikeTerm: null,
    floodGuard: loadFloodGuardPref(),
  }));
  const [isSpikeBarVisible, setIsSpikeBarVisible] = useState<boolean>(loadSpikeBarPref);
  const [showMobileTicker, setShowMobileTicker] = useState<boolean>(loadMobileTickerPref);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState<boolean>(() =>
    Boolean(filters.searchQuery.trim())
  );
  const stickyShellRef = useRef<HTMLDivElement | null>(null);
  const headerOffsetRef = useRef<number>(0);
  const snapTimerRef = useRef<number | null>(null);
  const lastScrollYRef = useRef<number>(0);

  const revealStickyHeaderNow = useCallback(() => {
    const shell = stickyShellRef.current;
    headerOffsetRef.current = 0;
    if (!shell) return;
    shell.dataset.snapping = 'true';
    shell.style.transform = 'translate3d(0, 0, 0)';
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
    }
    snapTimerRef.current = window.setTimeout(() => {
      snapTimerRef.current = null;
      if (stickyShellRef.current) {
        stickyShellRef.current.dataset.snapping = 'false';
      }
    }, 200);
  }, []);

  useEffect(() => {
    return () => {
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (filters.searchQuery.trim()) {
      setIsMobileSearchOpen(true);
    }
  }, [filters.searchQuery]);

  useEffect(() => {
    try {
      localStorage.setItem(FLOOD_GUARD_STORAGE_KEY, String(Boolean(filters.floodGuard)));
    } catch {
      // ignore storage errors
    }
  }, [filters.floodGuard]);

  useEffect(() => {
    try {
      localStorage.setItem(SPIKE_BAR_STORAGE_KEY, String(isSpikeBarVisible));
    } catch {
      // ignore storage errors
    }
  }, [isSpikeBarVisible]);

  useEffect(() => {
    try {
      localStorage.setItem(MOBILE_TICKER_STORAGE_KEY, String(showMobileTicker));
    } catch {
      // ignore storage errors
    }
  }, [showMobileTicker]);

  // Keep pill/chip selection instant (0ms visual feedback) while deferring heavy list passes
  const deferredFilters = useDeferredValue(filters);

  const handleApplyWorkspace = useCallback((ws: DeskWorkspace) => {
    const rawCat = ws.filters.category;
    const mappedCat =
      rawCat === 'culture'
        ? 'entertainment'
        : rawCat === 'finance'
        ? 'india_markets'
        : rawCat;
    const mappedSub =
      rawCat === 'culture' && (!ws.filters.subFilter || ws.filters.subFilter === 'all')
        ? 'arts_culture'
        : ws.filters.subFilter || 'all';

    setFilters((prev) => ({
      ...prev,
      category: mappedCat,
      subFilter: mappedSub,
      urgency: ws.filters.urgency || 'all',
      timeRange: ws.filters.timeRange || 'all_day',
      watchlistOnly: Boolean(ws.filters.watchlistOnly),
      tickerSymbol: ws.filters.tickerSymbol ?? null,
      source: ws.filters.source || 'all',
      clusterMode: ws.filters.clusterMode || 'clustered',
    }));
    if (ws.density) {
      setDensity(ws.density);
    } else if (ws.id === 'preset-all-wire') {
      setDensity((prev) => (prev === 'terminal_wall' ? 'compact' : prev));
    }
  }, []);

  const handleSaveWorkspace = useCallback(
    (name: string) => {
      const cleanName = name.trim().slice(0, 24);
      if (!cleanName) return;
      const newWorkspace: DeskWorkspace = {
        id: `custom-${Date.now().toString(36)}`,
        name: cleanName.toUpperCase(),
        isPreset: false,
        filters: {
          category: filters.category,
          subFilter: filters.subFilter,
          urgency: filters.urgency,
          timeRange: filters.timeRange,
          watchlistOnly: Boolean(filters.watchlistOnly),
          tickerSymbol: filters.tickerSymbol || null,
          source: filters.source,
          clusterMode: filters.clusterMode || 'clustered',
        },
        density,
      };
      setCustomWorkspaces((prev) => [...prev, newWorkspace].slice(0, 20));
    },
    [filters, density]
  );

  const handleDeleteWorkspace = useCallback((id: string) => {
    setCustomWorkspaces((prev) => prev.filter((w) => w.id !== id));
  }, []);

  // Slide-over split reader & modal states
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [isDigestOpen, setIsDigestOpen] = useState<boolean>(false);
  const [isBookmarksOpen, setIsBookmarksOpen] = useState<boolean>(false);
  const [isAlertInboxOpen, setIsAlertInboxOpen] = useState<boolean>(false);
  const [isSourceStatusOpen, setIsSourceStatusOpen] = useState<boolean>(false);
  const [alertInbox, setAlertInbox] = useState<AlertInboxEntry[]>(loadAlertInbox);
  const alertInboxRef = useRef(alertInbox);
  alertInboxRef.current = alertInbox;
  const [browserNotifEnabled, setBrowserNotifEnabled] = useState<boolean>(loadBrowserNotifPref);
  const browserNotifEnabledRef = useRef(browserNotifEnabled);
  browserNotifEnabledRef.current = browserNotifEnabled;

  // Source Health, Custom Wires & Sync Status
  const [sourceHealth, setSourceHealth] = useState<SourceHealthEntry[]>([]);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [customFeeds, setCustomFeeds] = useState<CustomFeedDefinition[]>(loadCustomFeeds);
  const customFeedsRef = useRef<CustomFeedDefinition[]>(customFeeds);
  const rehydratingCustomRef = useRef<boolean>(false);

  useEffect(() => {
    customFeedsRef.current = customFeeds;
    saveCustomFeeds(customFeeds);
  }, [customFeeds]);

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
  const [isHealingStale, setIsHealingStale] = useState<boolean>(false);
  const [isPullingGoogleNews, setIsPullingGoogleNews] = useState<boolean>(false);
  const [deepPullingSource, setDeepPullingSource] = useState<string | null>(null);
  const [googleNewsNotice, setGoogleNewsNotice] = useState<string | null>(null);
  const [newWireAlertCount, setNewWireAlertCount] = useState<number>(0);
  const [freshArrivalIds, setFreshArrivalIds] = useState<Set<string>>(() => new Set());
  const freshArrivalTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const autoDeepPulledRef = useRef<Set<string>>(new Set());
  const rawRiverRef = useRef<NewsItem[]>([]);
  const itemsRef = useRef<NewsItem[]>(items);
  itemsRef.current = items;
  const latestRiverTsRef = useRef<number>(0);
  const [wakeTick, setWakeTick] = useState<number>(0);
  const [sseReconnectNonce, setSseReconnectNonce] = useState<number>(0);
  const [isWakeRefreshing, setIsWakeRefreshing] = useState<boolean>(false);
  const lastSuccessfulFetchAtRef = useRef<number>(0);
  const serverCursorMsRef = useRef<number>(0);
  const serverBootIdRef = useRef<string>('');
  const lastUserInteractionAtRef = useRef<number>(Date.now());

  // Throttled user activity tracker for adaptive 10s / 15s / 25s polling cadence
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastWriteMs = Date.now();
    const recordActivity = () => {
      const now = Date.now();
      if (now - lastWriteMs >= 5000) {
        lastWriteMs = now;
        lastUserInteractionAtRef.current = now;
      }
    };
    window.addEventListener('pointerdown', recordActivity, { passive: true });
    window.addEventListener('keydown', recordActivity, { passive: true });
    window.addEventListener('scroll', recordActivity, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', recordActivity);
      window.removeEventListener('keydown', recordActivity);
      window.removeEventListener('scroll', recordActivity);
    };
  }, []);

  const getAdaptivePollIntervalMs = useCallback((): number => {
    const now = Date.now();
    const istDate = new Date(now + 330 * 60 * 1000);
    const day = istDate.getUTCDay();
    const istMinutes = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
    const isNseMarketHours =
      day >= 1 && day <= 5 && istMinutes >= 9 * 60 && istMinutes <= 15 * 60 + 45;
    const idleMs = now - lastUserInteractionAtRef.current;

    if (idleMs > 8 * 60 * 1000) return 25000;
    if (isNseMarketHours || idleMs < 3 * 60 * 1000) return 10000;
    return 15000;
  }, []);
  const activeFetchAbortRef = useRef<AbortController | null>(null);
  const wakeRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFetchMetaRef = useRef<{ sourceHealth?: SourceHealthEntry[]; itemCount: number } | null>(
    null
  );
  const mountedAtRef = useRef<number>(Date.now());
  const lastSseActivityRef = useRef<number>(Date.now());

  const markFreshArrivals = useCallback((ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const cappedIds = ids.slice(0, 60);
    setFreshArrivalIds((prev) => {
      const next = new Set(prev);
      for (const id of cappedIds) next.add(id);
      return next;
    });
    const timer = setTimeout(() => {
      freshArrivalTimersRef.current.delete(timer);
      setFreshArrivalIds((prev) => {
        if (prev.size === 0) return prev;
        let changed = false;
        const next = new Set(prev);
        for (const id of cappedIds) {
          if (next.delete(id)) changed = true;
        }
        return changed ? next : prev;
      });
    }, 10800);
    freshArrivalTimersRef.current.add(timer);
  }, []);

  useEffect(() => {
    return () => {
      for (const timer of freshArrivalTimersRef.current) {
        clearTimeout(timer);
      }
      freshArrivalTimersRef.current.clear();
    };
  }, []);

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
      if (isMockNewsItem(it.id)) continue;
      const ts = new Date(it.publishedAt).getTime();
      if (!Number.isNaN(ts) && ts > maxTs) maxTs = ts;
    }
    latestPublishedMsRef.current = maxTs;
  }, [items]);

  // Hydrate Living Brain state + up to 2,500 cached dispatches asynchronously from IndexedDB without blocking 0ms first paint
  useEffect(() => {
    void initLivingBrainFromIdb();
    let cancelled = false;
    void loadRiverFromIndexedDb().then((idbItems) => {
      if (cancelled || idbItems.length === 0) return;
      React.startTransition(() => {
        setItems((prev) => mergeRiverDispatches(prev, idbItems).merged);
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist top-250 snapshot to localStorage (0ms cold paint) + top-2500 asynchronously to IndexedDB
  useEffect(() => {
    const timer = setTimeout(() => {
      persistRiverCache(items);
      void saveRiverToIndexedDb(items);
    }, 1200);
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
    const caughtUpTs = Math.max(Date.now(), latestRiverTsRef.current);
    setSessionDividerTs(caughtUpTs);
    try {
      localStorage.setItem(LAST_SEEN_STORAGE_KEY, String(caughtUpTs));
    } catch {}
  }, []);

  const mutedSourcesRef = useRef(mutedSources);
  mutedSourcesRef.current = mutedSources;

  const handleToggleMuteSource = useCallback((sourceKey: string) => {
    const key = sourceKey.toLowerCase();
    const isCurrentlyMuted = mutedSourcesRef.current.includes(key);
    if (!isCurrentlyMuted) {
      recordPublisherNegativeAffinity(key, -3.0);
    }
    setMutedSources((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }, []);

  const handleClearMutedSources = useCallback(() => {
    setMutedSources([]);
  }, []);

  // Deep per-publisher archive pull (direct RSS sub-feeds + 24h & 3h Google News site backfill)
  const handleDeepPullSource = useCallback(
    async (sourceName: string, domain?: string, silent = false) => {
      const clean = sourceName.trim();
      if (!clean) return;
      setDeepPullingSource(clean);
      if (!silent) {
        setGoogleNewsNotice(null);
      }
      try {
        const res = await fetch('/api/news/source-deep-pull', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceName: clean, domain }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success && Array.isArray(data.items)) {
          setItems((prev) => mergeRiverDispatches(prev, data.items).merged);
          if (Array.isArray(data.sourceHealth) && data.sourceHealth.length > 0) {
            setSourceHealth(data.sourceHealth);
          }
          if (data.lastSyncTime) {
            setLastSyncTime(data.lastSyncTime);
          }
          if (!silent) {
            setGoogleNewsNotice(
              data.addedCount > 0
                ? `Deep pulled ${data.addedCount} new archive dispatch${
                    data.addedCount === 1 ? '' : 'es'
                  } from ${clean} (${data.totalForSource || data.items.length} total available).`
                : `Synced ${clean} archive — ${
                    data.totalForSource || data.items.length
                  } dispatches available in wire stream.`
            );
            setTimeout(() => setGoogleNewsNotice(null), 5000);
          }
        } else if (!silent) {
          setGoogleNewsNotice(data?.error || `Could not deep pull dispatches for ${clean}.`);
          setTimeout(() => setGoogleNewsNotice(null), 4000);
        }
      } catch {
        if (!silent) {
          setGoogleNewsNotice(`Network error while deep pulling dispatches from ${clean}.`);
          setTimeout(() => setGoogleNewsNotice(null), 4000);
        }
      } finally {
        setDeepPullingSource((prev) => (prev === clean ? null : prev));
      }
    },
    []
  );

  const handleFilterSource = useCallback(
    (sourceName: string) => {
      const clean = sourceName.trim();
      if (!clean) return;
      const cleanLower = clean.toLowerCase();
      const targetCanonical = getPublisherMeta(clean).canonicalKey;
      const isClearing = filters.source.toLowerCase() === cleanLower;

      setFilters((prev) => ({
        ...prev,
        source: prev.source.toLowerCase() === cleanLower ? 'all' : clean,
      }));

      if (!isClearing && !autoDeepPulledRef.current.has(targetCanonical)) {
        const currentCount = rawRiverRef.current.filter((it) => {
          const lower = it.source.trim().toLowerCase();
          return lower === cleanLower || getPublisherMeta(it.source).canonicalKey === targetCanonical;
        }).length;
        if (currentCount < 35) {
          autoDeepPulledRef.current.add(targetCanonical);
          void handleDeepPullSource(clean, undefined, true);
        }
      }
    },
    [filters.source, handleDeepPullSource]
  );

  const handleToggleTickerSymbol = useCallback((symbol: string) => {
    setFilters((prev) => ({
      ...prev,
      tickerSymbol: prev.tickerSymbol === symbol ? null : symbol,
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

  // Sync custom wires with backend
  const syncCustomFeedsWithServer = useCallback(
    async (feedsToSync: CustomFeedDefinition[], force = false) => {
      try {
        const res = await fetch('/api/news/custom-feeds/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ feeds: feedsToSync, force }),
        });
        const data = await res.json().catch(() => null);
        if (data?.success) {
          if (Array.isArray(data.sourceHealth)) {
            setSourceHealth(data.sourceHealth);
          }
          if (data.lastSyncTime) {
            setLastSyncTime(data.lastSyncTime);
          }
          if (Array.isArray(data.items) && data.items.length > 0) {
            setItems((prev) => mergeRiverDispatches(prev, data.items).merged);
          }
        }
      } catch {
        // silent retry on next sync
      }
    },
    []
  );

  // Full or overlap-delta river snapshot fetch (abortable, cache-bypassed, wall-clock staleness safe)
  const fetchRiverSnapshot = useCallback(
    async (
      respectScrollNotice = false,
      useDelta = false,
      wakeMode: false | 'instant' | 'blitz' = false,
      overlapMs = 0
    ): Promise<boolean> => {
      if (wakeMode !== false) {
        // Abort any zombie pre-lock socket so unlock refresh is never blocked
        if (activeFetchAbortRef.current) {
          activeFetchAbortRef.current.abort();
          activeFetchAbortRef.current = null;
        }
      } else if (activeFetchAbortRef.current) {
        // Do not stack duplicate routine 20s polls
        return false;
      }

      const controller = new AbortController();
      activeFetchAbortRef.current = controller;
      const abortTimer = setTimeout(() => {
        controller.abort();
      }, 7000);

      if (wakeMode !== false) {
        setIsWakeRefreshing(true);
      }

      try {
        const hasRealItems =
          hasHydratedRiverRef.current && itemsRef.current.some((it) => !isMockNewsItem(it.id));
        const sinceMs =
          useDelta && hasRealItems && latestPublishedMsRef.current > 0
            ? Math.max(0, latestPublishedMsRef.current - overlapMs)
            : 0;
        const params = new URLSearchParams();
        if (sinceMs > 0) params.set('since', String(sinceMs));
        if (useDelta && serverCursorMsRef.current > 0) {
          params.set('cursor', String(serverCursorMsRef.current));
          if (serverBootIdRef.current) {
            params.set('boot', serverBootIdRef.current);
          }
        }
        if (wakeMode !== false) {
          params.set('wake', '1');
          params.set('stage', wakeMode);
          params.set('_t', String(Date.now()));
        } else {
          // 8-second edge coalescing bucket for routine adaptive polls
          params.set('_b', String(Math.floor(Date.now() / 8000)));
        }
        const endpoint = `/api/news/river?${params.toString()}`;

        const res = await fetch(endpoint, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok) return false;
        const data = await res.json();

        if (data.serverMode === 'serverless') {
          setTransportMode('poll');
        }

        if (Array.isArray(data.sourceHealth)) {
          const hasMissingCustom = customFeedsRef.current.some(
            (f) =>
              f.enabled === true &&
              !data.sourceHealth.some((s: SourceHealthEntry) => s.id === `custom-${f.id}`)
          );
          if (hasMissingCustom && !rehydratingCustomRef.current) {
            rehydratingCustomRef.current = true;
            void syncCustomFeedsWithServer(customFeedsRef.current, false).finally(() => {
              rehydratingCustomRef.current = false;
            });
          }
        }

        if (data?.success && Array.isArray(data.items)) {
          lastSuccessfulFetchAtRef.current = Date.now();
          if (typeof data.serverBootId === 'string' && data.serverBootId.length > 0) {
            if (serverBootIdRef.current && serverBootIdRef.current !== data.serverBootId) {
              serverCursorMsRef.current =
                typeof data.serverCursorMs === 'number' && Number.isFinite(data.serverCursorMs)
                  ? data.serverCursorMs
                  : 0;
            } else if (
              typeof data.serverCursorMs === 'number' &&
              Number.isFinite(data.serverCursorMs)
            ) {
              serverCursorMsRef.current = data.serverCursorMs;
            }
            serverBootIdRef.current = data.serverBootId;
          } else if (
            typeof data.serverCursorMs === 'number' &&
            Number.isFinite(data.serverCursorMs)
          ) {
            serverCursorMsRef.current = data.serverCursorMs;
          }
          lastFetchMetaRef.current = {
            sourceHealth: Array.isArray(data.sourceHealth) ? data.sourceHealth : undefined,
            itemCount: data.items.length,
          };

          if (data.items.length === 0) {
            React.startTransition(() => {
              if (Array.isArray(data.sourceHealth) && data.sourceHealth.length > 0) {
                setSourceHealth(data.sourceHealth);
              }
              if (data.lastSyncTime) setLastSyncTime(data.lastSyncTime);
            });
            return true;
          }

          if (!hasHydratedRiverRef.current && !useDelta) {
            data.items.forEach((it: NewsItem) => seenItemIdsRef.current.add(it.id));
            hasHydratedRiverRef.current = true;
            React.startTransition(() => {
              if (Array.isArray(data.sourceHealth) && data.sourceHealth.length > 0) {
                setSourceHealth(data.sourceHealth);
              }
              if (data.lastSyncTime) setLastSyncTime(data.lastSyncTime);
              setItems((prev) => mergeRiverDispatches(prev, data.items).merged);
            });
            return true;
          }

          React.startTransition(() => {
            if (Array.isArray(data.sourceHealth) && data.sourceHealth.length > 0) {
              setSourceHealth(data.sourceHealth);
            }
            if (data.lastSyncTime) setLastSyncTime(data.lastSyncTime);
            setItems((prev) => {
              const { merged, addedCount, addedIds } = mergeRiverDispatches(prev, data.items);
              if (addedCount > 0) {
                markFreshArrivals(addedIds);
                if (respectScrollNotice && window.scrollY >= 160) {
                  setNewWireAlertCount((c) => c + addedCount);
                }
              }
              return addedCount > 0 ? merged : prev;
            });
          });

          return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        clearTimeout(abortTimer);
        if (activeFetchAbortRef.current === controller) {
          activeFetchAbortRef.current = null;
          setIsWakeRefreshing(false);
        }
      }
    },
    [markFreshArrivals, syncCustomFeedsWithServer]
  );

  // Manual / scheduled wire sync (parallel upstream + custom feeds, overlap-delta fetch when hydrated)
  const handleSyncGoogleNews = useCallback(async () => {
    setIsSyncingGoogleNews(true);
    try {
      const hasCustom = customFeedsRef.current.some((f) => f.enabled);
      const [syncRes] = await Promise.all([
        fetch('/api/news/sync-google-news', { method: 'POST' }),
        hasCustom ? syncCustomFeedsWithServer(customFeedsRef.current, true) : Promise.resolve(),
      ]);
      const syncData = await syncRes.json().catch(() => null);
      if (syncData?.sourceHealth) {
        setSourceHealth(syncData.sourceHealth);
      }
      if (syncData?.lastSyncTime) {
        setLastSyncTime(syncData.lastSyncTime);
      }
      if (hasHydratedRiverRef.current) {
        await fetchRiverSnapshot(false, true, 'instant', 15 * 60 * 1000);
      } else {
        await fetchRiverSnapshot(false, false);
      }
    } catch {
      // silent
    } finally {
      setIsSyncingGoogleNews(false);
    }
  }, [fetchRiverSnapshot, syncCustomFeedsWithServer]);

  // Recover stale / errored direct wires on demand via cache-busted pull & Google News domain backfill
  const handleHealStaleWires = useCallback(async () => {
    if (isHealingStale) return;
    setIsHealingStale(true);
    try {
      const res = await fetch('/api/news/heal-stale', { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (data?.success) {
        if (Array.isArray(data.sourceHealth)) {
          setSourceHealth(data.sourceHealth);
        }
        if (data.lastSyncTime) {
          setLastSyncTime(data.lastSyncTime);
        }
        if (Array.isArray(data.items) && data.items.length > 0) {
          setItems((prev) => mergeRiverDispatches(prev, data.items).merged);
        }
        setGoogleNewsNotice(
          `Wire Recovery: checked ${data.totalTargets ?? data.checkedCount ?? 0} feeds, healed ${
            data.healedCount || 0
          }, merged ${data.addedCount || 0} live dispatches.`
        );
        setTimeout(() => setGoogleNewsNotice(null), 5000);
      }
    } catch {
      setGoogleNewsNotice('Wire Recovery could not reach backend. Retrying on next sync.');
      setTimeout(() => setGoogleNewsNotice(null), 4000);
    } finally {
      setIsHealingStale(false);
    }
  }, [isHealingStale]);

  const handleValidateAndAddCustomFeed = useCallback(
    async (
      draft: Omit<CustomFeedDefinition, 'id' | 'createdAt'>
    ): Promise<{ ok: boolean; message: string }> => {
      if (customFeedsRef.current.length >= MAX_CUSTOM_FEEDS) {
        return {
          ok: false,
          message: `Maximum of ${MAX_CUSTOM_FEEDS} custom wires reached. Delete one to add another.`,
        };
      }

      const candidate: CustomFeedDefinition = {
        ...draft,
        id: `cw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      };

      try {
        const res = await fetch('/api/news/custom-feeds/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ feed: candidate }),
        });
        const data = await res.json().catch(() => null);

        if (!res.ok || !data?.success) {
          return {
            ok: false,
            message: data?.error || 'Could not validate RSS or topic wire.',
          };
        }

        const verifiedFeed: CustomFeedDefinition = data.feed || candidate;
        setCustomFeeds((prev) => [verifiedFeed, ...prev.filter((f) => f.id !== verifiedFeed.id)]);

        if (Array.isArray(data.sourceHealth)) {
          setSourceHealth(data.sourceHealth);
        }
        if (data.lastSyncTime) {
          setLastSyncTime(data.lastSyncTime);
        }
        if (Array.isArray(data.items) && data.items.length > 0) {
          setItems((prev) => mergeRiverDispatches(prev, data.items).merged);
        }

        const sample = data.sampleTitle ? ` Sample: "${String(data.sampleTitle).slice(0, 75)}"` : '';
        return {
          ok: true,
          message: `Verified · ${data.itemCount || 0} live items from ${
            data.resolvedSourceName || verifiedFeed.name
          }.${sample}`,
        };
      } catch {
        return {
          ok: false,
          message: 'Network error while verifying custom wire.',
        };
      }
    },
    []
  );

  const handleToggleCustomFeed = useCallback(
    async (id: string) => {
      const updated = customFeedsRef.current.map((f) =>
        f.id === id ? { ...f, enabled: !f.enabled } : f
      );
      setCustomFeeds(updated);
      const toggled = updated.find((f) => f.id === id);
      if (toggled && !toggled.enabled) {
        setSourceHealth((prev) => prev.filter((s) => s.id !== `custom-${id}`));
      }
      await syncCustomFeedsWithServer(updated, Boolean(toggled?.enabled));
    },
    [syncCustomFeedsWithServer]
  );

  const handleDeleteCustomFeed = useCallback(
    async (id: string) => {
      const updated = customFeedsRef.current.filter((f) => f.id !== id);
      setCustomFeeds(updated);
      setSourceHealth((prev) => prev.filter((s) => s.id !== `custom-${id}`));
      await syncCustomFeedsWithServer(updated, false);
    },
    [syncCustomFeedsWithServer]
  );

  const handleSyncCustomFeedsNow = useCallback(async () => {
    await syncCustomFeedsWithServer(customFeedsRef.current, true);
  }, [syncCustomFeedsWithServer]);

  const handleExportDeskConfig = useCallback(() => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      themeId,
      themeMode,
      density,
      floodGuard: Boolean(filters.floodGuard),
      watchlistKeywords,
      mutedSources,
      customWorkspaces,
      customFeeds,
      savedSnapshots,
    };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `live-wire-desk-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [
    themeId,
    themeMode,
    density,
    filters.floodGuard,
    watchlistKeywords,
    mutedSources,
    customWorkspaces,
    customFeeds,
    savedSnapshots,
  ]);

  const handleImportDeskConfig = useCallback(
    async (rawJsonText: string): Promise<{ ok: boolean; message: string }> => {
      let parsed: Record<string, unknown>;
      try {
        const candidate = JSON.parse(rawJsonText);
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
          return { ok: false, message: 'Invalid backup file: expected a JSON object.' };
        }
        parsed = candidate as Record<string, unknown>;
      } catch {
        return { ok: false, message: 'Invalid JSON file. Please select a valid desk backup.' };
      }

      const applied: string[] = [];

      if (isValidThemeId(parsed.themeId)) {
        setThemeId(parsed.themeId);
        applied.push('theme');
      }
      if (isValidThemeMode(parsed.themeMode)) {
        setThemeMode(parsed.themeMode);
        applied.push('mode');
      }

      const validDensities: ViewDensity[] = ['compact', 'rich', 'headline_wire', 'terminal_wall'];
      if (typeof parsed.density === 'string' && validDensities.includes(parsed.density as ViewDensity)) {
        setDensity(parsed.density as ViewDensity);
        applied.push('layout');
      }

      if (typeof parsed.floodGuard === 'boolean') {
        const nextFlood = parsed.floodGuard;
        setFilters((prev) => ({ ...prev, floodGuard: nextFlood }));
      }

      if (Array.isArray(parsed.watchlistKeywords)) {
        const cleanKeywords = Array.from(
          new Set(
            parsed.watchlistKeywords
              .filter((k): k is string => typeof k === 'string')
              .map((k) => k.trim())
              .filter((k) => k.length >= 2 && k.length <= 40)
          )
        ).slice(0, 50);
        setWatchlistKeywords(cleanKeywords);
        applied.push(`${cleanKeywords.length} watchlist`);
      }

      if (Array.isArray(parsed.mutedSources)) {
        const cleanMuted = Array.from(
          new Set(
            parsed.mutedSources
              .filter((m): m is string => typeof m === 'string')
              .map((m) => m.trim().toLowerCase())
              .filter(Boolean)
          )
        ).slice(0, 100);
        setMutedSources(cleanMuted);
        applied.push(`${cleanMuted.length} muted`);
      }

      const validTimeRanges = ['all_day', 'last_hour', 'past_3_hours', 'morning'];
      if (Array.isArray(parsed.customWorkspaces)) {
        const cleanWorkspaces: DeskWorkspace[] = [];
        for (const ws of parsed.customWorkspaces) {
          if (!ws || typeof ws !== 'object' || Array.isArray(ws)) continue;
          const rec = ws as Record<string, unknown>;
          const wsFilters = rec.filters as Record<string, unknown> | undefined;
          if (
            typeof rec.id !== 'string' ||
            !rec.id.trim() ||
            typeof rec.name !== 'string' ||
            !rec.name.trim() ||
            !wsFilters ||
            typeof wsFilters !== 'object' ||
            typeof wsFilters.category !== 'string' ||
            typeof wsFilters.subFilter !== 'string' ||
            typeof wsFilters.urgency !== 'string' ||
            typeof wsFilters.timeRange !== 'string' ||
            !validTimeRanges.includes(wsFilters.timeRange)
          ) {
            continue;
          }
          const wsId = rec.id.trim();
          const wsName = rec.name.trim().slice(0, 32);
          const wsCategory = wsFilters.category as DeskWorkspace['filters']['category'];
          const wsSubFilter = wsFilters.subFilter as string;
          const wsUrgency = wsFilters.urgency as string;
          const wsTimeRange = wsFilters.timeRange as DeskWorkspace['filters']['timeRange'];
          const rawTicker = wsFilters.tickerSymbol;
          const wsTickerSymbol: string | null | undefined =
            typeof rawTicker === 'string' ? rawTicker : rawTicker === null ? null : undefined;
          const rawSource = wsFilters.source;
          const wsSource: string | undefined =
            typeof rawSource === 'string' ? rawSource : undefined;
          cleanWorkspaces.push({
            id: wsId,
            name: wsName,
            isPreset: false,
            filters: {
              category: wsCategory,
              subFilter: wsSubFilter,
              urgency: wsUrgency,
              timeRange: wsTimeRange,
              watchlistOnly:
                typeof wsFilters.watchlistOnly === 'boolean' ? wsFilters.watchlistOnly : undefined,
              tickerSymbol: wsTickerSymbol,
              source: wsSource,
              clusterMode:
                wsFilters.clusterMode === 'clustered' || wsFilters.clusterMode === 'raw'
                  ? wsFilters.clusterMode
                  : undefined,
            },
            density:
              typeof rec.density === 'string' && validDensities.includes(rec.density as ViewDensity)
                ? (rec.density as ViewDensity)
                : undefined,
          });
          if (cleanWorkspaces.length >= 20) break;
        }
        setCustomWorkspaces(cleanWorkspaces);
        applied.push(`${cleanWorkspaces.length} desks`);
      }

      if (Array.isArray(parsed.customFeeds)) {
        const cleanFeeds: CustomFeedDefinition[] = [];
        const seenIds = new Set<string>();
        for (const rawFeed of parsed.customFeeds) {
          const normalized = normalizeCustomFeedDefinition(rawFeed);
          if (normalized && !seenIds.has(normalized.id)) {
            seenIds.add(normalized.id);
            cleanFeeds.push(normalized);
            if (cleanFeeds.length >= MAX_CUSTOM_FEEDS) break;
          }
        }
        setCustomFeeds(cleanFeeds);
        applied.push(`${cleanFeeds.length} wires`);
        void syncCustomFeedsWithServer(cleanFeeds, true);
      }

      if (parsed.savedSnapshots && typeof parsed.savedSnapshots === 'object' && !Array.isArray(parsed.savedSnapshots)) {
        const cleanSnapshots: Record<string, NewsItem> = {};
        const entries = Object.entries(parsed.savedSnapshots as Record<string, unknown>);
        const validItems: NewsItem[] = [];
        for (const [key, value] of entries) {
          if (
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            typeof (value as NewsItem).title === 'string' &&
            typeof (value as NewsItem).publishedAt === 'string'
          ) {
            validItems.push(toCompactSnapshot({ ...(value as NewsItem), id: key }));
          }
        }
        validItems
          .sort((a, b) => (new Date(b.publishedAt).getTime() || 0) - (new Date(a.publishedAt).getTime() || 0))
          .slice(0, MAX_SAVED_SNAPSHOTS)
          .forEach((snap) => {
            cleanSnapshots[snap.id] = snap;
          });
        setSavedSnapshots(cleanSnapshots);
        applied.push(`${Object.keys(cleanSnapshots).length} saved`);
      }

      if (applied.length === 0) {
        return { ok: false, message: 'No valid desk settings found in file.' };
      }

      return { ok: true, message: `Imported: ${applied.join(', ')}.` };
    },
    [syncCustomFeedsWithServer]
  );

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
      lastSseActivityRef.current = Date.now();
      setIsSseConnected(true);
    };

    const handleNewDispatches = (event: MessageEvent) => {
      lastSseActivityRef.current = Date.now();
      try {
        const payload = JSON.parse(event.data);
        React.startTransition(() => {
          if (Array.isArray(payload.sourceHealth)) {
            setSourceHealth(payload.sourceHealth);
          }
          if (payload.lastSyncTime) {
            setLastSyncTime(payload.lastSyncTime);
          }
          if (Array.isArray(payload.items) && payload.items.length > 0) {
            const incoming = payload.items as Array<Omit<NewsItem, 'fullContent'> & { fullContent?: string }>;
            setItems((prev) => {
              const { merged, addedCount, addedIds } = mergeRiverDispatches(prev, incoming);
              if (addedCount > 0) {
                if (hasHydratedRiverRef.current) {
                  markFreshArrivals(addedIds);
                }
                if (window.scrollY >= 160) {
                  setNewWireAlertCount((c) => c + addedCount);
                }
              }
              return addedCount > 0 ? merged : prev;
            });
          }
        });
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

    const handleSseMessage = () => {
      lastSseActivityRef.current = Date.now();
    };

    eventSource.addEventListener('open', handleOpen);
    eventSource.addEventListener('message', handleSseMessage);
    eventSource.addEventListener('new_dispatches', handleNewDispatches as EventListener);
    eventSource.addEventListener('error', handleError);

    return () => {
      closedIntentionally = true;
      eventSource.removeEventListener('open', handleOpen);
      eventSource.removeEventListener('message', handleSseMessage);
      eventSource.removeEventListener('new_dispatches', handleNewDispatches as EventListener);
      eventSource.removeEventListener('error', handleError);
      eventSource.close();
      setIsSseConnected(false);
    };
  }, [isAutoStreaming, transportMode, markFreshArrivals, sseReconnectNonce]);

  // Adaptive 10s (NSE/active) / 15s (normal) / 25s (idle >8m) self-scheduling delta poll
  useEffect(() => {
    if (!isAutoStreaming) return;
    if (transportMode === 'sse' && isSseConnected) return;

    let cancelled = false;
    let timerId: number | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      const delayMs = getAdaptivePollIntervalMs();
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        if (document.visibilityState === 'visible') {
          void fetchRiverSnapshot(true, true, false, DELTA_OVERLAP_MS);
        }
        scheduleNext();
      }, delayMs);
    };

    scheduleNext();

    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [isAutoStreaming, transportMode, isSseConnected, fetchRiverSnapshot, getAdaptivePollIntervalMs]);

  // Auto 2-Minute Full Sync when tab is visible
  useEffect(() => {
    if (!isAutoStreaming || transportMode === 'poll') return;
    const syncTimer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        handleSyncGoogleNews();
      }
    }, 120000);
    return () => clearInterval(syncTimer);
  }, [isAutoStreaming, transportMode, handleSyncGoogleNews]);

  // Unified Phone-Unlock PWA + Desktop Website Wake Listener (Wall-Clock Staleness + Radio Recovery Retry + Sleep/Freeze Detector)
  useEffect(() => {
    let cancelled = false;
    let lastHeartbeat = Date.now();

    const triggerWakeSequence = async (attempt = 0) => {
      if (cancelled || !isAutoStreaming) return;
      if (document.visibilityState === 'hidden') return;

      const now = Date.now();
      if (now - mountedAtRef.current < 2500) return;

      const stalenessMs =
        lastSuccessfulFetchAtRef.current > 0 ? now - lastSuccessfulFetchAtRef.current : Infinity;

      // Throttle only when we ALREADY completed a fresh fetch within the last 3.5s
      if (attempt === 0 && stalenessMs < 3500) return;

      if (wakeRetryTimerRef.current) {
        clearTimeout(wakeRetryTimerRef.current);
        wakeRetryTimerRef.current = null;
      }

      setWakeTick((t) => t + 1);

      // Reset zombie SSE sockets suspended by OS sleep or app-switcher throttling
      if (transportMode === 'sse' && now - lastSseActivityRef.current > 45000) {
        setSseReconnectNonce((n) => n + 1);
      }

      const useDelta = stalenessMs < 25 * 60 * 1000;
      const ok = await fetchRiverSnapshot(true, useDelta, 'blitz', 5 * 60 * 1000);

      if (cancelled) return;

      if (!ok && attempt < 2) {
        const delayMs = attempt === 0 ? 1000 : 2500;
        wakeRetryTimerRef.current = setTimeout(() => {
          wakeRetryTimerRef.current = null;
          void triggerWakeSequence(attempt + 1);
        }, delayMs);
        return;
      }

      if (ok && stalenessMs >= 60 * 1000 && customFeedsRef.current.some((f) => f.enabled)) {
        void syncCustomFeedsWithServer(customFeedsRef.current, false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void triggerWakeSequence(0);
      }
    };
    const handleFocus = () => void triggerWakeSequence(0);
    const handlePageShow = () => void triggerWakeSequence(0);
    const handleOnline = () => void triggerWakeSequence(0);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('online', handleOnline);

    // Wall-clock sleep/freeze detector for Android WebAPK / laptop lid resume
    const heartbeatTimer = setInterval(() => {
      const now = Date.now();
      const gap = now - lastHeartbeat;
      lastHeartbeat = now;
      if (gap > 6000 && document.visibilityState === 'visible') {
        void triggerWakeSequence(0);
      }
    }, 2000);

    return () => {
      cancelled = true;
      if (wakeRetryTimerRef.current) {
        clearTimeout(wakeRetryTimerRef.current);
        wakeRetryTimerRef.current = null;
      }
      clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('online', handleOnline);
    };
  }, [isAutoStreaming, transportMode, fetchRiverSnapshot, syncCustomFeedsWithServer]);

  // Initial startup fetch (fast SWR snapshot first; auto-follows up once if feeds are still pending)
  useEffect(() => {
    let cancelled = false;
    let followUpTimer: ReturnType<typeof setTimeout> | null = null;

    fetchRiverSnapshot(false, false).then((ok) => {
      if (cancelled) return;
      if (customFeedsRef.current.some((f) => f.enabled)) {
        void syncCustomFeedsWithServer(customFeedsRef.current, false);
      }
      const meta = lastFetchMetaRef.current;
      const hasPending = Boolean(meta?.sourceHealth?.some((s) => s.status === 'pending'));
      if (!ok || hasPending || !meta || meta.itemCount < 100) {
        followUpTimer = setTimeout(() => {
          if (!cancelled) {
            void fetchRiverSnapshot(false, false);
          }
        }, 3500);
      }
    });

    return () => {
      cancelled = true;
      if (followUpTimer) clearTimeout(followUpTimer);
    };
  }, [fetchRiverSnapshot, syncCustomFeedsWithServer]);

  // 1. Chronological Intelligence Pipelines (Off-main-thread Web Worker with sync fallback)
  const intelWorkerRef = useRef<Worker | null>(null);
  const workerReqIdRef = useRef<number>(0);
  const hasSentNbPriorsToWorkerRef = useRef<boolean>(false);
  const workerInFlightRef = useRef<boolean>(false);
  const workerPendingJobRef = useRef<{
    items: NewsItem[];
    watchlistKeywords: string[];
    mutedSources: string[];
  } | null>(null);
  const workerItemsSnapshotRef = useRef<{ requestId: number; items: NewsItem[] }>({
    requestId: 0,
    items: [],
  });
  const dispatchWorkerJobRef = useRef<
    ((items: NewsItem[], watchlistKeywords: string[], mutedSources: string[]) => void) | null
  >(null);
  const [isWorkerReady, setIsWorkerReady] = useState<boolean>(false);
  const [workerResult, setWorkerResult] = useState<{
    rawRiver: NewsItem[];
    clusteredRiver: NewsItem[];
    topicSpikes: TopicSpikeEntry[];
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') return;
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./workers/wireIntel.worker.ts', import.meta.url), {
        type: 'module',
      });
      intelWorkerRef.current = worker;
      workerInFlightRef.current = false;
      workerPendingJobRef.current = null;
      setIsWorkerReady(true);

      const dispatchJob = (
        jobItems: NewsItem[],
        jobWatchlist: string[],
        jobMuted: string[]
      ) => {
        if (!worker) return;
        const requestId = ++workerReqIdRef.current;
        workerInFlightRef.current = true;
        workerItemsSnapshotRef.current = { requestId, items: jobItems };

        // Strip heavy fields unused by the worker (fullContent, keyTakeaways, imageUrl, _searchText)
        // to keep structured-clone memory footprint tiny even at 8,000+ cached dispatches.
        const slimItems: NewsItem[] = [];
        for (let i = 0; i < jobItems.length; i++) {
          const it = jobItems[i];
          if (!isValidEditorialNewsItem(it)) continue;
          slimItems.push({
            ...it,
            fullContent: '',
            keyTakeaways: [],
            imageUrl: undefined,
            clusteredSources: undefined,
            _searchText: undefined,
          });
        }

        const nbPriors = !hasSentNbPriorsToWorkerRef.current
          ? exportNbPriorsSnapshot()
          : undefined;
        if (nbPriors) {
          hasSentNbPriorsToWorkerRef.current = true;
        }

        const payload: WireIntelWorkerRequest = {
          requestId,
          items: slimItems,
          watchlistKeywords: jobWatchlist,
          mutedSources: jobMuted,
          nowMs: Date.now(),
          nbPriors,
        };
        try {
          worker.postMessage(payload);
        } catch {
          workerInFlightRef.current = false;
          workerPendingJobRef.current = null;
          setIsWorkerReady(false);
        }
      };

      dispatchWorkerJobRef.current = dispatchJob;

      const hydratePatches = (
        patches: WorkerItemPatch[],
        byId: Map<string, NewsItem>,
        includeClusterMeta: boolean
      ): NewsItem[] => {
        const out: NewsItem[] = [];
        for (let i = 0; i < patches.length; i++) {
          const patch = patches[i];
          const base = byId.get(patch.id);
          if (!base) continue;

          const clusteredSources: ClusteredSource[] = [];
          if (includeClusterMeta && patch.clusteredSourceIds && patch.clusteredSourceIds.length > 0) {
            for (let j = 0; j < patch.clusteredSourceIds.length; j++) {
              const child = byId.get(patch.clusteredSourceIds[j]);
              if (!child) continue;
              clusteredSources.push({
                id: child.id,
                source: child.source,
                title: child.title,
                url: child.url,
                timestamp: child.timestamp,
                publishedAt: child.publishedAt,
                isGoogleNews: child.isGoogleNews,
              });
            }
          }

          const baseSearch = `${base.title} ${base.summary} ${base.source} ${(base.tags || []).join(' ')}`;
          let searchText = baseSearch;
          if (clusteredSources.length > 0) {
            const extraParts = new Array<string>(clusteredSources.length * 2);
            for (let j = 0; j < clusteredSources.length; j++) {
              extraParts[j * 2] = clusteredSources[j].source || '';
              extraParts[j * 2 + 1] = clusteredSources[j].title || '';
            }
            searchText = `${baseSearch} ${extraParts.join(' ')}`;
          }

          out.push({
            ...base,
            category: patch.category,
            subCategory: patch.subCategory ?? base.subCategory,
            urgency: patch.urgency,
            clusteredSources,
            isSurge: includeClusterMeta ? Boolean(patch.isSurge) : false,
            surgeWindowMinutes: includeClusterMeta ? patch.surgeWindowMinutes : undefined,
            velocityWiresCount: includeClusterMeta ? (patch.velocityWiresCount ?? 1) : 1,
            signalTags: patch.signalTags ?? [],
            extractedFigures: patch.extractedFigures ?? [],
            matchedWatchlist: patch.matchedWatchlist ?? [],
            _searchText: searchText.toLowerCase(),
          });
        }
        return out;
      };

      worker.onmessage = (event: MessageEvent<WireIntelWorkerResponse>) => {
        workerInFlightRef.current = false;
        const data = event.data;
        if (data && data.requestId === workerReqIdRef.current) {
          if (data.fallbackToSync || !data.rawPatches || !data.clusterPatches) {
            workerPendingJobRef.current = null;
            setIsWorkerReady(false);
            return;
          }
          const snapshot = workerItemsSnapshotRef.current.items;
          const byId = new Map<string, NewsItem>();
          for (let i = 0; i < snapshot.length; i++) {
            byId.set(snapshot[i].id, snapshot[i]);
          }
          hydratePpmiGraphOnMain(data.ppmiGraph);
          mergeWorkerScoopStatsOnMain(data.scoopSnapshot);
          mergeWorkerArcsOnMain(data.narrativeArcs);
          mergeWorkerCausalGraphOnMain(data.causalSnapshot);
          const rawRiver = hydratePatches(data.rawPatches, byId, false);
          const clusteredRiver = hydratePatches(data.clusterPatches, byId, true);
          React.startTransition(() => {
            setWorkerResult({
              rawRiver,
              clusteredRiver,
              topicSpikes: data.topicSpikes,
            });
          });
        }

        const pending = workerPendingJobRef.current;
        if (pending) {
          workerPendingJobRef.current = null;
          dispatchJob(pending.items, pending.watchlistKeywords, pending.mutedSources);
        }
      };

      worker.onerror = () => {
        workerInFlightRef.current = false;
        workerPendingJobRef.current = null;
        setIsWorkerReady(false);
      };
    } catch {
      setIsWorkerReady(false);
    }

    return () => {
      dispatchWorkerJobRef.current = null;
      workerInFlightRef.current = false;
      workerPendingJobRef.current = null;
      if (worker) {
        worker.terminate();
      }
      intelWorkerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const dispatchJob = dispatchWorkerJobRef.current;
    if (!isWorkerReady || !dispatchJob) return;
    if (workerInFlightRef.current) {
      workerPendingJobRef.current = { items, watchlistKeywords, mutedSources };
      return;
    }
    dispatchJob(items, watchlistKeywords, mutedSources);
  }, [isWorkerReady, items, watchlistKeywords, mutedSources, wakeTick]);

  const useSyncFallback = !isWorkerReady || workerResult === null;

  const syncRawProcessedRiver = useMemo(() => {
    if (!useSyncFallback) return [];
    return processNewsRiver(items, watchlistKeywords, mutedSources, { skipClustering: true });
  }, [useSyncFallback, items, watchlistKeywords, mutedSources]);

  const rawProcessedRiver = useSyncFallback ? syncRawProcessedRiver : workerResult.rawRiver;

  const syncClusteredRiver = useMemo(() => {
    if (!useSyncFallback) return [];
    if (filters.clusterMode === 'raw') {
      return syncRawProcessedRiver;
    }
    return processNewsRiver(items, watchlistKeywords, mutedSources);
  }, [
    useSyncFallback,
    items,
    watchlistKeywords,
    mutedSources,
    filters.clusterMode,
    syncRawProcessedRiver,
  ]);

  const clusteredRiver =
    filters.clusterMode === 'raw'
      ? rawProcessedRiver
      : useSyncFallback
      ? syncClusteredRiver
      : workerResult.clusteredRiver;

  // 2. O(N) Bookmark Overlay
  const rawRiverWithBookmarks = useMemo(() => {
    return rawProcessedRiver.map((item) => ({
      ...item,
      bookmarked: Boolean(savedSnapshots[item.id]),
    }));
  }, [rawProcessedRiver, savedSnapshots]);

  rawRiverRef.current = rawRiverWithBookmarks;

  const processedRiver = useMemo(() => {
    if (filters.clusterMode === 'raw') {
      return rawRiverWithBookmarks;
    }
    return clusteredRiver.map((item) => ({
      ...item,
      bookmarked: Boolean(savedSnapshots[item.id]),
    }));
  }, [clusteredRiver, savedSnapshots, filters.clusterMode, rawRiverWithBookmarks]);

  useEffect(() => {
    latestRiverTsRef.current = processedRiver.reduce((max, it) => {
      const t = new Date(it.publishedAt).getTime();
      return !Number.isNaN(t) && t > max ? t : max;
    }, 0);
  }, [processedRiver]);

  const savedSnapshotsRef = useRef(savedSnapshots);
  savedSnapshotsRef.current = savedSnapshots;

  // Toggle snapshot bookmark
  const handleToggleBookmark = useCallback(
    (id: string, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      const wasSaved = Boolean(savedSnapshotsRef.current[id]);
      triggerHaptic(wasSaved ? 'light' : 'success');
      if (!wasSaved) {
        const addedItem =
          processedRiver.find((it) => it.id === id) || items.find((it) => it.id === id);
        if (addedItem) {
          recordUserStoryAffinity(addedItem, 1.8);
        }
      }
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
          recordUserStoryAffinity(item, 1.5);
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

    if (!isAutoStreaming || newlyArrived.length === 0) {
      return;
    }

    const alertCandidates = newlyArrived.filter(
      (it) =>
        it.urgency === 'flash' ||
        it.isSurge ||
        (it.matchedWatchlist && it.matchedWatchlist.length > 0)
    );

    if (alertCandidates.length > 0) {
      const { next, added } = appendAlertsToInbox(alertInboxRef.current, alertCandidates);
      if (added.length > 0) {
        alertInboxRef.current = next;
        setAlertInbox(next);
        if (browserNotifEnabledRef.current) {
          sendBrowserAlertNotification(added[0], (entryId) => {
            setSelectedStoryId(entryId);
            setAlertInbox((curr) => {
              const updated = curr.map((e) => (e.id === entryId ? { ...e, read: true } : e));
              saveAlertInbox(updated);
              return updated;
            });
          });
        }
      }
    }

    if (!isAudioSquawkEnabled || isPlayingAudio) {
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

  const unreadAlertCount = useMemo(
    () => alertInbox.reduce((acc, entry) => acc + (entry.read ? 0 : 1), 0),
    [alertInbox]
  );

  const handleToggleBrowserNotif = useCallback(async () => {
    if (browserNotifEnabled) {
      setBrowserNotifEnabled(false);
      saveBrowserNotifPref(false);
      return;
    }
    const perm = await requestBrowserNotifPermission();
    const enabled = perm === 'granted';
    setBrowserNotifEnabled(enabled);
    saveBrowserNotifPref(enabled);
  }, [browserNotifEnabled]);

  const handleMarkAllAlertsRead = useCallback(() => {
    setAlertInbox((prev) => {
      const next = prev.map((e) => (e.read ? e : { ...e, read: true }));
      saveAlertInbox(next);
      return next;
    });
  }, []);

  const handleClearAlerts = useCallback(() => {
    setAlertInbox([]);
    saveAlertInbox([]);
  }, []);

  const handleSelectAlertEntry = useCallback(
    (entry: AlertInboxEntry) => {
      setAlertInbox((prev) => {
        const next = prev.map((e) => (e.id === entry.id ? { ...e, read: true } : e));
        saveAlertInbox(next);
        return next;
      });
      setSelectedStoryId(entry.id);
    },
    []
  );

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

  // 2.5. Streaming EWMA Z-Score Topic Spike Radar (Computed in Web Worker with sync fallback)
  const syncTopicSpikes = useMemo(() => {
    if (!useSyncFallback) return [];
    return computeTopicVelocitySpikes(processedRiver);
  }, [useSyncFallback, processedRiver, wakeTick]);

  const topicSpikes = useSyncFallback ? syncTopicSpikes : workerResult.topicSpikes;

  // 3. Apply UI Filters (Strict chronological publish-time descending order preserved by default;
  // switches to Okapi BM25 + exponential time-decay priority rank only when sortMode === 'priority')
  // Automatically promote & unbundle raw per-publisher articles whenever filters.source !== 'all' or clusterMode === 'raw'
  const filteredItems = useMemo(() => {
    const activeRiver =
      deferredFilters.source !== 'all' || deferredFilters.clusterMode === 'raw'
        ? rawRiverWithBookmarks
        : processedRiver;
    const nowMs = Date.now();
    const todayISTKey =
      deferredFilters.timeRange === 'morning' ? getISTDateKey(new Date(nowMs)) : '';
    const sourceFilterLower =
      deferredFilters.source !== 'all' ? deferredFilters.source.trim().toLowerCase() : '';
    const sourceFilterCanonical = sourceFilterLower
      ? getPublisherMeta(deferredFilters.source).canonicalKey
      : '';
    const matchesSearch = compileSearchQuery(deferredFilters.searchQuery);
    const spikeTermLower = (deferredFilters.spikeTerm || '').trim().toLowerCase();

    const matched = activeRiver.filter((item) => {
      if (deferredFilters.category !== 'all' && item.category !== deferredFilters.category) {
        return false;
      }
      if (
        deferredFilters.category !== 'all' &&
        deferredFilters.subFilter !== 'all' &&
        !matchesDeskSubFilter(item, deferredFilters.subFilter)
      ) {
        return false;
      }
      if (deferredFilters.urgency === 'flash_or_surge') {
        if (item.urgency !== 'flash' && !item.isSurge) {
          return false;
        }
      } else if (deferredFilters.urgency === 'surge') {
        if (!item.isSurge) {
          return false;
        }
      } else if (
        deferredFilters.urgency !== 'all' &&
        item.urgency !== deferredFilters.urgency
      ) {
        return false;
      }
      if (
        deferredFilters.tickerSymbol &&
        !matchesTickerSymbol(item, deferredFilters.tickerSymbol)
      ) {
        return false;
      }
      if (
        deferredFilters.watchlistOnly &&
        (!item.matchedWatchlist || item.matchedWatchlist.length === 0)
      ) {
        return false;
      }
      if (deferredFilters.timeRange !== 'all_day') {
        const pubMs = new Date(item.publishedAt).getTime();
        if (Number.isNaN(pubMs)) return false;
        if (deferredFilters.timeRange === 'last_hour' && nowMs - pubMs > 60 * 60 * 1000) {
          return false;
        }
        if (
          deferredFilters.timeRange === 'past_3_hours' &&
          nowMs - pubMs > 3 * 60 * 60 * 1000
        ) {
          return false;
        }
        if (
          deferredFilters.timeRange === 'morning' &&
          getISTDateKey(new Date(pubMs)) !== todayISTKey
        ) {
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
      if (spikeTermLower || matchesSearch) {
        const searchableText =
          item._searchText ||
          `${item.title} ${item.summary} ${item.source}`.toLowerCase();
        if (spikeTermLower && !searchableText.includes(spikeTermLower)) {
          return false;
        }
        if (matchesSearch && !matchesSearch(searchableText)) {
          return false;
        }
      }
      return true;
    });

    if (deferredFilters.sortMode === 'priority') {
      return rankRiverByPriority(matched, activeRiver, {
        searchQuery: deferredFilters.searchQuery || deferredFilters.spikeTerm || '',
      }).rankedItems;
    }
    if (deferredFilters.floodGuard && deferredFilters.source === 'all') {
      return applyFloodGuardPacing(matched);
    }
    return matched;
  }, [processedRiver, rawRiverWithBookmarks, deferredFilters, wakeTick]);

  // Terminal Wall items respect all global filters (search, spikeTerm, timeRange, ticker, urgency, watchlist, source)
  // while letting the 3 independent columns classify desks by category.
  const wallItems = useMemo(() => {
    if (density !== 'terminal_wall') return filteredItems;
    const activeRiver =
      deferredFilters.source !== 'all' || deferredFilters.clusterMode === 'raw'
        ? rawRiverWithBookmarks
        : processedRiver;
    const nowMs = Date.now();
    const todayISTKey =
      deferredFilters.timeRange === 'morning' ? getISTDateKey(new Date(nowMs)) : '';
    const sourceFilterLower =
      deferredFilters.source !== 'all' ? deferredFilters.source.trim().toLowerCase() : '';
    const sourceFilterCanonical = sourceFilterLower
      ? getPublisherMeta(deferredFilters.source).canonicalKey
      : '';
    const matchesSearch = compileSearchQuery(deferredFilters.searchQuery);
    const spikeTermLower = (deferredFilters.spikeTerm || '').trim().toLowerCase();

    const matchedWall = activeRiver.filter((item) => {
      if (deferredFilters.urgency === 'flash_or_surge') {
        if (item.urgency !== 'flash' && !item.isSurge) return false;
      } else if (deferredFilters.urgency === 'surge') {
        if (!item.isSurge) return false;
      } else if (
        deferredFilters.urgency !== 'all' &&
        item.urgency !== deferredFilters.urgency
      ) {
        return false;
      }
      if (
        deferredFilters.tickerSymbol &&
        !matchesTickerSymbol(item, deferredFilters.tickerSymbol)
      ) {
        return false;
      }
      if (
        deferredFilters.watchlistOnly &&
        (!item.matchedWatchlist || item.matchedWatchlist.length === 0)
      ) {
        return false;
      }
      if (deferredFilters.timeRange !== 'all_day') {
        const pubMs = new Date(item.publishedAt).getTime();
        if (Number.isNaN(pubMs)) return false;
        if (deferredFilters.timeRange === 'last_hour' && nowMs - pubMs > 60 * 60 * 1000)
          return false;
        if (
          deferredFilters.timeRange === 'past_3_hours' &&
          nowMs - pubMs > 3 * 60 * 60 * 1000
        )
          return false;
        if (
          deferredFilters.timeRange === 'morning' &&
          getISTDateKey(new Date(pubMs)) !== todayISTKey
        )
          return false;
      }
      if (sourceFilterLower) {
        const matchesSourceName = (name: string) => {
          const lower = name.trim().toLowerCase();
          if (lower === sourceFilterLower) return true;
          return getPublisherMeta(name).canonicalKey === sourceFilterCanonical;
        };
        const matchesPrimary = matchesSourceName(item.source);
        const matchesCluster = (item.clusteredSources || []).some((c) =>
          matchesSourceName(c.source)
        );
        if (!matchesPrimary && !matchesCluster) return false;
      }
      if (spikeTermLower || matchesSearch) {
        const searchableText =
          item._searchText ||
          `${item.title} ${item.summary} ${item.source}`.toLowerCase();
        if (spikeTermLower && !searchableText.includes(spikeTermLower)) {
          return false;
        }
        if (matchesSearch && !matchesSearch(searchableText)) {
          return false;
        }
      }
      return true;
    });

    if (deferredFilters.sortMode === 'priority') {
      return rankRiverByPriority(matchedWall, activeRiver, {
        searchQuery: deferredFilters.searchQuery || deferredFilters.spikeTerm || '',
      }).rankedItems;
    }
    if (deferredFilters.floodGuard && deferredFilters.source === 'all') {
      return applyFloodGuardPacing(matchedWall);
    }
    return matchedWall;
  }, [density, filteredItems, processedRiver, rawRiverWithBookmarks, deferredFilters, wakeTick]);

  const selectedStory = useMemo(() => {
    if (!selectedStoryId) return null;
    return (
      processedRiver.find((i) => i.id === selectedStoryId) ||
      rawRiverWithBookmarks.find((i) => i.id === selectedStoryId) ||
      savedSnapshots[selectedStoryId] ||
      null
    );
  }, [processedRiver, rawRiverWithBookmarks, savedSnapshots, selectedStoryId]);

  // Bidirectional living-brain dwell/bounce feedback when switching or closing reader
  const storyOpenedAtRef = useRef<{ item: NewsItem; openedAt: number } | null>(null);
  useEffect(() => {
    const prev = storyOpenedAtRef.current;
    const prevId = prev?.item.id || null;
    const nextId = selectedStory?.id || null;

    if (prev && prevId !== nextId) {
      const dwellMs = Date.now() - prev.openedAt;
      if (dwellMs < 2500 && !savedSnapshotsRef.current[prev.item.id]) {
        recordUserStoryAffinity(prev.item, -0.35);
      } else if (dwellMs >= 12000) {
        recordUserStoryAffinity(prev.item, 0.9);
      }
    }

    if (selectedStory && prevId !== nextId) {
      storyOpenedAtRef.current = { item: selectedStory, openedAt: Date.now() };
    } else if (!selectedStory) {
      storyOpenedAtRef.current = null;
    }
  }, [selectedStory]);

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
        } else if (isAlertInboxOpen) {
          setIsAlertInboxOpen(false);
        } else if (isSourceStatusOpen) {
          setIsSourceStatusOpen(false);
        } else if (selectedStoryId) {
          speechController.stop('reader');
          setSelectedStoryId(null);
        }
        return;
      }

      if (isDigestOpen || isBookmarksOpen || isAlertInboxOpen) return;

      if (key >= '1' && key <= '6') {
        const ws = allWorkspaces[Number(key) - 1];
        if (ws) {
          e.preventDefault();
          handleApplyWorkspace(ws);
        }
        return;
      }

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
    isAlertInboxOpen,
    isSourceStatusOpen,
    handleToggleBookmark,
    allWorkspaces,
    handleApplyWorkspace,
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

  // 1:1 scroll-coupled sticky header physics on phones (<768px) with zero blank gap
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let ticking = false;

    const resetIfForcedVisible = () => {
      const hasOpenOverlay =
        isSourceStatusOpen || isDigestOpen || isBookmarksOpen || isAlertInboxOpen || isSplitOpen;
      const isSearchFocused =
        document.activeElement === searchInputRef.current;
      const y = Math.max(0, window.scrollY || 0);

      if (window.innerWidth >= 768) {
        const shell = stickyShellRef.current;
        headerOffsetRef.current = 0;
        if (shell) {
          shell.dataset.snapping = 'false';
          shell.style.transform = 'translate3d(0, 0, 0)';
        }
        return true;
      }

      if (hasOpenOverlay || isSearchFocused || isMobileSearchOpen || y <= 4) {
        if (headerOffsetRef.current !== 0) {
          revealStickyHeaderNow();
        } else if (stickyShellRef.current) {
          stickyShellRef.current.style.transform = 'translate3d(0, 0, 0)';
        }
        return true;
      }
      return false;
    };

    resetIfForcedVisible();

    const handleScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const shell = stickyShellRef.current;
        if (!shell) return;

        const y = Math.max(0, window.scrollY || 0);
        const delta = y - lastScrollYRef.current;
        lastScrollYRef.current = y;

        if (resetIfForcedVisible()) return;
        if (Math.abs(delta) < 0.5) return;

        const maxHidePx = shell.offsetHeight || 56;
        const rawOffset = Math.min(maxHidePx, Math.max(0, headerOffsetRef.current + delta));
        const nextOffset = Math.min(rawOffset, y);
        headerOffsetRef.current = nextOffset;
        shell.dataset.snapping = 'false';
        shell.style.transform = `translate3d(0, -${nextOffset}px, 0)`;
      });
    };

    const handleResize = () => {
      if (window.innerWidth >= 768) {
        const shell = stickyShellRef.current;
        headerOffsetRef.current = 0;
        if (shell) {
          shell.dataset.snapping = 'false';
          shell.style.transform = 'translate3d(0, 0, 0)';
        }
      } else {
        lastScrollYRef.current = Math.max(0, window.scrollY || 0);
        resetIfForcedVisible();
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
    };
  }, [
    isSourceStatusOpen,
    isDigestOpen,
    isBookmarksOpen,
    isAlertInboxOpen,
    isSplitOpen,
    isMobileSearchOpen,
    revealStickyHeaderNow,
  ]);

  return (
    <div className="min-h-screen w-full max-w-full font-body flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] theme-surface">
      {/* Unified Sticky Top Stack: 34px Market Ticker (hidden on phones by default) + Broadcast Header */}
      <div
        ref={stickyShellRef}
        className="mobile-sticky-shell sticky top-0 z-40 w-full max-w-full bg-[var(--bg-canvas)] pwa-safe-top"
        data-snapping="false"
      >
        <MarketTickerBar
          activeTickerSymbol={filters.tickerSymbol}
          onToggleTickerSymbol={handleToggleTickerSymbol}
          className={showMobileTicker ? '' : 'hidden md:flex'}
        />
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
          customFeeds={customFeeds}
          onValidateAndAddCustomFeed={handleValidateAndAddCustomFeed}
          onToggleCustomFeed={handleToggleCustomFeed}
          onDeleteCustomFeed={handleDeleteCustomFeed}
          onSyncCustomFeedsNow={handleSyncCustomFeedsNow}
          onDeepPullSource={(sourceName, domain) => void handleDeepPullSource(sourceName, domain)}
          deepPullingSource={deepPullingSource}
          onHealStaleWires={handleHealStaleWires}
          isHealingStale={isHealingStale}
          totalRiverCount={processedRiver.length}
          onExportDeskConfig={handleExportDeskConfig}
          onImportDeskConfig={handleImportDeskConfig}
          isMobileSearchOpen={isMobileSearchOpen}
          setIsMobileSearchOpen={setIsMobileSearchOpen}
          showMobileTicker={showMobileTicker}
          onToggleMobileTicker={() => setShowMobileTicker((p) => !p)}
          clusterMode={filters.clusterMode || 'clustered'}
          onSetClusterMode={(m) => setFilters((p) => ({ ...p, clusterMode: m }))}
          floodGuard={Boolean(filters.floodGuard)}
          onToggleFloodGuard={() => setFilters((p) => ({ ...p, floodGuard: !p.floodGuard }))}
          onOpenAlerts={() => setIsAlertInboxOpen(true)}
          unreadAlertCount={unreadAlertCount}
          isWakeRefreshing={isWakeRefreshing}
        />
      </div>

      {/* Live Breaking & Surge Ribbon */}
      <BreakingSurgeRibbon
        items={processedRiver}
        onOpenStory={(story) => {
          const idx = filteredItems.findIndex((i) => i.id === story.id);
          if (idx >= 0) setFocusedIndex(idx);
          setSelectedStoryId(story.id);
        }}
      />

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
        onPullGoogleNewsSearch={handlePullGoogleNewsSearch}
        isPullingGoogleNews={isPullingGoogleNews}
        onDeepPullSource={(sourceName) => void handleDeepPullSource(sourceName)}
        isDeepPullingSource={
          filters.source !== 'all' && deepPullingSource === filters.source
        }
        workspaces={allWorkspaces}
        density={density}
        onApplyWorkspace={handleApplyWorkspace}
        onSaveWorkspace={handleSaveWorkspace}
        onDeleteWorkspace={handleDeleteWorkspace}
        spikeCount={topicSpikes.length}
        isSpikeBarVisible={isSpikeBarVisible}
        onToggleSpikeBar={() => {
          triggerHaptic('light');
          setIsSpikeBarVisible((prev) => !prev);
        }}
        showMobileTicker={showMobileTicker}
        onToggleMobileTicker={() => {
          triggerHaptic('light');
          setShowMobileTicker((prev) => !prev);
        }}
      />

      {/* EWMA Z-Score Cross-Publisher Topic Spike Radar (Always Mounted for Smooth Collapse) */}
      <TopicSpikeBar
        spikes={topicSpikes}
        activeSpikeTerm={filters.spikeTerm || null}
        isVisible={isSpikeBarVisible}
        onSelectTerm={(term) => {
          triggerHaptic('light');
          setFilters((prev) => ({
            ...prev,
            spikeTerm:
              (prev.spikeTerm || '').trim().toLowerCase() === term.toLowerCase()
                ? null
                : term,
          }));
        }}
        onClearTerm={() => {
          triggerHaptic('light');
          setFilters((prev) => ({ ...prev, spikeTerm: null }));
        }}
        onDismiss={() => {
          triggerHaptic('light');
          setIsSpikeBarVisible(false);
        }}
      />

      {/* Google News Search Feedback Strip */}
      {googleNewsNotice && (
        <div className="bg-[var(--accent-primary-soft)] border-b border-[var(--accent-primary-border)] px-4 py-2 font-body text-xs font-semibold text-[var(--accent-primary)] text-center">
          {googleNewsNotice}
        </div>
      )}

      {/* Main Split-Capable River Viewport */}
      <div
        data-split-open={isSplitOpen ? 'true' : 'false'}
        className="flex-1 wire-split-river-shell"
      >
        <main
          data-pwa-sheet-open={isSplitOpen ? 'true' : 'false'}
          className="wire-pwa-river-stage max-w-[1840px] w-full mx-auto px-3 sm:px-4 py-4 sm:py-5"
        >
          <NewsRiverList
            items={filteredItems}
            wallItems={wallItems}
            density={density}
            focusedIndex={focusedIndex}
            selectedStoryId={selectedStoryId}
            isSplitOpen={isSplitOpen}
            onOpenStory={(story, idx) => {
              const isDesktop =
                typeof window !== 'undefined' && window.innerWidth >= 768;
              if (!isDesktop) {
                triggerHaptic('light');
                setFocusedIndex(-1);
              } else if (typeof idx === 'number') {
                setFocusedIndex(idx);
              }
              setSelectedStoryId(story.id);
            }}
            onToggleBookmark={handleToggleBookmark}
            onSwipeBookmark={handleToggleBookmark}
            onMuteSource={handleToggleMuteSource}
            onPlayAudio={handlePlayAudio}
            onFilterSource={handleFilterSource}
            activeSourceFilter={filters.source}
            playingAudioId={playingAudioItem?.id || null}
            onResetFilters={() =>
              setFilters((prev) => ({
                category: 'all',
                subFilter: 'all',
                source: 'all',
                urgency: 'all',
                searchQuery: '',
                timeRange: 'all_day',
                watchlistOnly: false,
                tickerSymbol: null,
                clusterMode: 'clustered',
                sortMode: 'chrono',
                spikeTerm: null,
                floodGuard: prev.floodGuard,
              }))
            }
            newWireAlertCount={newWireAlertCount}
            onJumpToNewWires={() => {
              setNewWireAlertCount(0);
              revealStickyHeaderNow();
              rocketScrollToTop();
            }}
            sessionDividerTs={sessionDividerTs}
            onMarkCaughtUp={handleMarkCaughtUp}
            searchQuery={filters.searchQuery}
            onPullGoogleNewsSearch={handlePullGoogleNewsSearch}
            isPullingGoogleNews={isPullingGoogleNews}
            activeTickerSymbol={filters.tickerSymbol}
            activeClusterMode={filters.clusterMode}
            freshArrivalIds={freshArrivalIds}
          />
        </main>
      </div>

      {/* 120 FPS Ring-Free Floating Scroll-to-Top Arrow */}
      <ScrollToTopFab
        isSplitOpen={isSplitOpen}
        hasActiveAudioBar={Boolean(playingAudioItem)}
        hasOpenModalOrSheet={Boolean(
          isDigestOpen || isBookmarksOpen || isAlertInboxOpen || isSourceStatusOpen
        )}
        onBeforeScrollTop={() => {
          setNewWireAlertCount(0);
          revealStickyHeaderNow();
        }}
      />

      {/* Global Voice Reader Bar */}
      <AudioPlayerGlobal
        currentPlayingItem={playingAudioItem}
        isPlaying={isPlayingAudio}
        onTogglePlayPause={handleTogglePlayPauseAudio}
        onStop={handleStopAudio}
      />

      {/* Persistent Right-Side 40% Slide-Over Split Reader Drawer (0ms open, locked 120 FPS) */}
      <ArticleReaderModal
        isOpen={Boolean(selectedStory)}
        item={selectedStory}
        onClose={() => {
          setSelectedStoryId(null);
          if (
            typeof window !== 'undefined' &&
            (window.innerWidth < 768 ||
              window.matchMedia?.('(pointer: coarse)').matches)
          ) {
            setFocusedIndex(-1);
            const active = document.activeElement as HTMLElement | null;
            if (active && active.closest('main')) {
              active.blur();
            }
          }
        }}
        onToggleBookmark={(id) => handleToggleBookmark(id)}
        allRiverItems={processedRiver}
        rawRiverItems={rawRiverWithBookmarks}
        watchlistKeywords={watchlistKeywords}
        onSelectRelatedStory={(story) => {
          const idx = filteredItems.findIndex((i) => i.id === story.id);
          if (idx >= 0) setFocusedIndex(idx);
          setSelectedStoryId(story.id);
        }}
      />

      {/* Instant Client-Side 1-Hour Wire Digest Modal */}
      <AnimatePresence>
        {isDigestOpen && (
          <WireDigestModal
            key="wire-digest-modal"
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
      </AnimatePresence>

      {/* Saved Bookmarks Modal */}
      <AnimatePresence>
        {isBookmarksOpen && (
          <BookmarksModal
            key="bookmarks-modal"
            items={bookmarkedItems}
            onClose={() => setIsBookmarksOpen(false)}
            onOpenStory={(story) => {
              setSelectedStoryId(story.id);
            }}
            onRemoveBookmark={(id) => handleToggleBookmark(id)}
          />
        )}
      </AnimatePresence>

      {/* Alert Inbox History Modal */}
      <AnimatePresence>
        {isAlertInboxOpen && (
          <AlertInboxModal
            key="alert-inbox-modal"
            entries={alertInbox}
            browserNotifEnabled={browserNotifEnabled}
            onToggleBrowserNotif={() => void handleToggleBrowserNotif()}
            onMarkAllRead={handleMarkAllAlertsRead}
            onClearAll={handleClearAlerts}
            onSelectEntry={handleSelectAlertEntry}
            onClose={() => setIsAlertInboxOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Broadcast Footer (extra bottom clearance above mobile thumb nav) */}
      <footer
        data-split-open={isSplitOpen ? 'true' : 'false'}
        className="mt-auto wire-split-river-shell border-t border-[var(--border-subtle)] py-5 pb-20 md:pb-5 px-4 text-xs bg-[var(--bg-surface)] text-[var(--text-muted)] theme-surface"
      >
        <div className="max-w-[1840px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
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
            Shortcuts: J/K Navigate · Enter Read · S Save · 1-6 Desks · E Extract · O Original · / Search · Esc Close
          </div>
        </div>
      </footer>

      {/* Fixed Bottom Thumb-Navigation Bar (Mobile & Standalone PWA only) */}
      <MobileBottomNav
        activeTab={isDigestOpen ? 'digest' : isBookmarksOpen ? 'saved' : 'wire'}
        bookmarkedCount={bookmarkedItems.length}
        isSyncing={isSyncingGoogleNews}
        onTapWire={() => {
          setIsDigestOpen(false);
          setIsBookmarksOpen(false);
          setIsAlertInboxOpen(false);
          revealStickyHeaderNow();
          rocketScrollToTop();
        }}
        onTapSearch={() => {
          setIsDigestOpen(false);
          setIsBookmarksOpen(false);
          setIsAlertInboxOpen(false);
          revealStickyHeaderNow();
          setIsMobileSearchOpen(true);
          rocketScrollToTop();
          setTimeout(() => {
            searchInputRef.current?.focus();
          }, 120);
        }}
        onTapDigest={() => {
          setIsBookmarksOpen(false);
          setIsAlertInboxOpen(false);
          setIsDigestOpen(true);
        }}
        onTapSaved={() => {
          setIsDigestOpen(false);
          setIsAlertInboxOpen(false);
          setIsBookmarksOpen(true);
        }}
        onTapSync={() => {
          void handleSyncGoogleNews();
        }}
      />
    </div>
  );
}
