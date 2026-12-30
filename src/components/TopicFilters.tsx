import React from 'react';
import { NewsCategory, RiverFilterState, DeskWorkspace, ViewDensity } from '../types';
import { getTickerMeta } from '../lib/tickerIntelligence';
import { WorkspacesBar } from './WorkspacesBar';
import {
  Globe,
  Cpu,
  TrendingUp,
  Briefcase,
  Atom,
  ShieldAlert,
  Trophy,
  Layers,
  RotateCcw,
  MapPin,
  Film,
  Clock,
  X,
  Download,
  RefreshCw,
  ShieldCheck,
  Activity,
  ChevronDown,
} from 'lucide-react';

interface TopicFiltersProps {
  filters: RiverFilterState;
  setFilters: React.Dispatch<React.SetStateAction<RiverFilterState>>;
  itemCounts: Record<string, number>;
  totalCount: number;
  onPullGoogleNewsSearch?: (query: string) => void;
  isPullingGoogleNews?: boolean;
  onDeepPullSource?: (sourceName: string) => void;
  isDeepPullingSource?: boolean;
  workspaces?: DeskWorkspace[];
  density?: ViewDensity;
  onApplyWorkspace?: (workspace: DeskWorkspace) => void;
  onSaveWorkspace?: (name: string) => void;
  onDeleteWorkspace?: (id: string) => void;
  spikeCount?: number;
  isSpikeBarVisible?: boolean;
  onToggleSpikeBar?: () => void;
  showMobileTicker?: boolean;
  onToggleMobileTicker?: () => void;
}

const CATEGORIES: {
  id: NewsCategory;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'all', label: 'ALL', icon: Layers },
  { id: 'india_markets', label: 'INDIA MARKETS', icon: TrendingUp },
  { id: 'global_business', label: 'GLOBAL BUSINESS', icon: Briefcase },
  { id: 'india', label: 'INDIA', icon: MapPin },
  { id: 'world', label: 'WORLD', icon: Globe },
  { id: 'tech', label: 'TECH & AI', icon: Cpu },
  { id: 'politics', label: 'POLITICS', icon: ShieldAlert },
  { id: 'science', label: 'SCIENCE', icon: Atom },
  { id: 'sports', label: 'SPORTS', icon: Trophy },
  { id: 'entertainment', label: 'ENT & CULTURE', icon: Film },
];

const INDIA_MARKET_SUBFILTERS = [
  { id: 'all', label: 'ALL INDIA MARKETS' },
  { id: 'markets', label: 'INDICES & NIFTY' },
  { id: 'stocks', label: 'STOCKS & IPOS' },
  { id: 'economy', label: 'ECONOMY & RBI' },
  { id: 'regulatory', label: 'SEBI & REGULATORY' },
  { id: 'companies', label: 'COMPANIES' },
];

const GLOBAL_BUSINESS_SUBFILTERS = [
  { id: 'all', label: 'ALL GLOBAL BUSINESS' },
  { id: 'global_markets', label: 'GLOBAL MARKETS' },
  { id: 'macro', label: 'MACRO & CENTRAL BANKS' },
  { id: 'corporate', label: 'CORPORATE & EARNINGS' },
  { id: 'commodities', label: 'COMMODITIES & FX' },
];

const INDIA_SUBFILTERS = [
  { id: 'all', label: 'ALL INDIA' },
  { id: 'chennai_south', label: 'CHENNAI & SOUTH' },
  { id: 'policy_infra', label: 'POLICY & INFRA' },
  { id: 'courts_law', label: 'COURTS & LAW' },
];

const TECH_SUBFILTERS = [
  { id: 'all', label: 'ALL TECH & AI' },
  { id: 'ai_models', label: 'AI & MODELS' },
  { id: 'chips_hardware', label: 'CHIPS & HARDWARE' },
  { id: 'startups_india', label: 'STARTUPS & INDIA TECH' },
  { id: 'cyber_security', label: 'CYBER & SECURITY' },
];

const WORLD_SUBFILTERS = [
  { id: 'all', label: 'ALL WORLD' },
  { id: 'conflicts_defense', label: 'CONFLICTS & DEFENSE' },
  { id: 'us_europe', label: 'US & EUROPE' },
  { id: 'asia_middle_east', label: 'ASIA & MIDDLE EAST' },
  { id: 'diplomacy_un', label: 'DIPLOMACY & UN' },
];

const SPORTS_SUBFILTERS = [
  { id: 'all', label: 'ALL SPORTS' },
  { id: 'cricket', label: 'CRICKET' },
  { id: 'football', label: 'FOOTBALL' },
  { id: 'f1_motorsport', label: 'F1 & MOTORSPORT' },
  { id: 'tennis_olympic', label: 'TENNIS & OLYMPIC' },
];

const ENTERTAINMENT_SUBFILTERS = [
  { id: 'all', label: 'ALL ENT & CULTURE' },
  { id: 'indian_cinema_ott', label: 'INDIAN CINEMA & OTT' },
  { id: 'hollywood_global', label: 'HOLLYWOOD & GLOBAL' },
  { id: 'arts_culture', label: 'ARTS, DESIGN & CULTURE' },
];

const TIME_WINDOW_OPTIONS: {
  id: RiverFilterState['timeRange'];
  label: string;
  title: string;
}[] = [
  { id: 'all_day', label: 'ALL', title: 'Show all dispatches' },
  { id: 'last_hour', label: '1H', title: 'Published in the last 1 hour' },
  { id: 'past_3_hours', label: '3H', title: 'Published in the last 3 hours' },
  { id: 'morning', label: 'TODAY IST', title: 'Published today (IST)' },
];

const URGENCY_OPTIONS = [
  { id: 'all', label: 'All Urgency' },
  { id: 'flash_or_surge', label: 'FLASH + SURGE' },
  { id: 'surge', label: 'SURGE Only' },
  { id: 'flash', label: 'FLASH Only' },
  { id: 'developing', label: 'Developing' },
  { id: 'bulletin', label: 'Bulletin' },
  { id: 'standard', label: 'Standard' },
];

export const TopicFilters: React.FC<TopicFiltersProps> = ({
  filters,
  setFilters,
  itemCounts,
  totalCount,
  onPullGoogleNewsSearch,
  isPullingGoogleNews = false,
  onDeepPullSource,
  isDeepPullingSource = false,
  workspaces = [],
  density = 'compact',
  onApplyWorkspace,
  onSaveWorkspace,
  onDeleteWorkspace,
  spikeCount = 0,
  isSpikeBarVisible = true,
  onToggleSpikeBar,
  showMobileTicker = false,
  onToggleMobileTicker,
}) => {
  const tickerMeta = getTickerMeta(filters.tickerSymbol);
  const clusterMode = filters.clusterMode || 'clustered';
  const sortMode = filters.sortMode || 'chrono';
  const neutralActiveClass =
    'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-xs';

  const isFiltered =
    filters.category !== 'all' ||
    filters.subFilter !== 'all' ||
    filters.source !== 'all' ||
    filters.urgency !== 'all' ||
    filters.timeRange !== 'all_day' ||
    filters.searchQuery !== '' ||
    clusterMode !== 'clustered' ||
    sortMode !== 'chrono' ||
    Boolean(filters.watchlistOnly) ||
    Boolean(filters.tickerSymbol) ||
    Boolean(filters.spikeTerm);

  const subFilters =
    filters.category === 'india_markets'
      ? INDIA_MARKET_SUBFILTERS
      : filters.category === 'global_business'
      ? GLOBAL_BUSINESS_SUBFILTERS
      : filters.category === 'india'
      ? INDIA_SUBFILTERS
      : filters.category === 'tech'
      ? TECH_SUBFILTERS
      : filters.category === 'world'
      ? WORLD_SUBFILTERS
      : filters.category === 'sports'
      ? SPORTS_SUBFILTERS
      : filters.category === 'entertainment'
      ? ENTERTAINMENT_SUBFILTERS
      : null;

  const handleReset = () => {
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
    }));
  };

  return (
    <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] py-1.5 sm:py-2 px-3 sm:px-4 theme-surface">
      <div className="max-w-[1840px] mx-auto flex flex-col gap-2">
        {/* Saved Desk Workspaces Bar */}
        {workspaces.length > 0 && onApplyWorkspace && onSaveWorkspace && onDeleteWorkspace && (
          <WorkspacesBar
            workspaces={workspaces}
            filters={filters}
            density={density}
            onApplyWorkspace={onApplyWorkspace}
            onSaveWorkspace={onSaveWorkspace}
            onDeleteWorkspace={onDeleteWorkspace}
          />
        )}

        {/* Row 1: All 10 Clean Desk Tabs (100% width, wrap on desktop, swipeable on phones) */}
        <div className="w-full flex items-center gap-1.5 overflow-x-auto md:flex-wrap scrollbar-none pb-0.5 md:pb-0">
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const count = cat.id === 'all' ? totalCount : itemCounts[cat.id] || 0;
            const isActive = filters.category === cat.id;

            return (
              <button
                key={cat.id}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    category: cat.id,
                    subFilter: 'all',
                  }))
                }
                className={`font-display flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold uppercase tracking-wider whitespace-nowrap transition-colors border cursor-pointer shrink-0 ${
                  isActive
                    ? 'wire-accent-btn border-transparent'
                    : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 ${
                    isActive ? 'opacity-95' : 'text-[var(--text-muted)]'
                  }`}
                />
                <span>{cat.label}</span>
                <span
                  className={`font-body font-semibold tabular-nums text-[10px] px-1.5 rounded ${
                    isActive
                      ? 'bg-black/20 text-current'
                      : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Row 2: Time Window, Active Source Pill, Urgency, Reset & Desk Sub-Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-subtle)]">
          <div className="flex flex-nowrap md:flex-wrap items-center gap-1.5 overflow-x-auto scrollbar-none w-full md:w-auto pb-0.5 md:pb-0">
            <div
              className="flex items-center gap-0.5 bg-[var(--bg-elevated)] p-0.5 rounded-lg border border-[var(--border-subtle)] shrink-0"
              role="group"
              aria-label="Time window filter"
            >
              <Clock className="w-3 h-3 text-[var(--text-muted)] ml-1.5 mr-1 shrink-0" />
              {TIME_WINDOW_OPTIONS.map((opt) => {
                const isActive = filters.timeRange === opt.id;
                return (
                  <button
                    key={opt.id}
                    onClick={() => setFilters((prev) => ({ ...prev, timeRange: opt.id }))}
                    title={opt.title}
                    className={`font-display px-2 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors whitespace-nowrap cursor-pointer shrink-0 ${
                      isActive
                        ? opt.id === 'all_day'
                          ? neutralActiveClass
                          : 'wire-accent-btn border border-transparent'
                        : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* CLUSTERED vs RAW WIRE 1-Click Mode Toggle */}
            <div
              className="flex items-center gap-0.5 bg-[var(--bg-elevated)] p-0.5 rounded-lg border border-[var(--border-subtle)] shrink-0"
              role="group"
              aria-label="Story bundling mode"
              title={
                filters.source !== 'all'
                  ? 'Filtering by a single source automatically shows unbundled raw wire dispatches'
                  : 'Switch between cross-outlet clustered stories and 100% raw unbundled wire dispatches'
              }
            >
              <button
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, clusterMode: 'clustered' }))}
                className={`font-display px-2 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors whitespace-nowrap cursor-pointer ${
                  clusterMode === 'clustered' && filters.source === 'all'
                    ? neutralActiveClass
                    : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                CLUSTERED
              </button>
              <button
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, clusterMode: 'raw' }))}
                className={`font-display px-2 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors whitespace-nowrap cursor-pointer ${
                  clusterMode === 'raw' || filters.source !== 'all'
                    ? 'wire-accent-btn border border-transparent'
                    : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                RAW WIRE
              </button>
            </div>

            {/* Optional 1-Click Publisher Flood Guard Pacer (0 items dropped) */}
            <button
              type="button"
              onClick={() =>
                setFilters((prev) => ({ ...prev, floodGuard: !prev.floodGuard }))
              }
              aria-pressed={Boolean(filters.floodGuard)}
              className={`font-display inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-colors border whitespace-nowrap cursor-pointer shrink-0 ${
                filters.floodGuard && filters.source === 'all'
                  ? 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
              }`}
              title={
                filters.source !== 'all'
                  ? 'Flood Guard applies automatically when viewing All Sources'
                  : 'Smoothly interleave bulk publisher bursts (max 2 consecutive per outlet within 30m) without hiding any stories or delaying FLASH/SURGE alerts'
              }
            >
              <ShieldCheck className="w-3 h-3 shrink-0" />
              <span>FLOOD GUARD</span>
            </button>

            {/* Optional 1-Click CHRONO vs QUANT RANK Sort Toggle (Default: CHRONO) */}
            <div
              className="flex items-center gap-0.5 bg-[var(--bg-elevated)] p-0.5 rounded-lg border border-[var(--border-subtle)] shrink-0"
              role="group"
              aria-label="River sort mode"
              title="Switch between strict newest-first chronological river and Okapi BM25 + time-decay priority ranking"
            >
              <button
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, sortMode: 'chrono' }))}
                className={`font-display px-2 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors whitespace-nowrap cursor-pointer ${
                  sortMode === 'chrono'
                    ? neutralActiveClass
                    : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                CHRONO
              </button>
              <button
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, sortMode: 'priority' }))}
                className={`font-display px-2 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-colors whitespace-nowrap cursor-pointer ${
                  sortMode === 'priority'
                    ? 'wire-accent-btn border border-transparent'
                    : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                QUANT RANK
              </button>
            </div>

            {onToggleSpikeBar && spikeCount > 0 && (
              <button
                type="button"
                onClick={onToggleSpikeBar}
                aria-pressed={isSpikeBarVisible}
                className={`font-display relative inline-flex items-center gap-1 h-[26px] px-2.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-colors border whitespace-nowrap cursor-pointer shrink-0 ${
                  isSpikeBarVisible
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
                }`}
                title={
                  isSpikeBarVisible
                    ? 'Hide Spiking Now anomaly bar'
                    : 'Show Spiking Now anomaly bar'
                }
              >
                <Activity className="w-3 h-3 shrink-0" />
                <span className="tabular-nums">SPIKES ({spikeCount})</span>
                {!isSpikeBarVisible && filters.spikeTerm && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] animate-pulse ml-0.5"
                    aria-hidden="true"
                  />
                )}
              </button>
            )}

            {onToggleMobileTicker && (
              <button
                type="button"
                onClick={onToggleMobileTicker}
                aria-pressed={showMobileTicker}
                className={`md:hidden font-display inline-flex items-center gap-1 h-[26px] px-2.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-colors border whitespace-nowrap cursor-pointer shrink-0 ${
                  showMobileTicker
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                }`}
                title={showMobileTicker ? 'Hide market ticker tape' : 'Show market ticker tape'}
              >
                <TrendingUp className="w-3 h-3 shrink-0" />
                <span>TICKER</span>
              </button>
            )}

            {filters.spikeTerm && (
              <button
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, spikeTerm: null }))}
                className="font-body inline-flex items-center gap-1.5 h-[26px] px-2.5 rounded-lg text-[11px] font-semibold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] transition-colors cursor-pointer whitespace-nowrap"
                title={`Clear spike filter (${filters.spikeTerm})`}
              >
                <span>Spike: {filters.spikeTerm}</span>
                <X className="w-3 h-3 shrink-0" />
              </button>
            )}

            {filters.source !== 'all' && (
              <div className="inline-flex items-center gap-1.5 flex-wrap max-w-full">
                <button
                  onClick={() => setFilters((prev) => ({ ...prev, source: 'all' }))}
                  className="font-body inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] transition-colors cursor-pointer whitespace-nowrap max-w-full"
                  title={`Clear source filter (${filters.source})`}
                >
                  <span className="truncate max-w-[140px]">Source: {filters.source}</span>
                  <X className="w-3 h-3 shrink-0" />
                </button>
                {onDeepPullSource && (
                  <button
                    type="button"
                    onClick={() => onDeepPullSource(filters.source)}
                    disabled={isDeepPullingSource}
                    className="font-display inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider wire-accent-btn transition-colors cursor-pointer whitespace-nowrap disabled:opacity-65"
                    title={`Pull 100+ deep archive dispatches directly from ${filters.source}`}
                  >
                    {isDeepPullingSource ? (
                      <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                    ) : (
                      <Download className="w-3 h-3 shrink-0" />
                    )}
                    <span>
                      {isDeepPullingSource ? 'PULLING ARCHIVE...' : 'DEEP PULL MORE'}
                    </span>
                  </button>
                )}
              </div>
            )}

            {tickerMeta && (
              <div className="inline-flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, tickerSymbol: null }))}
                  className="font-body inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] transition-colors cursor-pointer whitespace-nowrap"
                  title={`Clear ticker filter (${tickerMeta.label})`}
                >
                  <span>Ticker: {tickerMeta.label}</span>
                  <X className="w-3 h-3 shrink-0" />
                </button>
                {onPullGoogleNewsSearch && (
                  <button
                    type="button"
                    onClick={() => onPullGoogleNewsSearch(tickerMeta.googleSearchQuery)}
                    disabled={isPullingGoogleNews}
                    className="font-display inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider wire-accent-btn transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                    title={`Pull live Google News stories for ${tickerMeta.label}`}
                  >
                    <Globe className="w-3 h-3 shrink-0" />
                    <span>
                      {isPullingGoogleNews
                        ? 'PULLING LIVE...'
                        : `PULL LIVE G-NEWS FOR ${tickerMeta.label}`}
                    </span>
                  </button>
                )}
              </div>
            )}

            <div className="relative flex items-center shrink-0">
              <select
                value={filters.urgency}
                onChange={(e) => setFilters((prev) => ({ ...prev, urgency: e.target.value }))}
                aria-label="Urgency filter"
                className="appearance-none h-[26px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg pl-2.5 pr-6 font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] cursor-pointer transition-colors"
              >
                {URGENCY_OPTIONS.map((opt) => (
                  <option
                    key={opt.id}
                    value={opt.id}
                    className="bg-[var(--bg-surface)] text-[var(--text-primary)] font-body font-semibold normal-case text-xs"
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3 h-3 text-[var(--text-muted)] pointer-events-none absolute right-2" />
            </div>

            {isFiltered && (
              <button
                onClick={handleReset}
                className="font-display flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)] hover:text-white px-2.5 py-1.5 rounded-lg bg-[var(--accent-urgent-soft)] hover:bg-[var(--accent-urgent)] border border-[var(--accent-urgent-border)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>RESET</span>
              </button>
            )}
          </div>

          {subFilters && (
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none max-w-full">
              <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] mr-0.5 shrink-0">
                DESK:
              </span>
              {subFilters.map((sf) => {
                const isActive = filters.subFilter === sf.id;
                return (
                  <button
                    key={sf.id}
                    onClick={() => setFilters((prev) => ({ ...prev, subFilter: sf.id }))}
                    className={`font-display px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap transition-colors border cursor-pointer shrink-0 ${
                      isActive
                        ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
                    }`}
                  >
                    {sf.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
