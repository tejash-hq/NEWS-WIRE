import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Radio,
  Activity,
  Search,
  Volume2,
  VolumeX,
  ListFilter,
  LayoutList,
  Grid2X2,
  Columns3,
  Clock,
  BookmarkCheck,
  RefreshCw,
  Bell,
  Plus,
  X,
  Filter,
  Server,
  EyeOff,
  Eye,
  Globe,
  Sun,
  Moon,
  Palette,
  Check,
  Trash2,
  Rss,
  Download,
  Upload,
  SlidersHorizontal,
} from 'lucide-react';
import { LiveWireLogo } from './LiveWireLogo';
import {
  ViewDensity,
  SourceHealthEntry,
  ThemeId,
  ThemeMode,
  CustomFeedDefinition,
  NewsCategory,
} from '../types';
import { getPublisherMeta } from '../lib/storyIntelligence';
import { THEME_DEFINITIONS } from '../lib/themeConfig';
import { buildGoogleNewsTopicUrl } from '../lib/customFeeds';

interface HeaderProps {
  density: ViewDensity;
  setDensity: (d: ViewDensity) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  isAutoStreaming: boolean;
  setIsAutoStreaming: (val: boolean) => void;
  isSseConnected?: boolean;
  transportMode?: 'sse' | 'poll';
  isAudioSquawkEnabled: boolean;
  setIsAudioSquawkEnabled: (val: boolean) => void;
  watchlistKeywords: string[];
  onAddWatchlistKeyword: (kw: string) => void;
  onRemoveWatchlistKeyword: (kw: string) => void;
  watchlistMatchCount: number;
  watchlistOnly: boolean;
  setWatchlistOnly: (val: boolean) => void;
  onTestSquawk: () => void;
  onSyncGoogleNews: () => void;
  isSyncingGoogleNews: boolean;
  onPullGoogleNewsSearch: (query: string) => void;
  isPullingGoogleNews: boolean;
  onOpenBriefing: () => void;
  onOpenBookmarks: () => void;
  bookmarkedCount: number;
  sourceHealth: SourceHealthEntry[];
  mutedSources: string[];
  onToggleMuteSource: (sourceKey: string) => void;
  onClearMutedSources: () => void;
  isSourceStatusOpen: boolean;
  setIsSourceStatusOpen: React.Dispatch<React.SetStateAction<boolean>>;
  themeId: ThemeId;
  themeMode: ThemeMode;
  onSelectTheme: (theme: ThemeId) => void;
  onToggleThemeMode: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  customFeeds: CustomFeedDefinition[];
  onValidateAndAddCustomFeed: (
    draft: Omit<CustomFeedDefinition, 'id' | 'createdAt'>
  ) => Promise<{ ok: boolean; message: string }>;
  onToggleCustomFeed: (id: string) => Promise<void>;
  onDeleteCustomFeed: (id: string) => Promise<void>;
  onSyncCustomFeedsNow: () => Promise<void>;
  onDeepPullSource?: (sourceName: string, domain?: string) => void;
  deepPullingSource?: string | null;
  onHealStaleWires?: () => void;
  isHealingStale?: boolean;
  totalRiverCount?: number;
  onExportDeskConfig?: () => void;
  onImportDeskConfig?: (rawJsonText: string) => Promise<{ ok: boolean; message: string }>;
  isMobileSearchOpen?: boolean;
  setIsMobileSearchOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  showMobileTicker?: boolean;
  onToggleMobileTicker?: () => void;
  clusterMode?: 'clustered' | 'raw';
  onSetClusterMode?: (mode: 'clustered' | 'raw') => void;
  floodGuard?: boolean;
  onToggleFloodGuard?: () => void;
  onOpenAlerts?: () => void;
  unreadAlertCount?: number;
  isWakeRefreshing?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  density,
  setDensity,
  searchQuery,
  setSearchQuery,
  searchInputRef,
  isAutoStreaming,
  setIsAutoStreaming,
  isSseConnected = false,
  transportMode = 'sse',
  isAudioSquawkEnabled,
  setIsAudioSquawkEnabled,
  watchlistKeywords,
  onAddWatchlistKeyword,
  onRemoveWatchlistKeyword,
  watchlistMatchCount,
  watchlistOnly,
  setWatchlistOnly,
  onTestSquawk,
  onSyncGoogleNews,
  isSyncingGoogleNews,
  onPullGoogleNewsSearch,
  isPullingGoogleNews,
  onOpenBriefing,
  onOpenBookmarks,
  bookmarkedCount,
  sourceHealth,
  mutedSources,
  onToggleMuteSource,
  onClearMutedSources,
  isSourceStatusOpen,
  setIsSourceStatusOpen,
  themeId,
  themeMode,
  onSelectTheme,
  onToggleThemeMode,
  customFeeds,
  onValidateAndAddCustomFeed,
  onToggleCustomFeed,
  onDeleteCustomFeed,
  onSyncCustomFeedsNow,
  onDeepPullSource,
  deepPullingSource = null,
  onHealStaleWires,
  isHealingStale = false,
  totalRiverCount = 0,
  onExportDeskConfig,
  onImportDeskConfig,
  isMobileSearchOpen = false,
  setIsMobileSearchOpen,
  showMobileTicker = false,
  onToggleMobileTicker,
  clusterMode = 'clustered',
  onSetClusterMode,
  floodGuard = false,
  onToggleFloodGuard,
  onOpenAlerts,
  unreadAlertCount = 0,
  isWakeRefreshing = false,
}) => {
  const [timeString, setTimeString] = useState<string>('');
  const [isWatchlistOpen, setIsWatchlistOpen] = useState<boolean>(false);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState<boolean>(false);
  const [isMobileSettingsOpen, setIsMobileSettingsOpen] = useState<boolean>(false);
  const [newKeyword, setNewKeyword] = useState<string>('');
  const [sourceFilterText, setSourceFilterText] = useState<string>('');
  const [sourceSubFilter, setSourceSubFilter] = useState<
    'all' | 'hot' | 'healed' | 'stale_err' | 'muted'
  >('all');
  const [sourcesTab, setSourcesTab] = useState<'all' | 'custom'>('all');
  const [customMode, setCustomMode] = useState<'gnews_topic' | 'rss'>('gnews_topic');
  const [customName, setCustomName] = useState<string>('');
  const [customTopicQuery, setCustomTopicQuery] = useState<string>('');
  const [customRssUrl, setCustomRssUrl] = useState<string>('');
  const [customWhenWindow, setCustomWhenWindow] =
    useState<CustomFeedDefinition['whenWindow']>('2h');
  const [customCategory, setCustomCategory] = useState<NewsCategory>('india_markets');
  const [isValidatingCustomFeed, setIsValidatingCustomFeed] = useState<boolean>(false);
  const [isSyncingCustomFeeds, setIsSyncingCustomFeeds] = useState<boolean>(false);
  const [customFeedNotice, setCustomFeedNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [deskImportStatus, setDeskImportStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const deskImportInputRef = useRef<HTMLInputElement | null>(null);
  const watchlistRef = useRef<HTMLDivElement | null>(null);
  const sourceStatusRef = useRef<HTMLDivElement | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  const activeThemeDef = useMemo(
    () => THEME_DEFINITIONS.find((t) => t.id === themeId) || THEME_DEFINITIONS[0],
    [themeId]
  );

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeString(
        now
          .toLocaleTimeString('en-US', {
            timeZone: 'Asia/Kolkata',
            hour12: true,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
          .toUpperCase() + ' IST'
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!isWatchlistOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (watchlistRef.current && !watchlistRef.current.contains(e.target as Node)) {
        setIsWatchlistOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsWatchlistOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isWatchlistOpen]);

  useEffect(() => {
    if (!isSourceStatusOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (sourceStatusRef.current && !sourceStatusRef.current.contains(e.target as Node)) {
        setIsSourceStatusOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSourceStatusOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isSourceStatusOpen, setIsSourceStatusOpen]);

  useEffect(() => {
    if (!isThemeMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setIsThemeMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isThemeMenuOpen]);

  useEffect(() => {
    if (!isMobileSettingsOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileSettingsOpen(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isMobileSettingsOpen]);

  const handleKeywordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newKeyword.trim();
    if (!trimmed) return;
    onAddWatchlistKeyword(trimmed);
    setNewKeyword('');
  };

  const mutedSet = useMemo(() => new Set(mutedSources.map((m) => m.toLowerCase())), [mutedSources]);

  const healthCounts = useMemo(() => {
    let live = 0;
    let failover = 0;
    let stale = 0;
    let error = 0;
    let operational = 0;
    let hot = 0;
    let muted = 0;
    let trackedVolume = 0;

    sourceHealth.forEach((s) => {
      if (s.status === 'live') live++;
      else if (s.status === 'failover') failover++;
      else if (s.status === 'stale') stale++;
      else if (s.status === 'error') error++;

      if (
        s.status === 'live' ||
        s.status === 'failover' ||
        (s.status === 'stale' && s.itemCount > 0)
      ) {
        operational++;
      }

      if (s.freshnessTier === 'hot') hot++;

      const pubKey = getPublisherMeta(s.name).canonicalKey;
      if (mutedSet.has(pubKey) || mutedSet.has(s.name.toLowerCase())) {
        muted++;
      }
      trackedVolume += s.itemCount || 0;
    });

    return {
      live,
      failover,
      stale,
      error,
      operational,
      hot,
      muted,
      trackedVolume: trackedVolume || totalRiverCount,
      total: sourceHealth.length,
    };
  }, [sourceHealth, mutedSet, totalRiverCount]);

  const filteredSources = useMemo(() => {
    const q = sourceFilterText.trim().toLowerCase();
    const list = sourceHealth.filter((s) => {
      if (sourceSubFilter === 'hot' && s.freshnessTier !== 'hot') return false;
      if (
        sourceSubFilter === 'healed' &&
        !s.healedViaLiveSearch &&
        s.status !== 'failover'
      ) {
        return false;
      }
      if (sourceSubFilter === 'stale_err' && s.status !== 'stale' && s.status !== 'error') {
        return false;
      }
      if (sourceSubFilter === 'muted') {
        const pubKey = getPublisherMeta(s.name).canonicalKey;
        if (!mutedSet.has(pubKey) && !mutedSet.has(s.name.toLowerCase())) return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.domain.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
      );
    });

    const rank: Record<SourceHealthEntry['status'], number> = {
      live: 0,
      failover: 1,
      stale: 2,
      pending: 3,
      error: 4,
    };
    return [...list].sort((a, b) => {
      const rankDiff = rank[a.status] - rank[b.status];
      if (rankDiff !== 0) return rankDiff;
      const ageA = typeof a.newestAgeMinutes === 'number' ? a.newestAgeMinutes : 999999;
      const ageB = typeof b.newestAgeMinutes === 'number' ? b.newestAgeMinutes : 999999;
      if (ageA !== ageB) return ageA - ageB;
      return b.itemCount - a.itemCount;
    });
  }, [sourceHealth, sourceFilterText, sourceSubFilter, mutedSet]);

  const sourceHealthById = useMemo(() => {
    const map = new Map<string, SourceHealthEntry>();
    for (const s of sourceHealth) {
      map.set(s.id, s);
    }
    return map;
  }, [sourceHealth]);

  const handleAddCustomWireSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isValidatingCustomFeed) return;

    const cleanName = customName.trim();
    if (!cleanName) {
      setCustomFeedNotice({ ok: false, message: 'Please enter a wire name.' });
      return;
    }

    let resolvedUrl = '';
    let topicQuery: string | undefined;
    if (customMode === 'gnews_topic') {
      const q = customTopicQuery.trim();
      if (!q) {
        setCustomFeedNotice({ ok: false, message: 'Please enter a topic query.' });
        return;
      }
      topicQuery = q;
      resolvedUrl = buildGoogleNewsTopicUrl(q, customWhenWindow);
    } else {
      const rawUrl = customRssUrl.trim();
      if (!rawUrl) {
        setCustomFeedNotice({ ok: false, message: 'Please enter an RSS or Atom feed URL.' });
        return;
      }
      resolvedUrl = rawUrl;
    }

    setIsValidatingCustomFeed(true);
    setCustomFeedNotice(null);
    try {
      const result = await onValidateAndAddCustomFeed({
        name: cleanName,
        mode: customMode,
        url: resolvedUrl,
        topicQuery,
        whenWindow: customMode === 'gnews_topic' ? customWhenWindow : undefined,
        category: customCategory,
        enabled: true,
      });
      setCustomFeedNotice(result);
      if (result.ok) {
        setCustomName('');
        setCustomTopicQuery('');
        setCustomRssUrl('');
      }
    } finally {
      setIsValidatingCustomFeed(false);
    }
  };

  const handleSyncCustomClick = async () => {
    if (isSyncingCustomFeeds) return;
    setIsSyncingCustomFeeds(true);
    try {
      await onSyncCustomFeedsNow();
    } finally {
      setIsSyncingCustomFeeds(false);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && searchQuery.trim()) {
      e.preventDefault();
      onPullGoogleNewsSearch(searchQuery.trim());
    }
  };

  const isWireNetworkActive = Boolean(
    isSyncingGoogleNews ||
      isPullingGoogleNews ||
      isHealingStale ||
      deepPullingSource ||
      isWakeRefreshing
  );
  const showMobileSearchRow = isMobileSearchOpen || Boolean(searchQuery.trim());
  const hasMobileAlertDot =
    mutedSources.length > 0 || watchlistMatchCount > 0 || unreadAlertCount > 0;
  const liveTransportLabel =
    transportMode === 'sse' && isSseConnected ? 'LIVE SSE' : 'LIVE SYNC';

  return (
    <header className="relative wire-glass-bar border-b text-[var(--text-primary)] theme-surface">
      {/* 2px GPU-composited Broadcast Sync Laser (zero layout shift) */}
      <div
        className="absolute top-0 inset-x-0 h-[2px] overflow-hidden pointer-events-none z-50"
        aria-hidden="true"
      >
        {isWireNetworkActive && <div className="h-full wire-sync-laser" />}
      </div>
      {/* Tier 1: Utility & Broadcast Desk Rail */}
      <div
        className={`${
          isWatchlistOpen || isSourceStatusOpen
            ? 'block md:flex h-0 p-0 border-0 overflow-visible md:h-auto md:px-4 md:py-1.5 md:border-b'
            : 'hidden md:flex md:px-4 md:py-1.5 md:border-b'
        } border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs flex-wrap items-center justify-between gap-1.5 sm:gap-2 theme-surface`}
      >
        {/* Left Desk Controls */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
          {/* Auto Stream Toggle */}
          <button
            onClick={() => setIsAutoStreaming(!isAutoStreaming)}
            className={`hidden md:flex font-display items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors border whitespace-nowrap cursor-pointer ${
              isAutoStreaming
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--accent-urgent-border)]'
                : 'bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
            }`}
            title="Automatically receive live wire dispatches into the river"
          >
            <Radio
              className={`w-3 h-3 ${
                isAutoStreaming
                  ? 'text-[var(--accent-urgent)] animate-pulse'
                  : 'text-[var(--text-muted)]'
              }`}
            />
            <span>STREAM: {isAutoStreaming ? 'ON' : 'OFF'}</span>
          </button>

          {/* Adaptive Live Wire Connection Status Pill (compact dot on < md) */}
          {isAutoStreaming && (isSseConnected || transportMode === 'poll') && (
            <span
              className="hidden md:inline-flex font-display items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-extrabold tracking-wider uppercase bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border border-[var(--accent-positive-border)] whitespace-nowrap select-none"
              title={
                transportMode === 'sse' && isSseConnected
                  ? 'Connected to real-time SSE wire push'
                  : 'Live 25-second delta wire sync active'
              }
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-positive)] animate-pulse" />
              <span>{liveTransportLabel}</span>
            </span>
          )}

          {/* Audio Squawk Toggle */}
          <button
            onClick={() => setIsAudioSquawkEnabled(!isAudioSquawkEnabled)}
            className={`hidden md:flex font-display items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors border whitespace-nowrap cursor-pointer ${
              isAudioSquawkEnabled
                ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                : 'bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
            }`}
            title="Read breaking FLASH and Watchlist headlines aloud when stream is ON"
          >
            {isAudioSquawkEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-[var(--accent-urgent)]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            )}
            <span>SQUAWK: {isAudioSquawkEnabled ? 'ON' : 'OFF'}</span>
          </button>

          {/* Watchlist Popover */}
          <div className="relative" ref={watchlistRef}>
            <button
              onClick={() => {
                setIsWatchlistOpen((prev) => !prev);
                setIsSourceStatusOpen(false);
                setIsThemeMenuOpen(false);
              }}
              className={`hidden md:flex font-display items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors border whitespace-nowrap cursor-pointer ${
                watchlistOnly || isWatchlistOpen
                  ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
              }`}
              title="Manage custom Watchlist keywords"
            >
              <Bell
                className={`w-3 h-3 ${
                  watchlistMatchCount > 0 ? 'text-[var(--accent-urgent)]' : 'text-[var(--text-muted)]'
                }`}
              />
              <span>WATCHLIST</span>
              <span className="font-body font-semibold tabular-nums text-[10px] px-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                {watchlistKeywords.length}
              </span>
              {watchlistMatchCount > 0 && (
                <span className="font-body font-bold tabular-nums text-[10px] text-[var(--accent-urgent)]">
                  · {watchlistMatchCount}
                </span>
              )}
            </button>

            {isWatchlistOpen && (
              <div
                className="fixed inset-x-3 top-14 w-auto max-w-none max-h-[75dvh] overflow-y-auto overscroll-y-contain sm:absolute sm:inset-x-auto sm:top-auto sm:left-0 sm:mt-2 sm:w-96 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl p-4 z-50 space-y-3.5 theme-surface wire-popover-enter"
                style={{ boxShadow: 'var(--shadow-elevated)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="font-display text-xs font-extrabold tracking-tight text-[var(--text-primary)] uppercase">
                      CUSTOM KEYWORD WATCHLIST
                    </h4>
                    <p className="font-body text-[11px] font-medium text-[var(--text-muted)] mt-0.5">
                      Matching dispatches receive an urgent left spine &amp; optional Squawk alert.
                    </p>
                  </div>
                  <button
                    onClick={() => setIsWatchlistOpen(false)}
                    className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    aria-label="Close watchlist"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <form onSubmit={handleKeywordSubmit} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newKeyword}
                    onChange={(e) => setNewKeyword(e.target.value)}
                    placeholder="Add keyword (e.g. RBI, Nifty, SEBI)..."
                    className="flex-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 font-body text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                  <button
                    type="submit"
                    className="font-display flex items-center gap-1 px-3 py-1.5 rounded-lg wire-accent-btn text-[11px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>ADD</span>
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                  {watchlistKeywords.length === 0 ? (
                    <span className="font-body text-[11px] font-medium text-[var(--text-muted)]">
                      No keywords saved yet.
                    </span>
                  ) : (
                    watchlistKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-xs font-semibold text-[var(--text-primary)]"
                      >
                        <span>{kw}</span>
                        <button
                          onClick={() => onRemoveWatchlistKeyword(kw)}
                          className="text-[var(--text-muted)] hover:text-[var(--accent-urgent)] transition-colors cursor-pointer"
                          aria-label={`Remove ${kw}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>

                <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <button
                    onClick={() => setWatchlistOnly(!watchlistOnly)}
                    className={`font-display flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                      watchlistOnly
                        ? 'bg-[var(--accent-urgent)] text-white border-[var(--accent-urgent)]'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                    }`}
                  >
                    <Filter className="w-3 h-3" />
                    <span>
                      {watchlistOnly ? 'WATCHLIST ONLY' : `FILTER MATCHES (${watchlistMatchCount})`}
                    </span>
                  </button>

                  <button
                    onClick={onTestSquawk}
                    className="font-display flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
                    title="Test browser voice squawk alert"
                  >
                    <Volume2 className="w-3 h-3 text-[var(--accent-urgent)]" />
                    <span>TEST SQUAWK</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Source Status & Per-Publisher Mute Popover */}
          <div className="relative" ref={sourceStatusRef}>
            <button
              onClick={() => {
                setIsSourceStatusOpen((prev) => !prev);
                setIsWatchlistOpen(false);
                setIsThemeMenuOpen(false);
              }}
              className={`hidden md:flex font-display items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors border whitespace-nowrap cursor-pointer ${
                isSourceStatusOpen || mutedSources.length > 0
                  ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
              }`}
              title="Inspect RSS wire health, failover status, and mute specific publishers"
            >
              <Server className="w-3 h-3 text-[var(--accent-primary)]" />
              <span>SOURCES</span>
              <span className="font-body font-semibold tabular-nums text-[10px] px-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--accent-positive)]">
                {healthCounts.operational}/{healthCounts.total || '—'}
              </span>
              {mutedSources.length > 0 && (
                <span className="font-body font-semibold tabular-nums text-[10px] text-[var(--accent-warning)]">
                  · {mutedSources.length} muted
                </span>
              )}
            </button>

            {isSourceStatusOpen && (
              <div
                className="fixed inset-x-3 top-14 w-auto max-w-none max-h-[78dvh] overflow-y-auto overscroll-y-contain sm:absolute sm:inset-x-auto sm:top-auto sm:left-0 sm:mt-2 sm:w-[490px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl p-4 z-50 space-y-3 theme-surface wire-popover-enter"
                style={{ boxShadow: 'var(--shadow-elevated)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-display text-xs font-extrabold tracking-tight text-[var(--text-primary)] uppercase">
                      WIRE SOURCE DIRECTORY &amp; CUSTOM WIRES
                    </h4>
                    <p className="font-body text-[11px] font-medium text-[var(--text-muted)] mt-0.5 tabular-nums">
                      <span className="text-[var(--accent-positive)] font-semibold">
                        {healthCounts.live} Live
                      </span>
                      {' · '}
                      <span className="text-[var(--accent-primary)] font-semibold">
                        {healthCounts.failover} Auto-Healed
                      </span>
                      {' · '}
                      <span className="text-[var(--accent-warning)] font-semibold">
                        {healthCounts.stale} Stale
                      </span>
                      {' · '}
                      <span className="text-[var(--accent-urgent)] font-semibold">
                        {healthCounts.error} Error
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {healthCounts.stale + healthCounts.error > 0 &&
                      sourcesTab === 'all' &&
                      onHealStaleWires && (
                        <button
                          type="button"
                          onClick={onHealStaleWires}
                          disabled={isHealingStale}
                          className="font-display inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-extrabold uppercase wire-accent-btn cursor-pointer disabled:opacity-60"
                          title="Recover stale and errored direct wires via cache-busted pull & Google News live domain search"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${isHealingStale ? 'animate-spin' : ''}`}
                          />
                          <span>{isHealingStale ? 'HEALING...' : 'HEAL STALE WIRES'}</span>
                        </button>
                      )}
                    {mutedSources.length > 0 && sourcesTab === 'all' && (
                      <button
                        onClick={onClearMutedSources}
                        className="font-display px-2 py-1 rounded text-[10px] font-extrabold uppercase bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border border-[var(--accent-warning-border)] cursor-pointer"
                      >
                        UNMUTE ALL ({mutedSources.length})
                      </button>
                    )}
                    <button
                      onClick={() => setIsSourceStatusOpen(false)}
                      className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      aria-label="Close source status"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Directory Tabs: ALL WIRES vs + CUSTOM WIRES */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={() => setSourcesTab('all')}
                    className={`font-display px-2.5 py-1.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer ${
                      sourcesTab === 'all'
                        ? 'wire-accent-btn'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    ALL WIRES ({healthCounts.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourcesTab('custom')}
                    className={`font-display px-2.5 py-1.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer ${
                      sourcesTab === 'custom'
                        ? 'wire-accent-btn'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    + CUSTOM WIRES ({customFeeds.length})
                  </button>
                </div>

                {sourcesTab === 'all' ? (
                  <>
                    {/* Quick Health & Freshness Filter Chips */}
                    <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-0.5">
                      {(
                        [
                          { id: 'all', label: `ALL (${healthCounts.total})` },
                          { id: 'hot', label: `HOT <30M (${healthCounts.hot})` },
                          { id: 'healed', label: `AUTO-HEALED (${healthCounts.failover})` },
                          {
                            id: 'stale_err',
                            label: `STALE / ERR (${healthCounts.stale + healthCounts.error})`,
                          },
                          { id: 'muted', label: `MUTED (${healthCounts.muted})` },
                        ] as const
                      ).map((chip) => {
                        const isActive = sourceSubFilter === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setSourceSubFilter(chip.id)}
                            className={`font-display px-2 py-1 rounded-md text-[9px] font-extrabold uppercase tracking-wider whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                              isActive
                                ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                                : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>

                    <input
                      type="text"
                      value={sourceFilterText}
                      onChange={(e) => setSourceFilterText(e.target.value)}
                      placeholder="Filter wires (e.g. Moneycontrol, SEBI, Reuters)..."
                      className="w-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 font-body text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />

                    <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-lg bg-[var(--bg-elevated)]">
                      {filteredSources.length === 0 ? (
                        <div className="p-4 text-center font-body text-xs text-[var(--text-muted)] font-medium">
                          {sourceHealth.length === 0
                            ? 'Syncing verified RSS wires...'
                            : 'No sources match filter.'}
                        </div>
                      ) : (
                        filteredSources.map((src) => {
                          const pubKey = getPublisherMeta(src.name).canonicalKey;
                          const isMuted =
                            mutedSet.has(pubKey) || mutedSet.has(src.name.toLowerCase());
                          const statusDot =
                            src.status === 'live'
                              ? 'bg-[var(--accent-positive)]'
                              : src.status === 'failover'
                              ? 'bg-[var(--accent-primary)]'
                              : src.status === 'stale'
                              ? 'bg-[var(--accent-warning)]'
                              : src.status === 'error'
                              ? 'bg-[var(--accent-urgent)]'
                              : 'bg-[var(--text-muted)]';
                          const statusLabel =
                            src.status === 'live'
                              ? 'LIVE'
                              : src.status === 'failover'
                              ? 'HEALED'
                              : src.status === 'stale'
                              ? 'STALE'
                              : src.status === 'error'
                              ? 'ERR'
                              : 'WAIT';

                          const ageMins = src.newestAgeMinutes;
                          const formattedAge =
                            typeof ageMins === 'number'
                              ? ageMins <= 1
                                ? 'JUST NOW'
                                : ageMins < 60
                                ? `${ageMins}m ago`
                                : ageMins < 1440
                                ? `${Math.floor(ageMins / 60)}h ago`
                                : `${Math.floor(ageMins / 1440)}d ago`
                              : null;

                          const isHot = src.freshnessTier === 'hot';
                          const isStaleAge =
                            src.status === 'stale' || src.freshnessTier === 'stale';
                          const sharePct =
                            src.itemCount > 0 && healthCounts.trackedVolume > 0
                              ? Math.round((src.itemCount / healthCounts.trackedVolume) * 1000) /
                                10
                              : 0;

                          return (
                            <div
                              key={src.id}
                              className={`px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                                isMuted ? 'opacity-55' : 'hover:bg-[var(--bg-hover)]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`w-2 h-2 rounded-full shrink-0 ${statusDot}`} />
                                  <span className="font-display font-bold text-[var(--text-primary)] truncate max-w-[190px]">
                                    {src.name}
                                  </span>
                                  {src.healedViaLiveSearch && (
                                    <span className="font-display text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] shrink-0">
                                      AUTO-HEALED LIVE
                                    </span>
                                  )}
                                  {src.isCustom && (
                                    <span className="font-display text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border border-[var(--accent-positive-border)] shrink-0">
                                      CUSTOM
                                    </span>
                                  )}
                                  {src.isGoogleNews && (
                                    <span className="inline-flex items-center justify-center w-4 h-4 rounded font-display text-[9px] font-extrabold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] shrink-0">
                                      G
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 font-body text-[10px] font-medium text-[var(--text-muted)] mt-0.5 tabular-nums">
                                  <span className="font-display uppercase font-bold">
                                    {statusLabel}
                                  </span>
                                  {formattedAge && (
                                    <>
                                      <span>·</span>
                                      <span
                                        className={
                                          isHot
                                            ? 'font-semibold text-[var(--accent-positive)]'
                                            : isStaleAge
                                            ? 'font-semibold text-[var(--accent-warning)]'
                                            : 'text-[var(--text-secondary)]'
                                        }
                                      >
                                        {isStaleAge
                                          ? `STALE · ${formattedAge}`
                                          : `LATEST: ${formattedAge}`}
                                      </span>
                                    </>
                                  )}
                                  <span>·</span>
                                  <span>{src.itemCount} items</span>
                                  {sharePct > 0 && (
                                    <>
                                      <span>·</span>
                                      <span>{sharePct}% share</span>
                                    </>
                                  )}
                                  {typeof src.latencyMs === 'number' && (
                                    <>
                                      <span>·</span>
                                      <span>{src.latencyMs}ms</span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {onDeepPullSource && (
                                  <button
                                    type="button"
                                    onClick={() => onDeepPullSource(src.name, src.domain)}
                                    disabled={deepPullingSource === src.name}
                                    className="font-display flex items-center gap-1 px-2 py-1 rounded text-[10px] font-extrabold uppercase border bg-[var(--bg-surface)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] border-[var(--border-subtle)] hover:border-[var(--accent-primary-border)] transition-colors cursor-pointer disabled:opacity-60"
                                    title={`Deep pull up to 100+ dispatches from ${src.name}`}
                                  >
                                    {deepPullingSource === src.name ? (
                                      <RefreshCw className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Download className="w-3 h-3" />
                                    )}
                                    <span className="hidden sm:inline">PULL</span>
                                  </button>
                                )}

                                <button
                                  onClick={() => onToggleMuteSource(pubKey)}
                                  className={`font-display flex items-center gap-1 px-2 py-1 rounded text-[10px] font-extrabold uppercase border transition-colors cursor-pointer ${
                                    isMuted
                                      ? 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-[var(--accent-warning-border)]'
                                      : 'bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                                  }`}
                                  title={isMuted ? `Unmute ${src.name}` : `Mute ${src.name}`}
                                >
                                  {isMuted ? (
                                    <>
                                      <EyeOff className="w-3 h-3" />
                                      <span>MUTED</span>
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="w-3 h-3" />
                                      <span>MUTE</span>
                                    </>
                                  )}
                                </button>

                                {src.isCustom && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void onDeleteCustomFeed(src.id.replace(/^custom-/, ''))
                                    }
                                    className="p-1.5 rounded bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--accent-urgent)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
                                    title={`Delete custom wire ${src.name}`}
                                    aria-label={`Delete custom wire ${src.name}`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    {/* Add Custom Wire Builder */}
                    <form
                      onSubmit={handleAddCustomWireSubmit}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-2.5"
                    >
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCustomMode('gnews_topic')}
                          className={`font-display flex items-center justify-center gap-1 px-2 py-1.5 rounded text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                            customMode === 'gnews_topic'
                              ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                              : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                          }`}
                        >
                          <Globe className="w-3 h-3" />
                          <span>GOOGLE NEWS TOPIC WIRE</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomMode('rss')}
                          className={`font-display flex items-center justify-center gap-1 px-2 py-1.5 rounded text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                            customMode === 'rss'
                              ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                              : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                          }`}
                        >
                          <Rss className="w-3 h-3" />
                          <span>DIRECT RSS / ATOM URL</span>
                        </button>
                      </div>

                      <input
                        type="text"
                        value={customName}
                        onChange={(e) => setCustomName(e.target.value)}
                        placeholder="Wire Name (e.g. India Semiconductor Wire)"
                        maxLength={60}
                        className="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 font-body text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />

                      {customMode === 'gnews_topic' ? (
                        <input
                          type="text"
                          value={customTopicQuery}
                          onChange={(e) => setCustomTopicQuery(e.target.value)}
                          placeholder="Topic Query (e.g. SEBI OR IPO OR Defence Contracts)"
                          maxLength={180}
                          className="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 font-body text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                        />
                      ) : (
                        <input
                          type="url"
                          value={customRssUrl}
                          onChange={(e) => setCustomRssUrl(e.target.value)}
                          placeholder="https://publisher.com/rss/feed.xml"
                          className="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 font-body text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                        />
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {customMode === 'gnews_topic' && (
                          <select
                            value={customWhenWindow}
                            onChange={(e) =>
                              setCustomWhenWindow(
                                e.target.value as CustomFeedDefinition['whenWindow']
                              )
                            }
                            aria-label="Freshness window"
                            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2 py-1.5 font-display text-[10px] font-extrabold uppercase text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                          >
                            <option value="1h">WINDOW: 1H</option>
                            <option value="2h">WINDOW: 2H</option>
                            <option value="6h">WINDOW: 6H</option>
                            <option value="12h">WINDOW: 12H</option>
                            <option value="24h">WINDOW: 24H</option>
                          </select>
                        )}

                        <select
                          value={customCategory}
                          onChange={(e) => setCustomCategory(e.target.value as NewsCategory)}
                          aria-label="Desk Category"
                          className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2 py-1.5 font-display text-[10px] font-extrabold uppercase text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                        >
                          <option value="india_markets">DESK: INDIA MARKETS</option>
                          <option value="global_business">DESK: GLOBAL BIZ</option>
                          <option value="india">DESK: INDIA</option>
                          <option value="politics">DESK: POLITICS</option>
                          <option value="world">DESK: WORLD</option>
                          <option value="tech">DESK: TECH &amp; AI</option>
                          <option value="science">DESK: SCIENCE</option>
                          <option value="sports">DESK: SPORTS</option>
                          <option value="entertainment">DESK: ENT &amp; CULTURE</option>
                        </select>

                        <button
                          type="submit"
                          disabled={isValidatingCustomFeed}
                          className="font-display inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg wire-accent-btn text-[10px] font-extrabold uppercase tracking-wider cursor-pointer disabled:opacity-60"
                        >
                          {isValidatingCustomFeed ? (
                            <RefreshCw className="w-3 h-3 animate-spin" />
                          ) : (
                            <Plus className="w-3 h-3" />
                          )}
                          <span>
                            {isValidatingCustomFeed ? 'VERIFYING...' : 'VERIFY & ADD WIRE'}
                          </span>
                        </button>
                      </div>

                      {customFeedNotice && (
                        <div
                          className={`rounded-md px-2.5 py-2 font-body text-[11px] font-medium border ${
                            customFeedNotice.ok
                              ? 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                              : 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                          }`}
                        >
                          {customFeedNotice.message}
                        </div>
                      )}
                    </form>

                    {/* Saved Custom Wires List */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                          SAVED CUSTOM WIRES ({customFeeds.length}/30)
                        </span>
                        {customFeeds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleSyncCustomClick()}
                            disabled={isSyncingCustomFeeds}
                            className="font-display inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[10px] font-extrabold uppercase text-[var(--accent-primary)] border border-[var(--border-subtle)] cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw
                              className={`w-2.5 h-2.5 ${
                                isSyncingCustomFeeds ? 'animate-spin' : ''
                              }`}
                            />
                            <span>{isSyncingCustomFeeds ? 'SYNCING...' : 'SYNC NOW'}</span>
                          </button>
                        )}
                      </div>

                      <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-lg bg-[var(--bg-elevated)]">
                        {customFeeds.length === 0 ? (
                          <div className="p-3.5 text-center font-body text-[11px] text-[var(--text-muted)]">
                            No custom wires yet. Add any direct RSS feed or Google News topic search above.
                          </div>
                        ) : (
                          customFeeds.map((feed) => {
                            const health = sourceHealthById.get(`custom-${feed.id}`);
                            const dotColor = !feed.enabled
                              ? 'bg-[var(--text-muted)]'
                              : health?.status === 'live'
                              ? 'bg-[var(--accent-positive)]'
                              : health?.status === 'error'
                              ? 'bg-[var(--accent-urgent)]'
                              : 'bg-[var(--accent-warning)]';

                            return (
                              <div
                                key={feed.id}
                                className={`px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                                  feed.enabled ? '' : 'opacity-60'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                                    <span className="font-display font-bold text-[var(--text-primary)] truncate">
                                      {feed.name}
                                    </span>
                                    <span className="font-display text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] shrink-0">
                                      {feed.mode === 'gnews_topic'
                                        ? `G-TOPIC · ${(feed.whenWindow || '2h').toUpperCase()}`
                                        : 'RSS'}
                                    </span>
                                  </div>
                                  <div className="font-body text-[10px] text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
                                    {feed.enabled
                                      ? `${health?.itemCount ?? 0} items · ${feed.category.replace(
                                          '_',
                                          ' '
                                        )}`
                                      : 'Paused'}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => void onToggleCustomFeed(feed.id)}
                                    className={`font-display px-2 py-1 rounded text-[10px] font-extrabold uppercase border cursor-pointer ${
                                      feed.enabled
                                        ? 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                                        : 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                                    }`}
                                  >
                                    {feed.enabled ? 'PAUSE' : 'ENABLE'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void onDeleteCustomFeed(feed.id)}
                                    className="p-1.5 rounded bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--accent-urgent)] border border-[var(--border-subtle)] cursor-pointer"
                                    title={`Delete ${feed.name}`}
                                    aria-label={`Delete ${feed.name}`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {(onExportDeskConfig || onImportDeskConfig) && (
                  <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      {onExportDeskConfig && (
                        <button
                          type="button"
                          onClick={() => {
                            onExportDeskConfig();
                            setDeskImportStatus({ ok: true, message: 'Exported desk backup JSON.' });
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md font-display text-[10px] font-extrabold uppercase tracking-wider bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
                        >
                          <Download className="w-3 h-3 text-[var(--accent-primary)]" />
                          <span>EXPORT DESK (.JSON)</span>
                        </button>
                      )}
                      {onImportDeskConfig && (
                        <>
                          <input
                            ref={deskImportInputRef}
                            type="file"
                            accept="application/json,.json"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              try {
                                const text = await file.text();
                                const res = await onImportDeskConfig(text);
                                setDeskImportStatus(res);
                              } catch {
                                setDeskImportStatus({
                                  ok: false,
                                  message: 'Could not read selected file.',
                                });
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => deskImportInputRef.current?.click()}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md font-display text-[10px] font-extrabold uppercase tracking-wider bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
                          >
                            <Upload className="w-3 h-3 text-[var(--accent-primary)]" />
                            <span>IMPORT DESK (.JSON)</span>
                          </button>
                        </>
                      )}
                    </div>
                    {deskImportStatus && (
                      <p
                        className={`font-body text-[10px] font-semibold leading-snug ${
                          deskImportStatus.ok
                            ? 'text-[var(--accent-positive)]'
                            : 'text-[var(--accent-urgent)]'
                        }`}
                      >
                        {deskImportStatus.message}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Saved Bookmarks */}
          <button
            onClick={onOpenBookmarks}
            className={`hidden md:flex font-display items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] transition-colors text-[10px] font-extrabold uppercase tracking-wider tabular-nums whitespace-nowrap cursor-pointer ${
              bookmarkedCount === 0
                ? 'text-[var(--text-muted)] opacity-70 hover:opacity-100 hover:text-[var(--text-primary)]'
                : 'text-[var(--text-primary)]'
            }`}
          >
            <BookmarkCheck
              className={`w-3.5 h-3.5 ${
                bookmarkedCount === 0 ? 'text-[var(--text-muted)]' : 'text-[var(--accent-primary)]'
              }`}
            />
            <span>SAVED ({bookmarkedCount})</span>
          </button>

          {/* Alert Inbox History */}
          {onOpenAlerts && (
            <button
              type="button"
              onClick={onOpenAlerts}
              className={`hidden md:flex font-display items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-md border transition-colors text-[10px] font-extrabold uppercase tracking-wider tabular-nums whitespace-nowrap cursor-pointer ${
                unreadAlertCount > 0
                  ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
              }`}
              title="Open Alert Inbox history & browser notification settings"
            >
              <Bell
                className={`w-3 h-3 ${
                  unreadAlertCount > 0 ? 'text-[var(--accent-urgent)]' : 'text-[var(--text-muted)]'
                }`}
              />
              <span>ALERTS</span>
              {unreadAlertCount > 0 && (
                <span className="font-body font-bold text-[10px] px-1 rounded bg-[var(--accent-urgent)] text-white">
                  {unreadAlertCount}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Right Utility: Keyboard Hints, Theme Switcher, Light/Dark Toggle & Live IST Clock */}
        <div className="hidden md:flex items-center gap-1.5 sm:gap-2">
          <span className="hidden 2xl:inline-flex items-center gap-2 font-body text-[10px] font-medium text-[var(--text-muted)] mr-1">
            <span>J/K Nav</span>
            <span className="opacity-40">·</span>
            <span>Enter Read</span>
            <span className="opacity-40">·</span>
            <span>S Save</span>
            <span className="opacity-40">·</span>
            <span>1-6 Desks</span>
            <span className="opacity-40">·</span>
            <span>/ Search</span>
          </span>

          {/* 5-Theme Swatch Switcher */}
          <div className="relative" ref={themeMenuRef}>
            <button
              onClick={() => {
                setIsThemeMenuOpen((prev) => !prev);
                setIsWatchlistOpen(false);
                setIsSourceStatusOpen(false);
              }}
              className={`font-display flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider border transition-colors whitespace-nowrap cursor-pointer ${
                isThemeMenuOpen
                  ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
              }`}
              title="Switch broadcast color theme (5 calibrated palettes)"
              aria-label="Choose broadcast theme"
            >
              <Palette className="w-3 h-3 text-[var(--accent-primary)]" />
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                  backgroundColor:
                    themeMode === 'dark'
                      ? activeThemeDef.darkSwatch.accent
                      : activeThemeDef.lightSwatch.accent,
                }}
              />
              <span className="hidden sm:inline">{activeThemeDef.shortLabel}</span>
            </button>

            {isThemeMenuOpen && (
              <div
                className="fixed inset-x-3 top-28 w-auto max-w-none max-h-[75dvh] overflow-y-auto overscroll-y-contain sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-72 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl p-3 z-50 space-y-2.5 theme-surface wire-popover-enter"
                style={{ boxShadow: 'var(--shadow-elevated)' }}
              >
                <div className="flex items-center justify-between px-1">
                  <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                    BROADCAST THEME ({themeMode.toUpperCase()})
                  </span>
                  <span className="font-body text-[10px] text-[var(--text-muted)]">
                    5 Palettes
                  </span>
                </div>

                <div className="space-y-1">
                  {THEME_DEFINITIONS.map((themeDef) => {
                    const isSelected = themeDef.id === themeId;
                    const swatch =
                      themeMode === 'dark' ? themeDef.darkSwatch : themeDef.lightSwatch;

                    return (
                      <button
                        key={themeDef.id}
                        onClick={() => {
                          onSelectTheme(themeDef.id);
                          setIsThemeMenuOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2.5 cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary-border)]'
                            : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="w-7 h-7 rounded-md border border-[var(--border-strong)] flex items-center justify-center gap-0.5 shrink-0"
                            style={{ backgroundColor: swatch.canvas }}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: swatch.accent }}
                            />
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: swatch.urgent }}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="font-display text-[11px] font-extrabold uppercase tracking-tight text-[var(--text-primary)] truncate">
                              {themeDef.name}
                            </div>
                            <div className="font-body text-[10px] text-[var(--text-muted)] truncate">
                              {themeDef.tagline}
                            </div>
                          </div>
                        </div>

                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 1-Click Smooth Light / Dark Mode Toggle */}
          <button
            type="button"
            onClick={(e) => onToggleThemeMode(e)}
            className="font-display flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] text-[10px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer"
            title={themeMode === 'dark' ? 'Switch to Light Broadcast Mode' : 'Switch to Dark Broadcast Mode'}
            aria-label={themeMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {themeMode === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-[var(--accent-warning)] transition-transform duration-300 ease-out active:scale-90 hover:rotate-12" />
                <span className="hidden sm:inline">LIGHT</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[var(--accent-primary)] transition-transform duration-300 ease-out active:scale-90 hover:rotate-12" />
                <span className="hidden sm:inline">DARK</span>
              </>
            )}
          </button>

          {/* Live IST Clock */}
          <span className="font-body flex items-center gap-1.5 text-[var(--text-primary)] font-semibold tabular-nums bg-[var(--bg-surface)] px-2 sm:px-2.5 py-1 rounded-md border border-[var(--border-subtle)] text-[10px] sm:text-[11px] whitespace-nowrap">
            <Clock className="w-3 h-3 text-[var(--accent-urgent)] shrink-0" />
            {timeString}
          </span>
        </div>
      </div>

      {/* Tier 2: Brand Wordmark, Wire Search & Primary Desk Actions */}
      <div className="max-w-[1840px] mx-auto px-3 sm:px-4 py-0 md:py-2.5 flex flex-col md:flex-row items-center justify-between gap-0 md:gap-2.5">
        {/* Desktop Logo (md+) */}
        <div className="hidden md:flex shrink-0">
          <LiveWireLogo size="md" isLive={isAutoStreaming} />
        </div>

        {/* Mobile Single-Row Bar (< md): ONE compact logo + action controls */}
        <div className="flex md:hidden items-center justify-between w-full gap-1.5 h-11 shrink-0">
          <LiveWireLogo size="sm" isLive={isAutoStreaming} />

          {/* Mobile-only Compact Controls: 4-Way Density, Theme Wipe & Settings Sheet */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="bg-[var(--bg-elevated)] p-0.5 rounded-lg border border-[var(--border-subtle)] flex items-center gap-0.5 shrink-0">
              <button
                onClick={() => setDensity('compact')}
                className={`p-1 rounded transition-colors cursor-pointer ${
                  density === 'compact'
                    ? 'wire-accent-btn'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
                title="Compact Wire View"
                aria-label="Compact Wire View"
              >
                <LayoutList className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setDensity('rich')}
                className={`p-1 rounded transition-colors cursor-pointer ${
                  density === 'rich'
                    ? 'wire-accent-btn'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
                title="Rich River View"
                aria-label="Rich River View"
              >
                <Grid2X2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setDensity('headline_wire')}
                className={`p-1 rounded transition-colors cursor-pointer ${
                  density === 'headline_wire'
                    ? 'wire-accent-btn'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
                title="Headline Ticker View"
                aria-label="Headline Ticker View"
              >
                <ListFilter className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setDensity('terminal_wall')}
                className={`p-1 rounded transition-colors cursor-pointer ${
                  density === 'terminal_wall'
                    ? 'wire-accent-btn'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
                title="3-Column Terminal Wall View"
                aria-label="3-Column Terminal Wall View"
              >
                <Columns3 className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={(e) => onToggleThemeMode(e)}
              className="p-1.5 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
              title={
                themeMode === 'dark'
                  ? 'Switch to Light Broadcast Mode'
                  : 'Switch to Dark Broadcast Mode'
              }
              aria-label={themeMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {themeMode === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-[var(--accent-warning)] transition-transform duration-300 ease-out active:scale-90 hover:rotate-12" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[var(--accent-primary)] transition-transform duration-300 ease-out active:scale-90 hover:rotate-12" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsWatchlistOpen(false);
                setIsSourceStatusOpen(false);
                setIsMobileSettingsOpen((prev) => !prev);
              }}
              className={`relative p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isMobileSettingsOpen
                  ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
              title="Open terminal controls"
              aria-label="Open terminal controls"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {hasMobileAlertDot && (
                <span
                  className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--accent-urgent)]"
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        </div>

        {/* Search Input + Live Google News Pull */}
        <div
          className={`${
            showMobileSearchRow ? 'flex pb-2 md:pb-0' : 'hidden md:flex'
          } items-center gap-1.5 sm:gap-2 w-full md:flex-1 md:max-w-xl min-w-0`}
        >
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-[var(--text-muted)]" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder='Search wire ("phrase", -exclude, A | B)...'
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              className="w-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-lg pl-9 pr-8 py-1.5 sm:py-2 font-body text-xs sm:text-sm font-medium text-[var(--text-primary)] placeholder-[var(--text-muted)] transition-colors focus:outline-none focus:border-[var(--accent-primary)]"
            />
            {searchQuery ? (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer p-0.5"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <>
                <span className="hidden md:inline-flex items-center justify-center absolute right-2.5 top-2 px-1.5 py-0.5 font-display text-[10px] font-bold text-[var(--text-muted)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded pointer-events-none">
                  /
                </span>
                {setIsMobileSearchOpen && (
                  <button
                    type="button"
                    onClick={() => setIsMobileSearchOpen(false)}
                    className="md:hidden absolute right-2.5 top-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer p-0.5"
                    aria-label="Close search bar"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}
          </div>

          <button
            onClick={() =>
              onPullGoogleNewsSearch(searchQuery.trim() || 'India markets breaking news')
            }
            disabled={isPullingGoogleNews}
            className={`font-display flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              searchQuery.trim()
                ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
            } ${isPullingGoogleNews ? 'opacity-60 cursor-not-allowed' : ''}`}
            title={
              searchQuery.trim()
                ? `Pull live Google News dispatches for "${searchQuery.trim()}"`
                : 'Pull fresh dispatches from Google News RSS'
            }
          >
            {isPullingGoogleNews ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
            ) : (
              <Globe className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            )}
            <span className="hidden xl:inline">
              {isPullingGoogleNews ? 'PULLING...' : 'PULL GOOGLE NEWS'}
            </span>
            <span className="xl:hidden">{isPullingGoogleNews ? 'PULLING...' : 'G-NEWS'}</span>
          </button>
        </div>

        {/* Desk Commands & Desktop View Density Switcher */}
        <div className="header-actions-wrapper hidden md:flex items-center justify-end gap-2 w-full md:w-auto shrink-0">
          <div className="action-buttons-group grid grid-cols-2 gap-1.5 w-full md:flex md:flex-row md:w-auto md:gap-2">
            {/* Sync RSS Feeds */}
            <button
              onClick={onSyncGoogleNews}
              disabled={isSyncingGoogleNews}
              className={`btn-sync font-display flex items-center justify-center gap-1.5 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-extrabold uppercase tracking-wider text-[11px] px-3 py-1.5 sm:py-2 rounded-lg border border-[var(--border-subtle)] transition-colors whitespace-nowrap cursor-pointer ${
                isSyncingGoogleNews ? 'opacity-60 cursor-not-allowed' : ''
              }`}
              title="Sync live RSS & Google News streams"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  isSyncingGoogleNews
                    ? 'animate-spin text-[var(--accent-primary)]'
                    : 'text-[var(--text-muted)]'
                }`}
              />
              <span>{isSyncingGoogleNews ? 'SYNCING...' : 'SYNC WIRE'}</span>
            </button>

            {/* Instant 1-Hour Wire Digest */}
            <button
              onClick={onOpenBriefing}
              className="btn-briefing font-display flex items-center justify-center gap-1.5 wire-accent-btn font-extrabold uppercase tracking-wider text-[11px] px-3.5 py-1.5 sm:py-2 rounded-lg border border-transparent transition-colors whitespace-nowrap cursor-pointer"
              title="Open instant client-side 1-Hour Wire Digest"
            >
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span>WIRE DIGEST</span>
            </button>
          </div>

          {/* Desktop View Density Switcher (md+) */}
          <div className="hidden md:flex bg-[var(--bg-elevated)] p-1 rounded-lg border border-[var(--border-subtle)] items-center justify-center gap-1 shrink-0">
            <button
              onClick={() => setDensity('compact')}
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                density === 'compact'
                  ? 'wire-accent-btn'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
              title="Compact Wire View"
              aria-label="Compact Wire View"
            >
              <LayoutList className="w-4 h-4" />
            </button>
            <button
              onClick={() => setDensity('rich')}
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                density === 'rich'
                  ? 'wire-accent-btn'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
              title="Rich River View"
              aria-label="Rich River View"
            >
              <Grid2X2 className="w-4 h-4" />
            </button>
            <button
              onClick={() => setDensity('headline_wire')}
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                density === 'headline_wire'
                  ? 'wire-accent-btn'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
              title="Headline Ticker View"
              aria-label="Headline Ticker View"
            >
              <ListFilter className="w-4 h-4" />
            </button>
            <button
              onClick={() => setDensity('terminal_wall')}
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                density === 'terminal_wall'
                  ? 'wire-accent-btn'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
              title="3-Column Terminal Wall View"
              aria-label="3-Column Terminal Wall View"
            >
              <Columns3 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Desk Settings Bottom Sheet (portaled outside transformed sticky shell) */}
      {isMobileSettingsOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 md:hidden flex flex-col justify-end"
            role="dialog"
            aria-modal="true"
            aria-label="Terminal controls"
          >
            <button
              type="button"
              onClick={() => setIsMobileSettingsOpen(false)}
              className="absolute inset-0 bg-black/65 cursor-default wire-backdrop-enter"
              aria-label="Close terminal controls backdrop"
            />
            <div
              className="relative rounded-t-2xl bg-[var(--bg-surface)] border-t border-[var(--border-strong)] p-4 space-y-3.5 max-h-[82dvh] overflow-y-auto theme-surface wire-sheet-enter"
              style={{
                paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
                boxShadow: 'var(--shadow-elevated)',
              }}
            >
              {/* Sheet Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-display text-xs font-extrabold uppercase tracking-wider text-[var(--text-primary)]">
                    TERMINAL CONTROLS
                  </span>
                  <span
                    className={`font-display inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-extrabold uppercase tracking-wider border whitespace-nowrap ${
                      isAutoStreaming
                        ? 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isAutoStreaming
                          ? 'bg-[var(--accent-positive)] animate-pulse'
                          : 'bg-[var(--text-muted)]'
                      }`}
                    />
                    {isAutoStreaming ? liveTransportLabel : 'PAUSED'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileSettingsOpen(false)}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  aria-label="Close terminal controls"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 2x2 Quick Toggles Grid */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsAutoStreaming(!isAutoStreaming)}
                  className={`font-display flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                    isAutoStreaming
                      ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                  }`}
                >
                  <Radio className={`w-3.5 h-3.5 ${isAutoStreaming ? 'animate-pulse' : ''}`} />
                  <span>STREAM: {isAutoStreaming ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAudioSquawkEnabled(!isAudioSquawkEnabled)}
                  className={`font-display flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                    isAudioSquawkEnabled
                      ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                  }`}
                >
                  {isAudioSquawkEnabled ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span>SQUAWK: {isAudioSquawkEnabled ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleMobileTicker?.()}
                  className={`font-display flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                    showMobileTicker
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>TICKER: {showMobileTicker ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleFloodGuard?.()}
                  className={`font-display flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                    floodGuard
                      ? 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                  }`}
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>FLOOD GUARD: {floodGuard ? 'ON' : 'OFF'}</span>
                </button>
              </div>

              {/* Mode Switcher Row */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => onSetClusterMode?.('clustered')}
                  className={`font-display py-2 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer ${
                    clusterMode === 'clustered'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-xs'
                      : 'border border-transparent text-[var(--text-muted)]'
                  }`}
                >
                  CLUSTERED
                </button>
                <button
                  type="button"
                  onClick={() => onSetClusterMode?.('raw')}
                  className={`font-display py-2 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer ${
                    clusterMode === 'raw'
                      ? 'wire-accent-btn border border-transparent'
                      : 'border border-transparent text-[var(--text-muted)]'
                  }`}
                >
                  RAW WIRE
                </button>
              </div>

              {/* Deep Drawers Row */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSettingsOpen(false);
                    setIsSourceStatusOpen(false);
                    setIsWatchlistOpen(true);
                  }}
                  className="font-display flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wider bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5 text-[var(--accent-warning)]" />
                  <span>WATCHLIST ({watchlistKeywords.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSettingsOpen(false);
                    setIsWatchlistOpen(false);
                    setIsSourceStatusOpen(true);
                  }}
                  className="font-display flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wider bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
                >
                  <Server className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  <span>
                    SOURCES ({healthCounts.operational}/{healthCounts.total})
                  </span>
                </button>
              </div>

              {onOpenAlerts && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSettingsOpen(false);
                    onOpenAlerts();
                  }}
                  className={`w-full font-display flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                    unreadAlertCount > 0
                      ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-subtle)]'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>
                    ALERT INBOX{unreadAlertCount > 0 ? ` (${unreadAlertCount} UNREAD)` : ''}
                  </span>
                </button>
              )}

              {/* 5 Broadcast Theme Swatch Pills */}
              <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
                <div className="flex items-center justify-between px-0.5">
                  <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                    BROADCAST THEME ({themeMode.toUpperCase()})
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {THEME_DEFINITIONS.map((themeDef) => {
                    const isSelected = themeDef.id === themeId;
                    const swatch =
                      themeMode === 'dark' ? themeDef.darkSwatch : themeDef.lightSwatch;
                    return (
                      <button
                        key={themeDef.id}
                        type="button"
                        onClick={() => onSelectTheme(themeDef.id)}
                        className={`font-display inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-[var(--border-strong)] shrink-0"
                          style={{ backgroundColor: swatch.accent }}
                        />
                        <span>{themeDef.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </header>
  );
};
