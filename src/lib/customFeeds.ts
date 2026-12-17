import { CustomFeedDefinition, NewsCategory } from '../types.js';

export const CUSTOM_FEEDS_STORAGE_KEY = 'live_wire_custom_feeds_v1';
export const MAX_CUSTOM_FEEDS = 30;

const VALID_WHEN_WINDOWS = new Set(['1h', '2h', '6h', '12h', '24h']);
const VALID_CATEGORIES = new Set<NewsCategory>([
  'india_markets',
  'global_business',
  'india',
  'world',
  'tech',
  'politics',
  'science',
  'sports',
  'entertainment',
  'culture',
]);

export function buildGoogleNewsTopicUrl(
  topicQuery: string,
  whenWindow: CustomFeedDefinition['whenWindow'] = '2h'
): string {
  const cleanQuery = topicQuery.trim().slice(0, 180);
  const safeWindow = whenWindow && VALID_WHEN_WINDOWS.has(whenWindow) ? whenWindow : '2h';
  return `https://news.google.com/rss/search?q=${encodeURIComponent(
    `${cleanQuery} when:${safeWindow}`
  )}&hl=en-IN&gl=IN&ceid=IN:en`;
}

export function extractDomainFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase() || 'custom-wire';
  } catch {
    return 'custom-wire';
  }
}

export function normalizeCustomFeedDefinition(raw: any): CustomFeedDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 64) : '';
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '';
  const mode = raw.mode === 'gnews_topic' ? 'gnews_topic' : raw.mode === 'rss' ? 'rss' : null;
  if (!id || !name || !mode) return null;

  const whenWindow: CustomFeedDefinition['whenWindow'] = VALID_WHEN_WINDOWS.has(raw.whenWindow)
    ? raw.whenWindow
    : '2h';
  const topicQuery =
    typeof raw.topicQuery === 'string' ? raw.topicQuery.trim().slice(0, 180) : undefined;
  const url =
    mode === 'gnews_topic' && topicQuery
      ? buildGoogleNewsTopicUrl(topicQuery, whenWindow)
      : typeof raw.url === 'string'
      ? raw.url.trim().slice(0, 600)
      : '';

  if (!url) return null;

  const category: NewsCategory = VALID_CATEGORIES.has(raw.category) ? raw.category : 'india';
  const subCategory =
    typeof raw.subCategory === 'string' && raw.subCategory.trim()
      ? raw.subCategory.trim().slice(0, 40)
      : undefined;

  return {
    id,
    name,
    mode,
    url,
    topicQuery,
    whenWindow,
    category,
    subCategory,
    enabled: raw.enabled !== false,
    createdAt:
      typeof raw.createdAt === 'string' && raw.createdAt.trim()
        ? raw.createdAt
        : new Date().toISOString(),
  };
}

export function loadCustomFeeds(): CustomFeedDefinition[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_FEEDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeCustomFeedDefinition)
      .filter((f): f is CustomFeedDefinition => Boolean(f))
      .slice(0, MAX_CUSTOM_FEEDS);
  } catch {
    return [];
  }
}

export function saveCustomFeeds(feeds: CustomFeedDefinition[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      CUSTOM_FEEDS_STORAGE_KEY,
      JSON.stringify(feeds.slice(0, MAX_CUSTOM_FEEDS))
    );
  } catch {
    // ignore quota errors
  }
}
