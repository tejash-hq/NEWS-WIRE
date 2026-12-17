import fs from 'fs';
import os from 'os';
import dns from 'dns/promises';
import net from 'net';
import crypto from 'crypto';
import path from 'path';
import type express from 'express';
import Parser from 'rss-parser';
import { INITIAL_NEWS_RIVER, isMockNewsItem } from '../src/data/mockNewsRiver.js';
import {
  NewsItem,
  NewsCategory,
  SourceHealthEntry,
  MarketTickerItem,
  CustomFeedDefinition,
} from '../src/types.js';
import {
  classifyStrictUrgency,
  normalizeCategory,
  NON_ENGLISH_SCRIPT_REGEX,
  isEnglishOnlyItem,
  getPublisherMeta,
} from '../src/lib/storyIntelligence.js';
import {
  extractDomainFromUrl,
  normalizeCustomFeedDefinition,
  MAX_CUSTOM_FEEDS,
} from '../src/lib/customFeeds.js';
import { getNewsOutletLogoUrl } from '../src/lib/imageUtils.js';
import { FREE_RSS_FEEDS, FeedConfig } from './feeds.js';

export const IS_VERCEL = Boolean(process.env.VERCEL);

// High-velocity wire capacity & tiered conditional polling
export const MAX_RIVER_ITEMS = 6000;
export const FAST_ITEMS_PER_FEED = 120;
export const GENERAL_ITEMS_PER_FEED = 120;
export const FEED_CHUNK_SIZE = 30;
export const FEED_TIMEOUT_MS = 3800;
const MAX_FEED_BYTES = 2 * 1024 * 1024; // 2 MB cap on fetched XML payloads
const FAST_TIER_TTL_MS = 45 * 1000;
const GENERAL_TIER_TTL_MS = 3 * 60 * 1000;
const BACKGROUND_SYNC_INTERVAL_MS = 45 * 1000;
const STALE_TRIGGER_MS = 45 * 1000;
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
const CUSTOM_FEEDS_FILE = path.resolve(CACHE_DIR, 'custom-feeds.json');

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
        .filter((item) => !isMockNewsItem(item.id) && isEnglishOnlyItem(item))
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
  const realItems = riverItems.filter((item) => !isMockNewsItem(item.id)).slice(0, MAX_RIVER_ITEMS);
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

// Tiered per-feed memory cache, Conditional HTTP 304 metadata & live Source Health registry
const feedMemoryCache = new Map<string, { fetchedAt: number; items: NewsItem[] }>();
const feedConditionalMeta = new Map<
  string,
  { etag?: string; lastModified?: string; avgLatencyMs?: number }
>();
export const sourceHealthMap = new Map<string, SourceHealthEntry>();
const BUILTIN_FEED_IDS = new Set<string>(FREE_RSS_FEEDS.map((cfg) => cfg.id));
const customFeedRegistry = new Map<string, CustomFeedDefinition>();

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
    isCustom: false,
  });
}

// --- SSRF Protection for User-Supplied Custom Feed URLs ---
function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);
  if (version === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (version === 6) {
    if (ip === '::1' || ip === '::' || ip === '0:0:0:0:0:0:0:1' || ip === '0:0:0:0:0:0:0:0') {
      return true;
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (
      ip.startsWith('fe80') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb')
    ) {
      return true;
    }
    if (ip.startsWith('::ffff:')) {
      const mappedV4 = ip.slice(7);
      if (net.isIP(mappedV4) === 4) {
        return isPrivateOrReservedIpv4(mappedV4);
      }
    }
    return false;
  }
  return true;
}

function isBlockedHostnameLiteral(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }
  if (net.isIP(host) !== 0) {
    return isPrivateOrReservedIp(host);
  }
  return false;
}

export type CustomFeedUrlValidationResult =
  | { valid: true; url: URL }
  | { valid: false; reason: string };

export async function validateCustomFeedUrl(rawUrl: string): Promise<CustomFeedUrlValidationResult> {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, reason: 'Feed URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only http:// and https:// feed URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Embedded URL credentials are not allowed.' };
  }

  const host = parsed.hostname;
  if (isBlockedHostnameLiteral(host)) {
    return { valid: false, reason: 'Localhost, private, or internal network URLs are blocked.' };
  }

  if (net.isIP(host) === 0) {
    try {
      const records = await dns.lookup(host, { all: true });
      if (!records || records.length === 0) {
        return { valid: false, reason: 'Could not resolve feed hostname.' };
      }
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) {
          return { valid: false, reason: 'Feed hostname resolves to a restricted network IP.' };
        }
      }
    } catch {
      return { valid: false, reason: 'DNS lookup failed for feed hostname.' };
    }
  }

  return { valid: true, url: parsed };
}

function toFeedConfig(def: CustomFeedDefinition): FeedConfig {
  return {
    id: `custom-${def.id}`,
    url: def.url,
    domain:
      def.mode === 'gnews_topic'
        ? 'news.google.com'
        : extractDomainFromUrl(def.url),
    category: def.category,
    subCategory: def.subCategory,
    defaultSource: def.name,
    isGoogleNews: def.mode === 'gnews_topic',
    timeoutMs: 5200,
    tier: 'fast',
    isCustom: true,
  };
}

function loadCustomFeedsFromDisk(): void {
  try {
    if (!fs.existsSync(CUSTOM_FEEDS_FILE)) return;
    const raw = fs.readFileSync(CUSTOM_FEEDS_FILE, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;

    for (const entry of parsed.slice(0, MAX_CUSTOM_FEEDS)) {
      const normalized = normalizeCustomFeedDefinition(entry);
      if (!normalized) continue;
      customFeedRegistry.set(normalized.id, normalized);
      if (normalized.enabled) {
        const cfg = toFeedConfig(normalized);
        sourceHealthMap.set(cfg.id, {
          id: cfg.id,
          name: cfg.defaultSource,
          domain: cfg.domain,
          category: cfg.category,
          status: 'pending',
          itemCount: 0,
          lastFetchedAt: null,
          isGoogleNews: Boolean(cfg.isGoogleNews),
          isCustom: true,
        });
      }
    }
  } catch {
    // ignore corrupt custom feed store
  }
}

loadCustomFeedsFromDisk();

function persistCustomFeedsNow(): void {
  try {
    if (!CUSTOM_FEEDS_FILE.startsWith(CACHE_DIR + path.sep)) return;
    const payload = Array.from(customFeedRegistry.values()).slice(0, MAX_CUSTOM_FEEDS);
    fs.promises
      .mkdir(CACHE_DIR, { recursive: true })
      .then(() => {
        const tmpFile = `${CUSTOM_FEEDS_FILE}.tmp`;
        return fs.promises
          .writeFile(tmpFile, JSON.stringify(payload), 'utf8')
          .then(() => fs.promises.rename(tmpFile, CUSTOM_FEEDS_FILE));
      })
      .catch(() => {});
  } catch {
    // ignore filesystem errors
  }
}

function getEnabledCustomFeedConfigs(): FeedConfig[] {
  return Array.from(customFeedRegistry.values())
    .filter((f) => f.enabled)
    .map(toFeedConfig);
}

function getFeedCacheTtl(category: NewsCategory, tier?: 'fast' | 'general'): number {
  if (tier === 'fast') return FAST_TIER_TTL_MS;
  if (tier === 'general') return GENERAL_TIER_TTL_MS;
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

interface FetchXmlResult {
  xml: string;
  status: number;
  etag?: string;
  lastModified?: string;
}

async function readResponseWithByteCap(response: Response): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.length > MAX_FEED_BYTES ? text.slice(0, MAX_FEED_BYTES) : text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let receivedBytes = 0;
  let result = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      receivedBytes += value.byteLength;
      if (receivedBytes > MAX_FEED_BYTES) {
        const allowed = value.subarray(
          0,
          Math.max(0, value.byteLength - (receivedBytes - MAX_FEED_BYTES))
        );
        result += decoder.decode(allowed, { stream: false });
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        break;
      }
      result += decoder.decode(value, { stream: true });
    }
  }
  result += decoder.decode();
  return result;
}

async function fetchXmlWithTimeout(
  url: string,
  timeoutMs = FEED_TIMEOUT_MS,
  options?: {
    ifNoneMatch?: string;
    ifModifiedSince?: string;
    validateCustomRedirect?: boolean;
  }
): Promise<FetchXmlResult> {
  const headers: Record<string, string> = { ...BROWSER_HEADERS };
  if (options?.ifNoneMatch) {
    headers['If-None-Match'] = options.ifNoneMatch;
  }
  if (options?.ifModifiedSince) {
    headers['If-Modified-Since'] = options.ifModifiedSince;
  }

  if (options?.validateCustomRedirect) {
    let currentUrl = url;
    for (let hop = 0; hop <= 4; hop++) {
      const check = await validateCustomFeedUrl(currentUrl);
      if (check.valid === false) {
        throw new Error(check.reason);
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(check.url.toString(), {
          headers,
          redirect: 'manual',
          signal: controller.signal,
        });
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location) {
            throw new Error('Redirect response missing Location header.');
          }
          currentUrl = new URL(location, check.url).toString();
          continue;
        }
        const etag = response.headers.get('etag') || undefined;
        const lastModified = response.headers.get('last-modified') || undefined;
        if (response.status === 304) {
          return { xml: '', status: 304, etag, lastModified };
        }
        const xml = await readResponseWithByteCap(response);
        return { xml, status: response.status, etag, lastModified };
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error('Too many redirects while fetching custom feed.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });
    const etag = response.headers.get('etag') || undefined;
    const lastModified = response.headers.get('last-modified') || undefined;
    if (response.status === 304) {
      return { xml: '', status: 304, etag, lastModified };
    }
    const xml = await readResponseWithByteCap(response);
    return { xml, status: response.status, etag, lastModified };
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

export function parseRssItemsToNews(
  rawItems: any[],
  feedConfig: {
    category: NewsCategory;
    subCategory?: string;
    defaultSource: string;
    isGoogleNews?: boolean;
    isCustom?: boolean;
  },
  isGoogleAggregated: boolean,
  maxItems?: number
): NewsItem[] {
  const items: NewsItem[] = [];
  const tierLimit =
    typeof maxItems === 'number' && maxItems > 0
      ? maxItems
      : FAST_TIER_CATEGORIES.has(feedConfig.category) || feedConfig.isCustom
      ? FAST_ITEMS_PER_FEED
      : GENERAL_ITEMS_PER_FEED;

  // Sort items newest-first BEFORE slicing so feeds not pre-sorted descending never drop latest breaking news
  const sortedRawItems = [...rawItems].sort((a, b) => {
    const ta = a?.pubDate || a?.isoDate ? new Date(a.pubDate || a.isoDate).getTime() : 0;
    const tb = b?.pubDate || b?.isoDate ? new Date(b.pubDate || b.isoDate).getTime() : 0;
    const validA = Number.isFinite(ta) ? ta : 0;
    const validB = Number.isFinite(tb) ? tb : 0;
    return validB - validA;
  });

  const nowMs = Date.now();
  const maxFutureMs = nowMs + 10 * 60 * 1000;

  for (const item of sortedRawItems.slice(0, tierLimit)) {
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

    const parsedPub =
      item.pubDate || item.isoDate ? new Date(item.pubDate || item.isoDate) : new Date(nowMs);
    const rawPubMs = parsedPub.getTime();
    // Clamp clock-skewed future timestamps (>10m ahead) so broken feeds cannot pin stale dispatches at the top
    const validPubDate =
      !Number.isFinite(rawPubMs) || Number.isNaN(rawPubMs)
        ? new Date(nowMs)
        : rawPubMs > maxFutureMs
        ? new Date(nowMs)
        : parsedPub;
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

export function mergeIncomingItems(incoming: NewsItem[], isRealRssBatch = true): NewsItem[] {
  const validIncoming = incoming.filter((item) => isEnglishOnlyItem(item));
  if (validIncoming.length === 0) return [];

  // Purge cold-boot fallback items immediately once real RSS dispatches arrive
  if (isRealRssBatch && !hasLiveRssLoaded) {
    riverItems = riverItems.filter((item) => !isMockNewsItem(item.id));
    hasLiveRssLoaded = true;
  }

  const normalizePair = (item: NewsItem): string => {
    const normTitle = item.title.toLowerCase().replace(/\s+/g, ' ').trim();
    const canonicalSource = getPublisherMeta(item.source).canonicalKey;
    return `${normTitle}::${canonicalSource}`;
  };

  const existingIds = new Set(riverItems.map((i) => i.id));
  const existingTitleSourcePairs = new Set(riverItems.map(normalizePair));

  const uniqueNew: NewsItem[] = [];
  for (const item of validIncoming) {
    const pairKey = normalizePair(item);
    if (existingIds.has(item.id) || existingTitleSourcePairs.has(pairKey)) continue;
    existingIds.add(item.id);
    existingTitleSourcePairs.add(pairKey);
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

function recordConditionalAndLatency(
  feedId: string,
  latencyMs: number,
  etag?: string,
  lastModified?: string
): void {
  const prev = feedConditionalMeta.get(feedId);
  const smoothedLatency =
    typeof prev?.avgLatencyMs === 'number'
      ? Math.round(prev.avgLatencyMs * 0.6 + latencyMs * 0.4)
      : latencyMs;
  feedConditionalMeta.set(feedId, {
    etag: etag ?? prev?.etag,
    lastModified: lastModified ?? prev?.lastModified,
    avgLatencyMs: smoothedLatency,
  });
}

async function fetchSingleFeedConfig(
  feedConfig: FeedConfig,
  forceRefresh: boolean,
  nowMs = Date.now()
): Promise<NewsItem[]> {
  const ttlMs = getFeedCacheTtl(feedConfig.category, feedConfig.tier);
  const cached = feedMemoryCache.get(feedConfig.id);
  if (!forceRefresh && cached && nowMs - cached.fetchedAt < ttlMs) {
    return cached.items.filter((item) => isEnglishOnlyItem(item));
  }

  const startTime = Date.now();
  const effectiveTimeout = feedConfig.timeoutMs || FEED_TIMEOUT_MS;
  const condMeta = feedConditionalMeta.get(feedConfig.id);
  let usedFailover = false;

  if (feedConfig.isCustom) {
    const check = await validateCustomFeedUrl(feedConfig.url);
    if (check.valid === false) {
      sourceHealthMap.set(feedConfig.id, {
        id: feedConfig.id,
        name: feedConfig.defaultSource,
        domain: feedConfig.domain,
        category: feedConfig.category,
        status: 'error',
        itemCount: 0,
        lastFetchedAt: formatISTTimestamp(new Date()),
        latencyMs: Date.now() - startTime,
        error: check.reason,
        isGoogleNews: Boolean(feedConfig.isGoogleNews),
        isCustom: true,
      });
      return [];
    }
  }

  const tryParseDirectUrl = async (
    targetUrl: string,
    allowConditional: boolean
  ): Promise<{
    status: number;
    items: NewsItem[];
    etag?: string;
    lastModified?: string;
    notModified?: boolean;
  }> => {
    const { xml, status, etag, lastModified } = await fetchXmlWithTimeout(
      targetUrl,
      effectiveTimeout,
      {
        ifNoneMatch: allowConditional ? condMeta?.etag : undefined,
        ifModifiedSince: allowConditional ? condMeta?.lastModified : undefined,
        validateCustomRedirect: Boolean(feedConfig.isCustom),
      }
    );

    if (status === 304 && cached) {
      return {
        status: 304,
        items: cached.items.filter((it) => isEnglishOnlyItem(it)),
        etag,
        lastModified,
        notModified: true,
      };
    }

    if (status >= 400) {
      return { status, items: [], etag, lastModified };
    }
    const feed = await rssParser.parseString(xml);
    const items = parseRssItemsToNews(
      feed.items || [],
      feedConfig,
      Boolean(feedConfig.isGoogleNews)
    );
    return { status, items, etag, lastModified };
  };

  try {
    const allowConditional = !forceRefresh && Boolean(cached);
    let result = await tryParseDirectUrl(feedConfig.url, allowConditional);

    if (feedConfig.fallbackUrl && !result.notModified && (result.status >= 400 || result.items.length === 0)) {
      try {
        const fallbackAttempt = await tryParseDirectUrl(feedConfig.fallbackUrl, false);
        if (fallbackAttempt.status < 400 && fallbackAttempt.items.length > 0) {
          result = fallbackAttempt;
        }
      } catch {
        // Proceed to failover/error handling below
      }
    }

    if (result.notModified && cached) {
      const latencyMs = Date.now() - startTime;
      const safeCached = result.items;
      feedMemoryCache.set(feedConfig.id, { fetchedAt: Date.now(), items: safeCached });
      recordConditionalAndLatency(feedConfig.id, latencyMs, result.etag, result.lastModified);
      sourceHealthMap.set(feedConfig.id, {
        id: feedConfig.id,
        name: feedConfig.defaultSource,
        domain: feedConfig.domain,
        category: feedConfig.category,
        status: 'live',
        itemCount: safeCached.length,
        lastFetchedAt: formatISTTimestamp(new Date()),
        latencyMs,
        isGoogleNews: Boolean(feedConfig.isGoogleNews),
        isCustom: Boolean(feedConfig.isCustom),
      });
      return safeCached;
    }

    if ((result.status === 403 || result.status === 429) && !feedConfig.isGoogleNews && !feedConfig.isCustom) {
      usedFailover = true;
      const failoverUrl = `https://news.google.com/rss/search?q=site:${encodeURIComponent(
        feedConfig.domain
      )}+when:3h&hl=en-IN&gl=IN&ceid=IN:en`;
      const failoverRes = await fetchXmlWithTimeout(failoverUrl, effectiveTimeout);
      if (failoverRes.status >= 400) {
        throw new Error(`HTTP ${result.status} (failover HTTP ${failoverRes.status})`);
      }
      const parsedFailover = await rssParser.parseString(failoverRes.xml);
      const failoverItems = parseRssItemsToNews(parsedFailover.items || [], feedConfig, true);
      const latencyMs = Date.now() - startTime;
      feedMemoryCache.set(feedConfig.id, { fetchedAt: Date.now(), items: failoverItems });
      recordConditionalAndLatency(feedConfig.id, latencyMs);
      sourceHealthMap.set(feedConfig.id, {
        id: feedConfig.id,
        name: feedConfig.defaultSource,
        domain: feedConfig.domain,
        category: feedConfig.category,
        status: 'failover',
        itemCount: failoverItems.length,
        lastFetchedAt: formatISTTimestamp(new Date()),
        latencyMs,
        isGoogleNews: true,
        isCustom: Boolean(feedConfig.isCustom),
      });
      return failoverItems;
    }

    if (result.status >= 400) {
      throw new Error(`HTTP ${result.status}`);
    }

    const latencyMs = Date.now() - startTime;
    feedMemoryCache.set(feedConfig.id, { fetchedAt: Date.now(), items: result.items });
    recordConditionalAndLatency(feedConfig.id, latencyMs, result.etag, result.lastModified);
    sourceHealthMap.set(feedConfig.id, {
      id: feedConfig.id,
      name: feedConfig.defaultSource,
      domain: feedConfig.domain,
      category: feedConfig.category,
      status: 'live',
      itemCount: result.items.length,
      lastFetchedAt: formatISTTimestamp(new Date()),
      latencyMs,
      isGoogleNews: Boolean(feedConfig.isGoogleNews),
      isCustom: Boolean(feedConfig.isCustom),
    });
    return result.items;
  } catch (err: any) {
    const msg = err?.message || 'Feed timeout or parse failure';
    if (!usedFailover && !feedConfig.isGoogleNews && !feedConfig.isCustom && /\b(403|429)\b/.test(msg)) {
      try {
        const failoverUrl = `https://news.google.com/rss/search?q=site:${encodeURIComponent(
          feedConfig.domain
        )}+when:3h&hl=en-IN&gl=IN&ceid=IN:en`;
        const failoverRes = await fetchXmlWithTimeout(failoverUrl, effectiveTimeout);
        if (failoverRes.status < 400) {
          const parsedFailover = await rssParser.parseString(failoverRes.xml);
          const items = parseRssItemsToNews(parsedFailover.items || [], feedConfig, true);
          const latencyMs = Date.now() - startTime;
          feedMemoryCache.set(feedConfig.id, { fetchedAt: Date.now(), items });
          recordConditionalAndLatency(feedConfig.id, latencyMs);
          sourceHealthMap.set(feedConfig.id, {
            id: feedConfig.id,
            name: feedConfig.defaultSource,
            domain: feedConfig.domain,
            category: feedConfig.category,
            status: 'failover',
            itemCount: items.length,
            lastFetchedAt: formatISTTimestamp(new Date()),
            latencyMs,
            isGoogleNews: true,
            isCustom: Boolean(feedConfig.isCustom),
          });
          return items;
        }
      } catch {
        // Proceed to error status below
      }
    }

    const safeCached = (cached?.items || []).filter((item) => isEnglishOnlyItem(item));
    const latencyMs = Date.now() - startTime;
    recordConditionalAndLatency(feedConfig.id, latencyMs);
    sourceHealthMap.set(feedConfig.id, {
      id: feedConfig.id,
      name: feedConfig.defaultSource,
      domain: feedConfig.domain,
      category: feedConfig.category,
      status: 'error',
      itemCount: safeCached.length,
      lastFetchedAt: formatISTTimestamp(new Date()),
      latencyMs,
      error: msg.slice(0, 90),
      isGoogleNews: Boolean(feedConfig.isGoogleNews),
      isCustom: Boolean(feedConfig.isCustom),
    });
    return safeCached;
  }
}

async function executeGoogleAndFreeNewsSync(forceRefresh: boolean): Promise<number> {
  const nowMs = Date.now();
  if (forceRefresh) {
    feedMemoryCache.clear();
    riverItems = riverItems.filter((item) => isEnglishOnlyItem(item));
  }

  // Merge built-in feeds + enabled custom user wires, ordered fastest-first so slow feeds never stall early chunks
  const allActiveFeeds = [...FREE_RSS_FEEDS, ...getEnabledCustomFeedConfigs()].sort((a, b) => {
    const la = feedConditionalMeta.get(a.id)?.avgLatencyMs ?? a.timeoutMs ?? FEED_TIMEOUT_MS;
    const lb = feedConditionalMeta.get(b.id)?.avgLatencyMs ?? b.timeoutMs ?? FEED_TIMEOUT_MS;
    return la - lb;
  });

  const allFetchedItems: NewsItem[] = [];

  for (let i = 0; i < allActiveFeeds.length; i += FEED_CHUNK_SIZE) {
    const chunk = allActiveFeeds.slice(i, i + FEED_CHUNK_SIZE);
    const settled = await Promise.allSettled(
      chunk.map((cfg) => fetchSingleFeedConfig(cfg, forceRefresh, nowMs))
    );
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
    true,
    FAST_ITEMS_PER_FEED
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

const VALID_PUBLIC_DOMAIN_REGEX =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export async function handlePublisherDeepPull(sourceNameRaw: unknown, domainRaw?: unknown) {
  const sourceName =
    typeof sourceNameRaw === 'string' ? sourceNameRaw.trim().slice(0, 80) : '';
  const cleanedDomainInput =
    typeof domainRaw === 'string'
      ? domainRaw
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//i, '')
          .replace(/\/.*$/, '')
          .replace(/^www\./i, '')
          .slice(0, 120)
      : '';

  if (cleanedDomainInput && !VALID_PUBLIC_DOMAIN_REGEX.test(cleanedDomainInput)) {
    return {
      status: 400,
      body: { success: false, error: 'Invalid publisher domain format.' },
    };
  }

  if (cleanedDomainInput) {
    const domainCheck = await validateCustomFeedUrl(`https://${cleanedDomainInput}`);
    if (domainCheck.valid === false) {
      return {
        status: 400,
        body: { success: false, error: domainCheck.reason },
      };
    }
  }

  if (!sourceName && !cleanedDomainInput) {
    return {
      status: 400,
      body: { success: false, error: 'sourceName or domain is required.' },
    };
  }

  const targetCanonical = sourceName ? getPublisherMeta(sourceName).canonicalKey : '';
  const targetLower = sourceName.toLowerCase();
  const allConfiguredFeeds = [...FREE_RSS_FEEDS, ...getEnabledCustomFeedConfigs()];

  const matchingFeeds = allConfiguredFeeds.filter((cfg) => {
    const cfgLower = cfg.defaultSource.toLowerCase();
    const cfgCanonical = getPublisherMeta(cfg.defaultSource).canonicalKey;
    const cfgDomain = cfg.domain.toLowerCase().replace(/^www\./i, '');
    if (targetLower && cfgLower === targetLower) return true;
    if (targetCanonical && cfgCanonical === targetCanonical) return true;
    if (cleanedDomainInput && cfgDomain === cleanedDomainInput) return true;
    return false;
  });

  let resolvedDomain =
    cleanedDomainInput && cleanedDomainInput !== 'news.google.com' && cleanedDomainInput !== 'custom-wire'
      ? cleanedDomainInput
      : '';

  if (!resolvedDomain) {
    const domainFeed = matchingFeeds.find(
      (f) => f.domain && f.domain !== 'news.google.com' && f.domain !== 'custom-wire'
    );
    if (domainFeed) {
      resolvedDomain = domainFeed.domain.toLowerCase().replace(/^www\./i, '');
    }
  }

  if (resolvedDomain && VALID_PUBLIC_DOMAIN_REGEX.test(resolvedDomain)) {
    const domainCheck = await validateCustomFeedUrl(`https://${resolvedDomain}`);
    if (domainCheck.valid === false) {
      resolvedDomain = '';
    }
  } else {
    resolvedDomain = '';
  }

  if (matchingFeeds.length === 0 && !resolvedDomain && !sourceName) {
    return {
      status: 404,
      body: { success: false, error: 'No matching feeds or domain found for publisher.' },
    };
  }

  const nowMs = Date.now();
  const inferredCategory: NewsCategory = matchingFeeds[0]?.category || 'india';
  const displaySourceName = sourceName || matchingFeeds[0]?.defaultSource || resolvedDomain;
  const tasks: Promise<NewsItem[]>[] = [];

  for (const cfg of matchingFeeds) {
    tasks.push(fetchSingleFeedConfig(cfg, true, nowMs).catch(() => []));
  }

  if (resolvedDomain) {
    const siteWindows: ('24h' | '3h')[] = ['24h', '3h'];
    for (const win of siteWindows) {
      const gUrl = `https://news.google.com/rss/search?q=site:${encodeURIComponent(
        resolvedDomain
      )}+when:${win}&hl=en-IN&gl=IN&ceid=IN:en`;
      tasks.push(
        (async () => {
          try {
            const { xml, status } = await fetchXmlWithTimeout(gUrl, 5500);
            if (status >= 400 || !xml) return [];
            const parsed = await rssParser.parseString(xml);
            return parseRssItemsToNews(
              parsed.items || [],
              {
                category: inferredCategory,
                defaultSource: displaySourceName,
                isGoogleNews: true,
              },
              true,
              100
            );
          } catch {
            return [];
          }
        })()
      );
    }
  } else if (sourceName) {
    const fallbackQueryUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
      `"${sourceName}" when:24h`
    )}&hl=en-IN&gl=IN&ceid=IN:en`;
    tasks.push(
      (async () => {
        try {
          const { xml, status } = await fetchXmlWithTimeout(fallbackQueryUrl, 5500);
          if (status >= 400 || !xml) return [];
          const parsed = await rssParser.parseString(xml);
          return parseRssItemsToNews(
            parsed.items || [],
            {
              category: inferredCategory,
              defaultSource: displaySourceName,
              isGoogleNews: true,
            },
            true,
            100
          );
        } catch {
          return [];
        }
      })()
    );
  }

  const settled = await Promise.allSettled(tasks);
  const pulledById = new Map<string, NewsItem>();
  for (const res of settled) {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      for (const item of res.value) {
        if (item && item.id && isEnglishOnlyItem(item)) {
          pulledById.set(item.id, item);
        }
      }
    }
  }

  const fetchedItems = Array.from(pulledById.values()).sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );
  const uniqueNew = mergeIncomingItems(fetchedItems, true);

  const matchesTargetPublisher = (item: NewsItem): boolean => {
    const lower = (item.source || '').trim().toLowerCase();
    const canonical = getPublisherMeta(item.source).canonicalKey;
    if (targetLower && lower === targetLower) return true;
    if (targetCanonical && canonical === targetCanonical) return true;
    if (resolvedDomain && item.url) {
      try {
        const host = new URL(item.url).hostname.replace(/^www\./i, '').toLowerCase();
        if (host === resolvedDomain || host.endsWith(`.${resolvedDomain}`)) return true;
      } catch {
        // ignore URL parse error
      }
    }
    return false;
  };

  const responseItemsMap = new Map<string, NewsItem>();
  for (const it of fetchedItems) {
    responseItemsMap.set(it.id, it);
  }
  for (const it of riverItems) {
    if (isEnglishOnlyItem(it) && matchesTargetPublisher(it)) {
      responseItemsMap.set(it.id, it);
    }
  }

  const sourceMatchedItems = Array.from(responseItemsMap.values()).sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );

  return {
    status: 200,
    body: {
      success: true,
      source: displaySourceName,
      resolvedDomain: resolvedDomain || null,
      fetchedCount: fetchedItems.length,
      addedCount: uniqueNew.length,
      totalForSource: sourceMatchedItems.length,
      items: sourceMatchedItems,
      sourceHealth: Array.from(sourceHealthMap.values()),
      lastSyncTime,
    },
  };
}

export async function validateSingleCustomFeed(rawFeed: unknown) {
  const normalized = normalizeCustomFeedDefinition(rawFeed);
  if (!normalized) {
    return {
      status: 400,
      body: {
        success: false,
        error: 'Valid wire name, feed mode, and URL or topic query are required.',
      },
    };
  }

  const validation = await validateCustomFeedUrl(normalized.url);
  if (validation.valid === false) {
    return {
      status: 400,
      body: {
        success: false,
        error: validation.reason,
      },
    };
  }

  const cfg = toFeedConfig({ ...normalized, enabled: true });
  const startTime = Date.now();
  try {
    const { xml, status, etag, lastModified } = await fetchXmlWithTimeout(
      validation.url.toString(),
      5800,
      { validateCustomRedirect: true }
    );
    if (status >= 400) {
      return {
        status: 422,
        body: {
          success: false,
          error: `Target feed returned HTTP ${status}. Check URL or try Google News Topic Wire mode.`,
        },
      };
    }

    const parsedFeed = await rssParser.parseString(xml);
    const parsedItems = parseRssItemsToNews(
      parsedFeed.items || [],
      cfg,
      Boolean(cfg.isGoogleNews),
      FAST_ITEMS_PER_FEED
    );

    const latencyMs = Date.now() - startTime;
    const verifiedDef: CustomFeedDefinition = {
      ...normalized,
      enabled: true,
      url: validation.url.toString(),
    };

    customFeedRegistry.set(verifiedDef.id, verifiedDef);
    persistCustomFeedsNow();

    feedMemoryCache.set(cfg.id, { fetchedAt: Date.now(), items: parsedItems });
    recordConditionalAndLatency(cfg.id, latencyMs, etag, lastModified);
    sourceHealthMap.set(cfg.id, {
      id: cfg.id,
      name: verifiedDef.name,
      domain: cfg.domain,
      category: verifiedDef.category,
      status: 'live',
      itemCount: parsedItems.length,
      lastFetchedAt: formatISTTimestamp(new Date()),
      latencyMs,
      isGoogleNews: Boolean(cfg.isGoogleNews),
      isCustom: true,
    });

    if (parsedItems.length > 0) {
      mergeIncomingItems(parsedItems, true);
    }

    return {
      status: 200,
      body: {
        success: true,
        feed: verifiedDef,
        itemCount: parsedItems.length,
        sampleTitle: parsedItems[0]?.title || null,
        resolvedSourceName: parsedItems[0]?.source || verifiedDef.name,
        items: parsedItems,
        sourceHealth: Array.from(sourceHealthMap.values()),
        lastSyncTime,
      },
    };
  } catch (err: any) {
    return {
      status: 422,
      body: {
        success: false,
        error: err?.message || 'Unable to parse valid RSS or Atom items from target URL.',
      },
    };
  }
}

export async function syncCustomFeeds(rawFeeds: unknown, forceRefresh = false) {
  if (!Array.isArray(rawFeeds)) {
    return {
      status: 400,
      body: { success: false, error: 'Expected feeds array.' },
    };
  }

  const normalizedList = rawFeeds
    .slice(0, MAX_CUSTOM_FEEDS)
    .map(normalizeCustomFeedDefinition)
    .filter((f): f is CustomFeedDefinition => Boolean(f));

  const nextIds = new Set(normalizedList.map((f) => f.id));

  // Prune removed or disabled custom feeds from registry, caches, and sourceHealthMap
  for (const existingId of Array.from(customFeedRegistry.keys())) {
    if (!nextIds.has(existingId)) {
      customFeedRegistry.delete(existingId);
      const cfgId = `custom-${existingId}`;
      if (!BUILTIN_FEED_IDS.has(cfgId)) {
        feedMemoryCache.delete(cfgId);
        feedConditionalMeta.delete(cfgId);
        sourceHealthMap.delete(cfgId);
      }
    }
  }

  for (const def of normalizedList) {
    customFeedRegistry.set(def.id, def);
    const cfgId = `custom-${def.id}`;
    if (!def.enabled && !BUILTIN_FEED_IDS.has(cfgId)) {
      feedMemoryCache.delete(cfgId);
      sourceHealthMap.delete(cfgId);
    }
  }
  persistCustomFeedsNow();

  const enabledConfigs = normalizedList.filter((f) => f.enabled).map(toFeedConfig);
  const nowMs = Date.now();
  const fetchedItems: NewsItem[] = [];

  if (enabledConfigs.length > 0) {
    const settled = await Promise.allSettled(
      enabledConfigs.map((cfg) => fetchSingleFeedConfig(cfg, forceRefresh, nowMs))
    );
    for (const res of settled) {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        fetchedItems.push(...res.value);
      }
    }
  }

  fetchedItems.sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );
  const uniqueNew = mergeIncomingItems(fetchedItems, true);

  return {
    status: 200,
    body: {
      success: true,
      fetchedCount: fetchedItems.length,
      addedCount: uniqueNew.length,
      items: riverItems.filter((item) => isEnglishOnlyItem(item)),
      sourceHealth: Array.from(sourceHealthMap.values()),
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
