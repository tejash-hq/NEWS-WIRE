import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import path from 'path';
import type express from 'express';
import Parser from 'rss-parser';
import { INITIAL_NEWS_RIVER } from '../src/data/mockNewsRiver.js';
import {
  NewsItem,
  NewsCategory,
  SourceHealthEntry,
  MarketTickerItem,
} from '../src/types.js';
import {
  classifyStrictUrgency,
  normalizeCategory,
  NON_ENGLISH_SCRIPT_REGEX,
  isEnglishOnlyItem,
} from '../src/lib/storyIntelligence.js';
import { getNewsOutletLogoUrl } from '../src/lib/imageUtils.js';
import { FREE_RSS_FEEDS, FeedConfig } from './feeds.js';

export const IS_VERCEL = Boolean(process.env.VERCEL);

// Tuned for ultra-fast cold-start sweeps on Vercel Serverless & persistent Node
export const MAX_RIVER_ITEMS = 1500;
export const MAX_ITEMS_PER_FEED = 16;
export const FEED_CHUNK_SIZE = 30;
export const FEED_TIMEOUT_MS = 3800;
const FAST_TIER_TTL_MS = 2 * 60 * 1000;
const GENERAL_TIER_TTL_MS = 4 * 60 * 1000;
const BACKGROUND_SYNC_INTERVAL_MS = 45 * 1000;
const STALE_TRIGGER_MS = 90 * 1000;
const PERSIST_DEBOUNCE_MS = 12 * 1000;

const FAST_TIER_CATEGORIES = new Set<NewsCategory>([
  'india_markets',
  'global_business',
  'india',
  'politics',
  'world',
]);

// Vercel filesystem is read-only outside os.tmpdir()
const CACHE_DIR = IS_VERCEL
  ? path.resolve(os.tmpdir(), 'live-wire-cache')
  : path.resolve(process.cwd(), '.cache');
const CACHE_FILE = path.resolve(CACHE_DIR, 'wire-store.json');
const MOCK_ITEM_IDS = new Set<string>(INITIAL_NEWS_RIVER.map((item) => item.id));

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/rss+xml, application/xml, text/xml, application/atom+xml;q=0.9, */*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

const rssParser = new Parser({
  headers: BROWSER_HEADERS,
  timeout: FEED_TIMEOUT_MS,
  customFields: {
    item: [
      ['source', 'rssSource'],
      ['content:encoded', 'contentEncoded'],
    ],
  },
});

function cleanText(text: string): string {
  if (!text) return '';
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&hellip;/gi, '…')
    .replace(/&#\d+;/g, '')
    .replace(/\s*Details here\.?\s*$/i, '')
    .replace(/\s*Read more\.?\s*$/i, '')
    .replace(/\s*Click here for details\.?\s*$/i, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function cleanRichRssContent(htmlOrText: string): string {
  if (!htmlOrText) return '';
  const withBreaks = htmlOrText
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n');

  return withBreaks
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&hellip;/gi, '…')
    .replace(/&#\d+;/g, '')
    .replace(/\s*Details here\.?\s*$/i, '')
    .replace(/\s*Read more\.?\s*$/i, '')
    .replace(/\s*Click here for details\.?\s*$/i, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const TRACKING_PARAM_PREFIXES = ['utm_'];
const TRACKING_PARAM_EXACT = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  'ocid',
  'ns_mchannel',
  'ns_source',
  'ns_campaign',
  'guccounter',
  'guce_referrer',
  'guce_referrer_sig',
  'igshid',
]);

export function sanitizeArticleUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    const keysToDelete: string[] = [];
    parsed.searchParams.forEach((_, key) => {
      const lowerKey = key.toLowerCase();
      if (
        TRACKING_PARAM_EXACT.has(lowerKey) ||
        TRACKING_PARAM_PREFIXES.some((prefix) => lowerKey.startsWith(prefix))
      ) {
        keysToDelete.push(key);
      }
    });
    for (const k of keysToDelete) {
      parsed.searchParams.delete(k);
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

// In-memory store of live news river items (strictly chronological descending)
let riverItems: NewsItem[] = [];
let hasLiveRssLoaded = false;
let lastSyncTime: string | null = null;
let lastSyncCompletedMs = 0;

interface DiskWireStore {
  savedAt: string;
  lastSyncTime: string | null;
  riverItems: NewsItem[];
}

function loadDiskStore(): void {
  try {
    if (!fs.existsSync(CACHE_FILE)) return;
    const raw = fs.readFileSync(CACHE_FILE, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw) as Partial<DiskWireStore>;

    if (Array.isArray(parsed.riverItems) && parsed.riverItems.length > 0) {
      const loadedLive = parsed.riverItems
        .filter((item): item is NewsItem => Boolean(item && item.id && item.title))
        .filter((item) => !MOCK_ITEM_IDS.has(item.id) && isEnglishOnlyItem(item))
        .map((item) => ({
          ...item,
          category: normalizeCategory(item),
          url: sanitizeArticleUrl(item.url),
        }))
        .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
        .slice(0, MAX_RIVER_ITEMS);

      if (loadedLive.length > 0) {
        riverItems = loadedLive;
        hasLiveRssLoaded = true;
      }
    }

    if (typeof parsed.lastSyncTime === 'string' && parsed.lastSyncTime.trim()) {
      lastSyncTime = parsed.lastSyncTime;
    }
  } catch {
    // Ignore disk cache read errors on cold/serverless starts
  }
}

loadDiskStore();

// Only fall back to INITIAL_NEWS_RIVER if disk cache is empty and zero live RSS items have loaded yet
if (riverItems.length === 0) {
  riverItems = INITIAL_NEWS_RIVER.map((item) => ({
    ...item,
    category: normalizeCategory(item),
  }));
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function persistStoreNow(): void {
  const realItems = riverItems.filter((item) => !MOCK_ITEM_IDS.has(item.id)).slice(0, MAX_RIVER_ITEMS);
  if (realItems.length === 0) return;

  const payload: DiskWireStore = {
    savedAt: new Date().toISOString(),
    lastSyncTime,
    riverItems: realItems,
  };

  try {
    if (!CACHE_FILE.startsWith(CACHE_DIR + path.sep)) return;
    fs.promises
      .mkdir(CACHE_DIR, { recursive: true })
      .then(() => {
        const tmpFile = `${CACHE_FILE}.tmp`;
        return fs.promises
          .writeFile(tmpFile, JSON.stringify(payload), 'utf8')
          .then(() => fs.promises.rename(tmpFile, CACHE_FILE));
      })
      .catch(() => {
        // Silently ignore read-only / ephemeral disk write errors
      });
  } catch {
    // Silently ignore filesystem errors in serverless environments
  }
}

function schedulePersistStore(): void {
  if (IS_VERCEL) {
    // Serverless invocations may freeze immediately after response; write asynchronously without timer delay
    persistStoreNow();
    return;
  }
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistStoreNow();
  }, PERSIST_DEBOUNCE_MS);
}

// --- SERVER-SENT EVENTS (SSE) LIVE WIRE HUB (Persistent Node Only) ---
const sseClients = new Set<express.Response>();

export function addSseClient(res: express.Response): void {
  sseClients.add(res);
}

export function removeSseClient(res: express.Response): void {
  sseClients.delete(res);
}

function broadcastNewDispatches(newItems: NewsItem[]): void {
  if (IS_VERCEL || newItems.length === 0 || sseClients.size === 0) return;
  const payload = JSON.stringify({
    items: newItems,
    sourceHealth: Array.from(sourceHealthMap.values()),
    lastSyncTime,
  });
  const frame = `event: new_dispatches\ndata: ${payload}\n\n`;

  for (const client of Array.from(sseClients)) {
    try {
      client.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
}

// Tiered per-feed memory cache & live Source Health registry
const feedMemoryCache = new Map<string, { fetchedAt: number; items: NewsItem[] }>();
export const sourceHealthMap = new Map<string, SourceHealthEntry>();

for (const cfg of FREE_RSS_FEEDS) {
  sourceHealthMap.set(cfg.id, {
    id: cfg.id,
    name: cfg.defaultSource,
    domain: cfg.domain,
    category: cfg.category,
    status: 'pending',
    itemCount: 0,
    lastFetchedAt: null,
    isGoogleNews: Boolean(cfg.isGoogleNews),
  });
}

function getFeedCacheTtl(category: NewsCategory): number {
  return FAST_TIER_CATEGORIES.has(category) ? FAST_TIER_TTL_MS : GENERAL_TIER_TTL_MS;
}

function matchesKeyword(text: string, kw: string): boolean {
  const escaped = kw.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
  const regex = new RegExp(`(?:^|[^a-zA-Z0-9])${escaped}(?:$|[^a-zA-Z0-9])`, 'i');
  return regex.test(text);
}

function detectStoryCategory(title: string, summary = '', defaultCat?: NewsCategory): NewsCategory {
  const text = `${title} ${summary}`.toLowerCase();

  if (
    matchesKeyword(text, 'cinema') || matchesKeyword(text, 'movie') || matchesKeyword(text, 'movies') ||
    matchesKeyword(text, 'bollywood') || matchesKeyword(text, 'hollywood') || matchesKeyword(text, 'tollywood') ||
    matchesKeyword(text, 'kollywood') || matchesKeyword(text, 'mollywood') || matchesKeyword(text, 'ott') ||
    matchesKeyword(text, 'netflix') || matchesKeyword(text, 'prime video') || matchesKeyword(text, 'hotstar') ||
    matchesKeyword(text, 'jiocinema') || matchesKeyword(text, 'box office') || matchesKeyword(text, 'trailer') ||
    matchesKeyword(text, 'teaser') || matchesKeyword(text, 'actor') || matchesKeyword(text, 'actress') ||
    matchesKeyword(text, 'director') || matchesKeyword(text, 'film') || matchesKeyword(text, 'films') ||
    matchesKeyword(text, 'starring') || matchesKeyword(text, 'release date') || matchesKeyword(text, 'filmfare') ||
    matchesKeyword(text, 'oscar') || matchesKeyword(text, 'oscars') || matchesKeyword(text, 'cannes') ||
    matchesKeyword(text, 'pinkvilla') || matchesKeyword(text, 'imdb') || matchesKeyword(text, 'celebrity') ||
    matchesKeyword(text, 'starrer') || matchesKeyword(text, 'showbiz') || matchesKeyword(text, 'entertainment') ||
    matchesKeyword(text, 'series') || matchesKeyword(text, 'season') || matchesKeyword(text, 'premiere') ||
    matchesKeyword(text, 'blockbuster') || matchesKeyword(text, 'shah rukh') || matchesKeyword(text, 'srk') ||
    matchesKeyword(text, 'salman') || matchesKeyword(text, 'prabhas') || matchesKeyword(text, 'ranbir') ||
    matchesKeyword(text, 'vijay') || matchesKeyword(text, 'ajith') || matchesKeyword(text, 'allu arjun') ||
    matchesKeyword(text, 'ram charan') || matchesKeyword(text, 'deepika') || matchesKeyword(text, 'alia')
  ) {
    return 'entertainment';
  }

  if (
    matchesKeyword(text, 'cricket') || matchesKeyword(text, 'ipl') || matchesKeyword(text, 'bcci') ||
    matchesKeyword(text, 't20') || matchesKeyword(text, 'wicket') || matchesKeyword(text, 'runs') ||
    matchesKeyword(text, 'kohli') || matchesKeyword(text, 'rohit') || matchesKeyword(text, 'bumrah') ||
    matchesKeyword(text, 'football') || matchesKeyword(text, 'soccer') || matchesKeyword(text, 'messi') ||
    matchesKeyword(text, 'ronaldo') || matchesKeyword(text, 'champions league') || matchesKeyword(text, 'premier league') ||
    matchesKeyword(text, 'formula 1') || matchesKeyword(text, 'f1') || matchesKeyword(text, 'grand prix') ||
    matchesKeyword(text, 'tennis') || matchesKeyword(text, 'wimbledon') || matchesKeyword(text, 'grand slam') ||
    matchesKeyword(text, 'djokovic') || matchesKeyword(text, 'alcaraz') || matchesKeyword(text, 'federer') ||
    matchesKeyword(text, 'basketball') || matchesKeyword(text, 'nba') || matchesKeyword(text, 'badminton') ||
    matchesKeyword(text, 'hockey') || matchesKeyword(text, 'golf') || matchesKeyword(text, 'olympics') ||
    matchesKeyword(text, 'tournament') || matchesKeyword(text, 'championship') || matchesKeyword(text, 'match')
  ) {
    return 'sports';
  }

  if (
    matchesKeyword(text, 'iran') || matchesKeyword(text, 'israel') || matchesKeyword(text, 'gaza') ||
    matchesKeyword(text, 'strike') || matchesKeyword(text, 'strikes') || matchesKeyword(text, 'military') ||
    matchesKeyword(text, 'missile') || matchesKeyword(text, 'war') || matchesKeyword(text, 'conflict') ||
    matchesKeyword(text, 'defense') || matchesKeyword(text, 'ceasefire') || matchesKeyword(text, 'weapons') ||
    matchesKeyword(text, 'un') || matchesKeyword(text, 'united nations') || matchesKeyword(text, 'diplomacy') ||
    matchesKeyword(text, 'embassy') || matchesKeyword(text, 'sanctions') || matchesKeyword(text, 'white house') ||
    matchesKeyword(text, 'kremlin') || matchesKeyword(text, 'ramming') || matchesKeyword(text, 'attack') ||
    matchesKeyword(text, 'police') || matchesKeyword(text, 'manhunt') || matchesKeyword(text, 'suspect') ||
    matchesKeyword(text, 'crime') || matchesKeyword(text, 'arrest') || matchesKeyword(text, 'protest') ||
    matchesKeyword(text, 'berlin') || matchesKeyword(text, 'germany') || matchesKeyword(text, 'ukraine') ||
    matchesKeyword(text, 'russia') || matchesKeyword(text, 'china')
  ) {
    return 'world';
  }

  if (
    matchesKeyword(text, 'ai') || matchesKeyword(text, 'artificial intelligence') || matchesKeyword(text, 'semiconductor') ||
    matchesKeyword(text, 'chip') || matchesKeyword(text, 'nvidia') || matchesKeyword(text, 'processor') ||
    matchesKeyword(text, 'intel') || matchesKeyword(text, 'tsmc') || matchesKeyword(text, 'cybersecurity') ||
    matchesKeyword(text, 'hacker') || matchesKeyword(text, 'software') || matchesKeyword(text, 'quantum') ||
    matchesKeyword(text, 'app') || matchesKeyword(text, 'iphone') || matchesKeyword(text, 'smartphone')
  ) {
    return 'tech';
  }

  if (defaultCat === 'india_markets' || defaultCat === 'global_business') {
    return defaultCat;
  }

  if (
    matchesKeyword(text, 'sensex') || matchesKeyword(text, 'nifty') || matchesKeyword(text, 'rbi') ||
    matchesKeyword(text, 'sebi') || matchesKeyword(text, 'rupee') || matchesKeyword(text, 'bse') ||
    matchesKeyword(text, 'nse') || matchesKeyword(text, 'dalal street') || matchesKeyword(text, 'moneycontrol') ||
    matchesKeyword(text, 'livemint') || matchesKeyword(text, 'ndtv profit')
  ) {
    return 'india_markets';
  }

  if (
    matchesKeyword(text, 'wall street') || matchesKeyword(text, 'fed rate') || matchesKeyword(text, 'nasdaq') ||
    matchesKeyword(text, 's&p 500') || matchesKeyword(text, 'dow jones') || matchesKeyword(text, 'brent crude') ||
    matchesKeyword(text, 'central bank') || matchesKeyword(text, 'inflation') || matchesKeyword(text, 'gdp') ||
    matchesKeyword(text, 'quarterly results') || matchesKeyword(text, 'earnings') || matchesKeyword(text, 'ipo') ||
    matchesKeyword(text, 'treasury') || matchesKeyword(text, 'bonds') || matchesKeyword(text, 'stocks') ||
    matchesKeyword(text, 'stock market') || matchesKeyword(text, 'banking')
  ) {
    return defaultCat === 'india' ? 'india_markets' : 'global_business';
  }

  if (
    matchesKeyword(text, 'nasa') || matchesKeyword(text, 'isro') || matchesKeyword(text, 'jwst') ||
    matchesKeyword(text, 'spacecraft') || matchesKeyword(text, 'exoplanet') || matchesKeyword(text, 'mars') ||
    matchesKeyword(text, 'telescope') || matchesKeyword(text, 'rocket') || matchesKeyword(text, 'satellite') ||
    matchesKeyword(text, 'healthcare') || matchesKeyword(text, 'pharma') || matchesKeyword(text, 'vaccine') ||
    matchesKeyword(text, 'climate') || matchesKeyword(text, 'renewable energy') || matchesKeyword(text, 'physics') ||
    matchesKeyword(text, 'astronomy')
  ) {
    return 'science';
  }

  if (
    matchesKeyword(text, 'election') || matchesKeyword(text, 'parliament') || matchesKeyword(text, 'prime minister') ||
    matchesKeyword(text, 'president') || matchesKeyword(text, 'governor') || matchesKeyword(text, 'congress') ||
    matchesKeyword(text, 'senate') || matchesKeyword(text, 'voting') || matchesKeyword(text, 'bill') ||
    matchesKeyword(text, 'supreme court') || matchesKeyword(text, 'cabinet') || matchesKeyword(text, 'pib')
  ) {
    return 'politics';
  }

  return defaultCat && defaultCat !== 'all' ? defaultCat : 'world';
}

export function formatISTTimestamp(dateInput?: string | Date): string {
  let d: Date;
  if (dateInput) {
    d = new Date(dateInput);
    if (isNaN(d.getTime())) {
      d = new Date();
    }
  } else {
    d = new Date();
  }

  const now = new Date();
  const getISTDateString = (date: Date) => {
    return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  };

  const itemISTDate = getISTDateString(d);
  const nowISTDate = getISTDateString(now);

  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayISTDate = getISTDateString(yesterday);

  const timeStr = d
    .toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
    .toUpperCase();

  if (itemISTDate === nowISTDate) {
    return `${timeStr} IST`;
  } else if (itemISTDate === yesterdayISTDate) {
    return `Yesterday ${timeStr} IST`;
  } else {
    const dateStr = d.toLocaleDateString('en-US', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
    });
    return `${dateStr}, ${timeStr} IST`;
  }
}

async function fetchXmlWithTimeout(url: string, timeoutMs = FEED_TIMEOUT_MS): Promise<{ xml: string; status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: BROWSER_HEADERS,
      redirect: 'follow',
      signal: controller.signal,
    });
    const xml = await response.text();
    return { xml, status: response.status };
  } finally {
    clearTimeout(timer);
  }
}

function extractRssSourceName(rawItem: any, fallbackSource: string): { sourceName: string; cleanTitle: string } {
  let cleanTitle = cleanText(rawItem.title || '');
  let sourceName = fallbackSource;

  const rssSource = rawItem.rssSource ?? rawItem.source;
  if (typeof rssSource === 'string' && rssSource.trim()) {
    sourceName = cleanText(rssSource);
  } else if (rssSource && typeof rssSource === 'object') {
    const extracted = rssSource._ || rssSource['#text'] || rssSource.title || '';
    if (typeof extracted === 'string' && extracted.trim()) {
      sourceName = cleanText(extracted);
    }
  }

  const dashIdx = cleanTitle.lastIndexOf(' - ');
  if (dashIdx > 12) {
    const possiblePub = cleanTitle.slice(dashIdx + 3).trim();
    if (possiblePub.length >= 2 && possiblePub.length <= 60) {
      if (!sourceName || sourceName === fallbackSource || sourceName.toLowerCase().startsWith('google news')) {
        sourceName = possiblePub;
      }
      cleanTitle = cleanTitle.slice(0, dashIdx).trim();
    }
  }

  return { sourceName: sourceName || fallbackSource, cleanTitle };
}

function parseRssItemsToNews(
  rawItems: any[],
  feedConfig: { category: NewsCategory; subCategory?: string; defaultSource: string; isGoogleNews?: boolean },
  isGoogleAggregated: boolean
): NewsItem[] {
  const items: NewsItem[] = [];

  for (const item of rawItems.slice(0, MAX_ITEMS_PER_FEED)) {
    if (!item.title) continue;
    if (NON_ENGLISH_SCRIPT_REGEX.test(String(item.title))) continue;

    const { sourceName, cleanTitle } = extractRssSourceName(item, feedConfig.defaultSource);
    if (!cleanTitle || NON_ENGLISH_SCRIPT_REGEX.test(cleanTitle)) continue;

    const rawRichBody = String(
      item.contentEncoded ||
        item['content:encoded'] ||
        item.content ||
        item.summary ||
        item.contentSnippet ||
        ''
    );
    const rawSnippetSource = String(item.contentSnippet || item.summary || item.content || '');

    if (rawRichBody && NON_ENGLISH_SCRIPT_REGEX.test(rawRichBody)) continue;
    if (rawSnippetSource && NON_ENGLISH_SCRIPT_REGEX.test(rawSnippetSource)) continue;

    let fullContentText = cleanRichRssContent(rawRichBody || rawSnippetSource || cleanTitle);
    let summaryText = cleanText(rawSnippetSource || fullContentText || cleanTitle);

    if (NON_ENGLISH_SCRIPT_REGEX.test(summaryText) || NON_ENGLISH_SCRIPT_REGEX.test(fullContentText)) {
      continue;
    }

    if (isGoogleAggregated && summaryText.toLowerCase() === cleanTitle.toLowerCase()) {
      summaryText = `${cleanTitle} — reported via ${sourceName}.`;
    }
    if (summaryText.length > 280) {
      summaryText = `${summaryText.substring(0, 277).trimEnd()}…`;
    }

    if (!fullContentText || fullContentText.length < summaryText.length) {
      fullContentText = summaryText;
    }
    if (fullContentText.length > 2500) {
      fullContentText = `${fullContentText.substring(0, 2497).trimEnd()}…`;
    }

    const pubDate = item.pubDate || item.isoDate ? new Date(item.pubDate || item.isoDate) : new Date();
    const validPubDate = isNaN(pubDate.getTime()) ? new Date() : pubDate;
    const timestamp = formatISTTimestamp(validPubDate);

    // Deterministic SHA-256 RSS ID (stable across restarts, bookmarks, and re-syncs)
    const normalizedCleanTitle = cleanTitle.toLowerCase().replace(/\s+/g, ' ').trim();
    const canonicalSource = sourceName.toLowerCase().replace(/\s+/g, ' ').trim();
    const hash = crypto
      .createHash('sha256')
      .update(`${normalizedCleanTitle}::${canonicalSource}`)
      .digest('hex');
    const itemId = `rss-${hash.slice(0, 20)}`;

    const cleanUrl = sanitizeArticleUrl(item.link);
    const realCategory = detectStoryCategory(cleanTitle, summaryText, feedConfig.category);
    const strictUrgency = classifyStrictUrgency(cleanTitle, summaryText, realCategory);

    items.push({
      id: itemId,
      timestamp,
      publishedAt: validPubDate.toISOString(),
      title: cleanTitle,
      summary: summaryText || cleanTitle,
      fullContent: fullContentText || summaryText || cleanTitle,
      category: realCategory,
      subCategory: feedConfig.subCategory,
      source: sourceName,
      url: cleanUrl,
      urgency: strictUrgency,
      imageUrl: getNewsOutletLogoUrl(sourceName),
      readTime: fullContentText.length > 900 ? '3 min read' : '2 min read',
      keyTakeaways: [
        cleanTitle,
        `Published at ${timestamp}`,
        `Category: ${realCategory.toUpperCase()}`,
      ],
      tags: [
        realCategory,
        ...(feedConfig.subCategory ? [feedConfig.subCategory] : []),
        sourceName.replace(/\s+/g, ''),
        isGoogleAggregated ? 'GoogleNews' : 'DirectWire',
      ],
      impactScore: strictUrgency === 'flash' ? 9 : strictUrgency === 'developing' ? 7 : 5,
      author: sourceName,
      location:
        realCategory === 'india' || realCategory === 'india_markets' || realCategory === 'politics'
          ? 'India'
          : 'Global',
      isNew: true,
      isGoogleNews: isGoogleAggregated,
    });
  }

  return items;
}

function mergeIncomingItems(incoming: NewsItem[], isRealRssBatch = true): NewsItem[] {
  const validIncoming = incoming.filter((item) => isEnglishOnlyItem(item));
  if (validIncoming.length === 0) return [];

  // Purge cold-boot fallback items immediately once real RSS dispatches arrive
  if (isRealRssBatch && !hasLiveRssLoaded) {
    riverItems = riverItems.filter((item) => !MOCK_ITEM_IDS.has(item.id));
    hasLiveRssLoaded = true;
  }

  const existingIds = new Set(riverItems.map((i) => i.id));
  const existingTitles = new Set(riverItems.map((i) => i.title.toLowerCase().trim()));

  const uniqueNew: NewsItem[] = [];
  for (const item of validIncoming) {
    const normTitle = item.title.toLowerCase().trim();
    if (existingIds.has(item.id) || existingTitles.has(normTitle)) continue;
    existingIds.add(item.id);
    existingTitles.add(normTitle);
    uniqueNew.push(item);
  }

  if (uniqueNew.length > 0) {
    riverItems = [...uniqueNew, ...riverItems]
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
      .slice(0, MAX_RIVER_ITEMS);
    lastSyncTime = formatISTTimestamp(new Date());
    schedulePersistStore();
    broadcastNewDispatches(uniqueNew);
  } else {
    riverItems = riverItems
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
      .slice(0, MAX_RIVER_ITEMS);
  }

  return uniqueNew;
}

// Concurrency lock around full RSS sync so manual Sync & SWR checks share the in-flight sweep
let activeSyncPromise: Promise<number> | null = null;

async function executeGoogleAndFreeNewsSync(forceRefresh: boolean): Promise<number> {
  const nowMs = Date.now();
  if (forceRefresh) {
    feedMemoryCache.clear();
    riverItems = riverItems.filter((item) => isEnglishOnlyItem(item));
  }

  const fetchSingleFeed = async (feedConfig: FeedConfig): Promise<NewsItem[]> => {
    const ttlMs = getFeedCacheTtl(feedConfig.category);
    const cached = feedMemoryCache.get(feedConfig.id);
    if (!forceRefresh && cached && nowMs - cached.fetchedAt < ttlMs) {
      return cached.items.filter((item) => isEnglishOnlyItem(item));
    }

    const startTime = Date.now();
    let usedFailover = false;

    const tryParseDirectUrl = async (targetUrl: string): Promise<{ status: number; items: NewsItem[] }> => {
      const { xml, status } = await fetchXmlWithTimeout(targetUrl, FEED_TIMEOUT_MS);
      if (status >= 400) {
        return { status, items: [] };
      }
      const feed = await rssParser.parseString(xml);
      const items = parseRssItemsToNews(feed.items || [], feedConfig, Boolean(feedConfig.isGoogleNews));
      return { status, items };
    };

    try {
      let { status, items } = await tryParseDirectUrl(feedConfig.url);

      if (feedConfig.fallbackUrl && (status >= 400 || items.length === 0)) {
        try {
          const fallbackAttempt = await tryParseDirectUrl(feedConfig.fallbackUrl);
          if (fallbackAttempt.status < 400 && fallbackAttempt.items.length > 0) {
            status = fallbackAttempt.status;
            items = fallbackAttempt.items;
          }
        } catch {
          // Proceed to failover/error handling below
        }
      }

      if ((status === 403 || status === 429) && !feedConfig.isGoogleNews) {
        usedFailover = true;
        const failoverUrl = `https://news.google.com/rss/search?q=site:${encodeURIComponent(
          feedConfig.domain
        )}+when:3h&hl=en-IN&gl=IN&ceid=IN:en`;
        const failoverRes = await fetchXmlWithTimeout(failoverUrl, FEED_TIMEOUT_MS);
        if (failoverRes.status >= 400) {
          throw new Error(`HTTP ${status} (failover HTTP ${failoverRes.status})`);
        }
        const parsedFailover = await rssParser.parseString(failoverRes.xml);
        const failoverItems = parseRssItemsToNews(parsedFailover.items || [], feedConfig, true);
        feedMemoryCache.set(feedConfig.id, { fetchedAt: Date.now(), items: failoverItems });
        sourceHealthMap.set(feedConfig.id, {
          id: feedConfig.id,
          name: feedConfig.defaultSource,
          domain: feedConfig.domain,
          category: feedConfig.category,
          status: 'failover',
          itemCount: failoverItems.length,
          lastFetchedAt: formatISTTimestamp(new Date()),
          latencyMs: Date.now() - startTime,
          isGoogleNews: true,
        });
        return failoverItems;
      }

      if (status >= 400) {
        throw new Error(`HTTP ${status}`);
      }

      feedMemoryCache.set(feedConfig.id, { fetchedAt: Date.now(), items });
      sourceHealthMap.set(feedConfig.id, {
        id: feedConfig.id,
        name: feedConfig.defaultSource,
        domain: feedConfig.domain,
        category: feedConfig.category,
        status: 'live',
        itemCount: items.length,
        lastFetchedAt: formatISTTimestamp(new Date()),
        latencyMs: Date.now() - startTime,
        isGoogleNews: Boolean(feedConfig.isGoogleNews),
      });
      return items;
    } catch (err: any) {
      const msg = err?.message || 'Feed timeout or parse failure';
      if (!usedFailover && !feedConfig.isGoogleNews && /\b(403|429)\b/.test(msg)) {
        try {
          const failoverUrl = `https://news.google.com/rss/search?q=site:${encodeURIComponent(
            feedConfig.domain
          )}+when:3h&hl=en-IN&gl=IN&ceid=IN:en`;
          const failoverRes = await fetchXmlWithTimeout(failoverUrl, FEED_TIMEOUT_MS);
          if (failoverRes.status < 400) {
            const parsedFailover = await rssParser.parseString(failoverRes.xml);
            const items = parseRssItemsToNews(parsedFailover.items || [], feedConfig, true);
            feedMemoryCache.set(feedConfig.id, { fetchedAt: Date.now(), items });
            sourceHealthMap.set(feedConfig.id, {
              id: feedConfig.id,
              name: feedConfig.defaultSource,
              domain: feedConfig.domain,
              category: feedConfig.category,
              status: 'failover',
              itemCount: items.length,
              lastFetchedAt: formatISTTimestamp(new Date()),
              latencyMs: Date.now() - startTime,
              isGoogleNews: true,
            });
            return items;
          }
        } catch {
          // Proceed to error status below
        }
      }

      const safeCached = (cached?.items || []).filter((item) => isEnglishOnlyItem(item));
      sourceHealthMap.set(feedConfig.id, {
        id: feedConfig.id,
        name: feedConfig.defaultSource,
        domain: feedConfig.domain,
        category: feedConfig.category,
        status: 'error',
        itemCount: safeCached.length,
        lastFetchedAt: formatISTTimestamp(new Date()),
        latencyMs: Date.now() - startTime,
        error: msg.slice(0, 90),
        isGoogleNews: Boolean(feedConfig.isGoogleNews),
      });
      return safeCached;
    }
  };

  // Process feeds in fast concurrency batches of 30 (~4-5s total cold sweep across 89 feeds)
  const allFetchedItems: NewsItem[] = [];

  for (let i = 0; i < FREE_RSS_FEEDS.length; i += FEED_CHUNK_SIZE) {
    const chunk = FREE_RSS_FEEDS.slice(i, i + FEED_CHUNK_SIZE);
    const settled = await Promise.allSettled(chunk.map(fetchSingleFeed));
    const chunkItems: NewsItem[] = [];
    for (const res of settled) {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        chunkItems.push(...res.value);
      }
    }
    if (chunkItems.length > 0) {
      allFetchedItems.push(...chunkItems);
      chunkItems.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
      mergeIncomingItems(chunkItems, true);
    }
  }

  lastSyncCompletedMs = Date.now();
  if (allFetchedItems.length > 0) {
    lastSyncTime = formatISTTimestamp(new Date());
    schedulePersistStore();
  }

  return allFetchedItems.length;
}

export function fetchGoogleAndFreeNews(forceRefresh = false): Promise<number> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }
  activeSyncPromise = executeGoogleAndFreeNewsSync(forceRefresh).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

export async function getRiverPayload(sinceMs?: number) {
  const now = Date.now();

  if (!hasLiveRssLoaded) {
    // Cold boot: wait for initial sweep so client gets real live RSS dispatches immediately
    await fetchGoogleAndFreeNews(false).catch(() => {});
  } else if (now - lastSyncCompletedMs > STALE_TRIGGER_MS && !activeSyncPromise) {
    // Stale-while-revalidate: serve immediately and refresh in background (or wait on Vercel if stale > 3m)
    if (IS_VERCEL && now - lastSyncCompletedMs > 3 * 60 * 1000) {
      await fetchGoogleAndFreeNews(false).catch(() => {});
    } else {
      fetchGoogleAndFreeNews(false).catch(() => {});
    }
  }

  const englishItems = riverItems.filter((item) => isEnglishOnlyItem(item));
  const isDelta = typeof sinceMs === 'number' && Number.isFinite(sinceMs) && sinceMs > 0;
  const filteredItems = isDelta
    ? englishItems.filter((item) => {
        const pubMs = new Date(item.publishedAt).getTime();
        return !Number.isNaN(pubMs) && pubMs > sinceMs;
      })
    : englishItems;

  return {
    success: true,
    count: filteredItems.length,
    totalCount: englishItems.length,
    delta: isDelta,
    serverMode: IS_VERCEL ? ('serverless' as const) : ('persistent' as const),
    lastSyncTime,
    sourceHealth: Array.from(sourceHealthMap.values()),
    items: filteredItems,
  };
}

export function getSourceHealthPayload() {
  return {
    success: true,
    lastSyncTime,
    serverMode: IS_VERCEL ? ('serverless' as const) : ('persistent' as const),
    sources: Array.from(sourceHealthMap.values()),
  };
}

export async function handleGoogleNewsSearch(query: string, category?: string) {
  const q = String(query || '').trim().slice(0, 200);
  if (!q) {
    return { status: 400, body: { success: false, error: 'Search query is required.' } };
  }

  const targetUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
    q
  )}&hl=en-IN&gl=IN&ceid=IN:en`;
  const { xml, status } = await fetchXmlWithTimeout(targetUrl, FEED_TIMEOUT_MS);
  if (status >= 400) {
    return { status: 502, body: { success: false, error: `Google News returned HTTP ${status}` } };
  }

  const feed = await rssParser.parseString(xml);
  const defaultCat: NewsCategory =
    category && category !== 'all' ? (category as NewsCategory) : 'india';
  const parsedItems = parseRssItemsToNews(
    feed.items || [],
    { category: defaultCat, defaultSource: 'Google News', isGoogleNews: true },
    true
  );

  const uniqueNew = mergeIncomingItems(parsedItems, true);

  return {
    status: 200,
    body: {
      success: true,
      query: q,
      fetchedCount: parsedItems.length,
      addedCount: uniqueNew.length,
      items: riverItems.filter((item) => isEnglishOnlyItem(item)),
      lastSyncTime,
    },
  };
}

// --- LIVE MARKET TICKER (Yahoo Finance v8 with query1 -> query2 failover & last-known-good retention) ---
const MARKET_TICKER_SYMBOLS: { symbol: string; label: string }[] = [
  { symbol: '^NSEI', label: 'NIFTY 50' },
  { symbol: '^NSEBANK', label: 'BANK NIFTY' },
  { symbol: '^BSESN', label: 'SENSEX' },
  { symbol: '^INDIAVIX', label: 'INDIA VIX' },
  { symbol: 'INR=X', label: 'USD/INR' },
  { symbol: '^GSPC', label: 'S&P 500' },
  { symbol: '^IXIC', label: 'NASDAQ' },
  { symbol: 'BZ=F', label: 'BRENT' },
  { symbol: 'GC=F', label: 'GOLD' },
];

let marketTickerCache: { fetchedAt: number; updatedAt: string; quotes: MarketTickerItem[] } | null = null;
const lastGoodQuotes = new Map<string, MarketTickerItem>();
const MARKET_TICKER_TTL_MS = 60 * 1000;

async function fetchYahooQuoteFromHost(
  host: string,
  entry: { symbol: string; label: string }
): Promise<MarketTickerItem> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3800);
  try {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(entry.symbol)}?interval=1d&range=2d`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_HEADERS['User-Agent'],
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json: any = await res.json();
    const meta = json?.chart?.result?.[0]?.meta;
    const price = typeof meta?.regularMarketPrice === 'number' ? meta.regularMarketPrice : null;
    if (price === null) {
      throw new Error('Missing regularMarketPrice');
    }
    const prevClose =
      typeof meta?.chartPreviousClose === 'number'
        ? meta.chartPreviousClose
        : typeof meta?.previousClose === 'number'
        ? meta.previousClose
        : null;

    let change: number | null = null;
    let changePercent: number | null = null;
    if (prevClose !== null && prevClose !== 0) {
      change = price - prevClose;
      changePercent = (change / prevClose) * 100;
    }

    return {
      symbol: entry.symbol,
      label: entry.label,
      price,
      change,
      changePercent,
      currency: meta?.currency,
      marketState: meta?.marketState,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchLiveMarketTicker(
  force = false
): Promise<{ updatedAt: string; quotes: MarketTickerItem[] }> {
  if (!force && marketTickerCache && Date.now() - marketTickerCache.fetchedAt < MARKET_TICKER_TTL_MS) {
    return { updatedAt: marketTickerCache.updatedAt, quotes: marketTickerCache.quotes };
  }

  const fetchQuoteWithFailover = async (entry: { symbol: string; label: string }): Promise<MarketTickerItem> => {
    try {
      const q1 = await fetchYahooQuoteFromHost('query1.finance.yahoo.com', entry);
      lastGoodQuotes.set(entry.symbol, q1);
      return q1;
    } catch {
      try {
        const q2 = await fetchYahooQuoteFromHost('query2.finance.yahoo.com', entry);
        lastGoodQuotes.set(entry.symbol, q2);
        return q2;
      } catch {
        const cachedGood = lastGoodQuotes.get(entry.symbol);
        if (cachedGood) {
          return cachedGood;
        }
        return {
          symbol: entry.symbol,
          label: entry.label,
          price: null,
          change: null,
          changePercent: null,
          error: true,
        };
      }
    }
  };

  const settled = await Promise.allSettled(MARKET_TICKER_SYMBOLS.map(fetchQuoteWithFailover));
  const quotes: MarketTickerItem[] = settled.map((r, i) => {
    const sym = MARKET_TICKER_SYMBOLS[i];
    if (r.status === 'fulfilled') return r.value;
    const cachedGood = lastGoodQuotes.get(sym.symbol);
    if (cachedGood) return cachedGood;
    return {
      symbol: sym.symbol,
      label: sym.label,
      price: null,
      change: null,
      changePercent: null,
      error: true,
    };
  });

  const updatedAt = formatISTTimestamp(new Date());
  marketTickerCache = { fetchedAt: Date.now(), updatedAt, quotes };
  return { updatedAt, quotes };
}

export function getRiverCount(): number {
  return riverItems.length;
}

export function getLastSyncTime(): string | null {
  return lastSyncTime;
}

// Persistent Node server background timers (disabled on Vercel Serverless)
let backgroundLoopStarted = false;

export function startPersistentBackgroundLoops(): void {
  if (IS_VERCEL || backgroundLoopStarted) return;
  backgroundLoopStarted = true;

  fetchGoogleAndFreeNews(true).catch((e) => console.log('Initial RSS sync note:', e?.message || e));
  fetchLiveMarketTicker(true).catch(() => {});

  setInterval(() => {
    fetchGoogleAndFreeNews(false).catch((e) => console.log('Background RSS auto-sync note:', e?.message || e));
  }, BACKGROUND_SYNC_INTERVAL_MS);
}
