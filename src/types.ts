export type NewsCategory =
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
  | 'culture'
  | 'finance';

export type UrgencyLevel = 'flash' | 'developing' | 'bulletin' | 'standard';

export type SignalTag =
  | 'RATE DECISION'
  | 'REGULATORY'
  | 'EARNINGS'
  | 'M&A / IPO'
  | 'MACRO'
  | 'JUDICIAL'
  | 'GEOPOLITICS';

export type ViewDensity = 'compact' | 'rich' | 'headline_wire' | 'terminal_wall';

export type ThemeId =
  | 'obsidian'
  | 'amber_desk'
  | 'emerald_floor'
  | 'nordic_slate'
  | 'crimson_press';

export type ThemeMode = 'dark' | 'light';

export interface ClusteredSource {
  id: string;
  source: string;
  title: string;
  url?: string;
  timestamp: string;
  publishedAt: string;
  isGoogleNews?: boolean;
}

export interface NewsItem {
  id: string;
  timestamp: string;
  publishedAt: string;
  title: string;
  summary: string;
  fullContent: string;
  category: NewsCategory;
  subCategory?: string;
  source: string;
  urgency: UrgencyLevel;
  imageUrl?: string;
  url?: string;
  readTime: string;
  keyTakeaways: string[];
  tags: string[];
  impactScore: number;
  author: string;
  location?: string;
  isNew?: boolean;
  isGoogleNews?: boolean;
  bookmarked?: boolean;
  clusteredSources?: ClusteredSource[];
  matchedWatchlist?: string[];
  isSurge?: boolean;
  surgeWindowMinutes?: number;
  velocityWiresCount?: number;
  signalTags?: SignalTag[];
  extractedFigures?: string[];
  quantScore?: number;
  quantReason?: string;
  _searchText?: string;
}

export interface SourceHealthEntry {
  id: string;
  name: string;
  domain: string;
  category: NewsCategory;
  status: 'live' | 'failover' | 'stale' | 'error' | 'pending';
  itemCount: number;
  lastFetchedAt: string | null;
  latencyMs?: number;
  error?: string;
  isGoogleNews?: boolean;
  isCustom?: boolean;
  newestPublishedAt?: string | null;
  newestAgeMinutes?: number | null;
  freshnessTier?: 'hot' | 'fresh' | 'aging' | 'stale' | 'empty';
  healedViaLiveSearch?: boolean;
  duplicateRatioPct?: number;
}

export interface CustomFeedDefinition {
  id: string;
  name: string;
  mode: 'rss' | 'gnews_topic';
  url: string;
  topicQuery?: string;
  whenWindow?: '1h' | '2h' | '6h' | '12h' | '24h';
  category: NewsCategory;
  subCategory?: string;
  enabled: boolean;
  createdAt: string;
}

export interface MarketTickerItem {
  symbol: string;
  label: string;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  currency?: string;
  marketState?: string;
  error?: boolean;
}

export interface RiverFilterState {
  category: NewsCategory;
  subFilter: string;
  source: string;
  urgency: string;
  searchQuery: string;
  timeRange: 'all_day' | 'last_hour' | 'past_3_hours' | 'morning';
  watchlistOnly?: boolean;
  tickerSymbol?: string | null;
  clusterMode?: 'clustered' | 'raw';
  floodGuard?: boolean;
  sortMode?: 'chrono' | 'priority';
  spikeTerm?: string | null;
}

export interface DeskWorkspace {
  id: string;
  name: string;
  isPreset?: boolean;
  filters: {
    category: NewsCategory;
    subFilter: string;
    urgency: string;
    timeRange: RiverFilterState['timeRange'];
    watchlistOnly?: boolean;
    tickerSymbol?: string | null;
    source?: string;
    clusterMode?: 'clustered' | 'raw';
  };
  density?: ViewDensity;
}

export interface ExtractedArticlePayload {
  success: boolean;
  url: string;
  title?: string;
  byline?: string;
  siteName?: string;
  publishedTime?: string;
  paragraphs: string[];
  wordCount: number;
  readTimeMinutes: number;
  isPartialOrPaywalled?: boolean;
  cached?: boolean;
  error?: string;
}

export interface DeterministicDispatchBrief {
  leadDispatch: string;
  corroboration: {
    sourceCount: number;
    corroboratingOutlets: string[];
    summary: string;
  };
  deskClassification: {
    urgency: UrgencyLevel;
    categoryLabel: string;
    locationLabel: string;
    watchlistHits: string[];
    signalReason: string;
  };
  extractedBullets: string[];
  relatedDispatches: NewsItem[];
  textRankSynthesis?: {
    leadSynthesis: string;
    rankedPoints: { text: string; source: string; centralityScore: number }[];
    wiresSynthesizedCount: number;
  };
}

export interface WireDigestCategoryGroup {
  id: NewsCategory;
  label: string;
  count: number;
  flashCount: number;
  stories: NewsItem[];
}

export interface WireDigestData {
  generatedAtLabel: string;
  windowLabel: string;
  activeLastHour: number;
  activeLast3Hours: number;
  totalPoolCount: number;
  flashCount: number;
  developingCount: number;
  dominantCategoryLabel: string;
  dominantCategoryCount: number;
  topPublishers: { name: string; count: number }[];
  topMultiSourceStories: (NewsItem & {
    sourceCount: number;
    priorityScore: number;
  })[];
  categoryBreakdown: WireDigestCategoryGroup[];
  audioScript: string;
  regimePulse?: import('./lib/livingBrainEngine').DeskRegimePulse;
}
