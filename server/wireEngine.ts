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
  NON_ENGLISH_SCRIPT_REGEX,
  isEnglishOnlyItem,
  isValidEditorialNewsItem,
  getPublisherMeta,
  extractSignalTags,
  extractMacroFigures,
} from '../src/lib/storyIntelligence.js';
import { classifyStoryCategory } from '../src/lib/categoryClassifier.js';
import {
  extractDomainFromUrl,
  normalizeCustomFeedDefinition,
  MAX_CUSTOM_FEEDS,
} from '../src/lib/customFeeds.js';
import { FREE_RSS_FEEDS, FeedConfig } from './feeds.js';

export const IS_VERCEL = Boolean(process.env.VERCEL);

// High-velocity wire capacity & tiered conditional polling
export const MAX_RIVER_ITEMS = 8000;
export const FAST_ITEMS_PER_FEED = 150;
export const GENERAL_ITEMS_PER_FEED = 150;
export const FEED_CHUNK_SIZE = 48;
const INITIAL_SNAPSHOT_CAP = 1800;
export const FEED_TIMEOUT_MS = 3800;
const MAX_FEED_BYTES = 2 * 1024 * 1024; // 2 MB cap on fetched XML payloads
const HOT_RING_TTL_MS = 11 * 1000;
const FAST_TIER_TTL_MS = 22 * 1000;
const GENERAL_TIER_TTL_MS = 75 * 1000;
const BACKGROUND_SYNC_INTERVAL_MS = 15 * 1000;
const STALE_TRIGGER_MS = 15 * 1000;
const FULL_SELF_HEAL_INTERVAL_MS = 30 * 1000;
const PERSIST_DEBOUNCE_MS = 12 * 1000;

const HOT_RING_FEED_IDS = new Set<string>([
  'firehose-india-mkts-1h',
  'firehose-india-corp-1h',
  'firehose-global-mkts-1h',
  'firehose-india-breaking-1h',
  'firehose-tn-south-2h',
  'firehose-world-breaking-1h',
  'firehose-tech-ai-2h',
  'nse-bse-wire',
  'gnews-india-markets',
  'gnews-india',
  'mc-latest',
  'mc-buzzing',
  'livemint-markets',
  'cnbctv18-market',
  'et-markets-top',
  'bloomberg-markets',
  'reuters-business',
  'rbi-official',
  'rbi-notifications',
  'sebi-official',
  'fed-press',
]);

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
      ['dc:date', 'dcDate'],
      ['atom:updated', 'atomUpdated'],
      ['published', 'atomPublished'],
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
let hasGeneralTierLoaded = false;
let lastSyncTime: string | null = null;
let lastSyncCompletedMs = 0;

// Preserved publish timestamps for undated RSS items & per-batch telemetry tracking
const knownItemPublishedAt = new Map<string, string>();
const undatedNewsItems = new WeakSet<NewsItem>();
const batchDuplicateRatioPct = new WeakMap<NewsItem[], number>();

// Monotonic server receipt watermark (zero wire bloat per item)
const itemIngestedAtMs = new WeakMap<NewsItem, number>();
let latestServerCursorMs = Date.now();
const SERVER_BOOT_ID = Date.now().toString(36);

interface DiskWireStore {
  savedAt: string;
  lastSyncTime: string | null;
  riverItems: NewsItem[];
  sourceHealth?: SourceHealthEntry[];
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
        .filter((item) => !isMockNewsItem(item.id) && isValidEditorialNewsItem(item))
        .map((item) => {
          const classified = classifyStoryCategory({
            title: item.title,
            summary: item.summary,
            defaultCat: item.category,
            source: item.source,
            subCategory: item.subCategory,
            location: item.location,
            isLockedFeed: !item.isGoogleNews,
          });
          if (item.publishedAt) {
            knownItemPublishedAt.set(item.id, item.publishedAt);
          }
          const baseItem: NewsItem = item.imageUrl?.startsWith('data:image/svg+xml')
            ? (() => {
                const { imageUrl: _img, ...rest } = item;
                return rest;
              })()
            : item;
          return {
            ...baseItem,
            category: classified.category,
            subCategory: classified.subCategory ?? item.subCategory,
            url: sanitizeArticleUrl(item.url),
          };
        })
        .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
        .slice(0, MAX_RIVER_ITEMS);

      if (loadedLive.length > 0) {
        const fallbackIngestMs = Date.now();
        for (const loadedItem of loadedLive) {
          itemIngestedAtMs.set(
            loadedItem,
            new Date(loadedItem.publishedAt).getTime() || fallbackIngestMs
          );
        }
        riverItems = loadedLive;
        hasLiveRssLoaded = true;
        if (
          loadedLive.some(
            (it) =>
              it.category === 'tech' ||
              it.category === 'science' ||
              it.category === 'sports' ||
              it.category === 'entertainment'
          )
        ) {
          hasGeneralTierLoaded = true;
        }
      }
    }

    if (typeof parsed.lastSyncTime === 'string' && parsed.lastSyncTime.trim()) {
      lastSyncTime = parsed.lastSyncTime;
    }

    if (Array.isArray(parsed.sourceHealth) && parsed.sourceHealth.length > 0) {
      for (const entry of parsed.sourceHealth) {
        if (
          !entry ||
          typeof entry !== 'object' ||
          typeof entry.id !== 'string' ||
          typeof entry.status !== 'string' ||
          !sourceHealthMap.has(entry.id)
        ) {
          continue;
        }
        const base = sourceHealthMap.get(entry.id)!;
        const safeItemCount =
          typeof entry.itemCount === 'number' &&
          Number.isFinite(entry.itemCount) &&
          entry.itemCount >= 0
            ? Math.floor(entry.itemCount)
            : base.itemCount;
        sourceHealthMap.set(entry.id, {
          ...base,
          ...entry,
          name: base.name,
          domain: base.domain,
          category: base.category,
          isCustom: base.isCustom,
          itemCount: safeItemCount,
        });
      }
    }
  } catch {
    // Ignore disk cache read errors on cold/serverless starts
  }
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let activePersistPromise: Promise<void> | null = null;

async function persistStoreNow(): Promise<void> {
  const realItems = riverItems.filter((item) => !isMockNewsItem(item.id)).slice(0, MAX_RIVER_ITEMS);
  if (realItems.length === 0) return;

  const payload: DiskWireStore = {
    savedAt: new Date().toISOString(),
    lastSyncTime,
    riverItems: realItems,
    sourceHealth: Array.from(sourceHealthMap.values()),
  };

  if (!CACHE_FILE.startsWith(CACHE_DIR + path.sep)) return;

  const tmpFile = `${CACHE_FILE}.${process.pid}.${Date.now()}.tmp`;
  const writeTask = (async () => {
    try {
      await fs.promises.mkdir(CACHE_DIR, { recursive: true });
      await fs.promises.writeFile(tmpFile, JSON.stringify(payload), 'utf8');
      await fs.promises.rename(tmpFile, CACHE_FILE);
    } catch {
      await fs.promises.unlink(tmpFile).catch(() => {});
    }
  })();

  activePersistPromise = writeTask;
  try {
    await writeTask;
  } finally {
    if (activePersistPromise === writeTask) {
      activePersistPromise = null;
    }
  }
}

export async function flushPendingPersistence(): Promise<void> {
  const pending = activePersistPromise;
  if (!pending) return;

  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutGuard = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, 450);
  });
  try {
    await Promise.race([pending, timeoutGuard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function schedulePersistStore(): void {
  if (IS_VERCEL) {
    // Serverless invocations may freeze immediately after response; write asynchronously without timer delay
    void persistStoreNow();
    return;
  }
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistStoreNow();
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

export type WireNewsItem = Omit<NewsItem, 'fullContent'> & { fullContent?: string };

/**
 * Zero-data-loss wire deduplication: omits fullContent over HTTP/SSE when it is
 * identical to summary; client mergeRiverDispatches restores it immediately.
 */
export function compactItemsForWire(items: NewsItem[]): WireNewsItem[] {
  return items.map((item) => {
    const stripFull = item.fullContent === item.summary;
    const stripSvg = Boolean(item.imageUrl?.startsWith('data:image/svg+xml'));
    if (stripFull || stripSvg) {
      const { fullContent: _fc, imageUrl: _img, ...rest } = item;
      const compacted: WireNewsItem = stripFull ? rest : { ...rest, fullContent: item.fullContent };
      if (!stripSvg && item.imageUrl !== undefined) {
        compacted.imageUrl = item.imageUrl;
      }
      return compacted;
    }
    return item;
  });
}

const SSE_BATCH_COALESCE_MS = 150;
let pendingSseItems: NewsItem[] = [];
let sseFlushTimer: ReturnType<typeof setTimeout> | null = null;

function flushSseBroadcastBatch(): void {
  sseFlushTimer = null;
  if (IS_VERCEL || pendingSseItems.length === 0 || sseClients.size === 0) {
    pendingSseItems = [];
    return;
  }

  const dedupedById = new Map<string, NewsItem>();
  for (const item of pendingSseItems) {
    if (item?.id) dedupedById.set(item.id, item);
  }
  pendingSseItems = [];

  const batch = Array.from(dedupedById.values());
  if (batch.length === 0) return;

  const payload = JSON.stringify({
    items: compactItemsForWire(batch),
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

function broadcastNewDispatches(newItems: NewsItem[]): void {
  if (IS_VERCEL || newItems.length === 0 || sseClients.size === 0) return;
  pendingSseItems.push(...newItems);
  if (!sseFlushTimer) {
    sseFlushTimer = setTimeout(flushSseBroadcastBatch, SSE_BATCH_COALESCE_MS);
  }
}

// Tiered per-feed memory cache, Conditional HTTP 304 metadata & live Source Health registry
const feedMemoryCache = new Map<string, { fetchedAt: number; items: NewsItem[] }>();
const feedConditionalMeta = new Map<
  string,
  {
    etag?: string;
    lastModified?: string;
    avgLatencyMs?: number;
    consecutiveErrors?: number;
    backoffUntilMs?: number;
    hotBoostUntilMs?: number;
  }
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

// Execute disk hydration ONLY after sourceHealthMap, BUILTIN_FEED_IDS, customFeedRegistry, and custom feeds are initialized
loadDiskStore();

// Only fall back to INITIAL_NEWS_RIVER if disk cache is empty and zero live RSS items have loaded yet
if (riverItems.length === 0) {
  riverItems = INITIAL_NEWS_RIVER.map((item) => {
    const classified = classifyStoryCategory({
      title: item.title,
      summary: item.summary,
      defaultCat: item.category,
      source: item.source,
      subCategory: item.subCategory,
      location: item.location,
    });
    return {
      ...item,
      category: classified.category,
      subCategory: classified.subCategory ?? item.subCategory,
    };
  });
}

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

function getFeedCacheTtl(
  category: NewsCategory,
  tier?: 'fast' | 'general',
  feedId?: string
): number {
  if (feedId) {
    if (HOT_RING_FEED_IDS.has(feedId)) return HOT_RING_TTL_MS;
    const hotBoostUntilMs = feedConditionalMeta.get(feedId)?.hotBoostUntilMs;
    if (hotBoostUntilMs && hotBoostUntilMs > Date.now()) return HOT_RING_TTL_MS;
  }
  if (tier === 'fast') return FAST_TIER_TTL_MS;
  if (tier === 'general') return GENERAL_TIER_TTL_MS;
  return FAST_TIER_CATEGORIES.has(category) ? FAST_TIER_TTL_MS : GENERAL_TIER_TTL_MS;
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
  if (!options?.ifNoneMatch && !options?.ifModifiedSince) {
    headers['Cache-Control'] = 'no-cache, max-age=0';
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

const RAW_URL_SOURCE_REGEX = /^https?:\/\//i;
const BARE_DOMAIN_SOURCE_REGEX = /^[a-z0-9.-]+\.[a-z]{2,6}(?:\/.*)?$/i;

function normalizeRawDomainSource(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/.*$/, '')
    .trim();
}

function extractRssSourceName(
  rawItem: any,
  fallbackSource: string
): { sourceName: string; cleanTitle: string; isRawUrlSource: boolean } {
  let cleanTitle = cleanText(rawItem.title || '');
  let sourceName = fallbackSource;
  let isRawUrlSource = false;

  const rssSource = rawItem.rssSource ?? rawItem.source;
  if (typeof rssSource === 'string' && rssSource.trim()) {
    sourceName = cleanText(rssSource);
    if (RAW_URL_SOURCE_REGEX.test(sourceName)) {
      isRawUrlSource = true;
    }
  } else if (rssSource && typeof rssSource === 'object') {
    const extracted = rssSource._ || rssSource['#text'] || rssSource.title || '';
    if (typeof extracted === 'string' && extracted.trim()) {
      sourceName = cleanText(extracted);
      if (RAW_URL_SOURCE_REGEX.test(sourceName)) {
        isRawUrlSource = true;
      }
    }
  }

  const dashIdx = cleanTitle.lastIndexOf(' - ');
  if (dashIdx > 12) {
    const possiblePub = cleanTitle.slice(dashIdx + 3).trim();
    if (possiblePub.length >= 2 && possiblePub.length <= 60) {
      if (!sourceName || sourceName === fallbackSource || sourceName.toLowerCase().startsWith('google news')) {
        sourceName = possiblePub;
        if (RAW_URL_SOURCE_REGEX.test(sourceName)) {
          isRawUrlSource = true;
        }
      }
      cleanTitle = cleanTitle.slice(0, dashIdx).trim();
    }
  }

  let resolvedSource = sourceName || fallbackSource;
  if (RAW_URL_SOURCE_REGEX.test(resolvedSource)) {
    isRawUrlSource = true;
    resolvedSource = normalizeRawDomainSource(resolvedSource) || fallbackSource;
  } else if (BARE_DOMAIN_SOURCE_REGEX.test(resolvedSource)) {
    resolvedSource = normalizeRawDomainSource(resolvedSource) || fallbackSource;
  }

  const pipeIdx = cleanTitle.lastIndexOf(' | ');
  if (pipeIdx > 12) {
    const possiblePipePub = cleanTitle.slice(pipeIdx + 3).trim();
    const isPortalSectionSuffix =
      /(?:\(HT Tech\)|\(HT Lifestyle\)|News|LiveMint|India Today|Times of India)$/i.test(
        possiblePipePub
      );
    const maxPipeLen = isPortalSectionSuffix ? 55 : 45;
    if (possiblePipePub.length >= 2 && possiblePipePub.length <= maxPipeLen) {
      const pubLower = possiblePipePub.toLowerCase();
      const srcLower = resolvedSource.toLowerCase();
      const fbLower = fallbackSource.toLowerCase();
      if (
        isPortalSectionSuffix ||
        pubLower === srcLower ||
        pubLower === fbLower ||
        srcLower.startsWith(pubLower) ||
        pubLower.startsWith(srcLower) ||
        fbLower.startsWith(pubLower)
      ) {
        cleanTitle = cleanTitle.slice(0, pipeIdx).trim();
      }
    }
  }

  return { sourceName: resolvedSource, cleanTitle, isRawUrlSource };
}

function getRawRssItemTimestampMs(rawItem: any): number | null {
  const rawDate =
    rawItem?.pubDate ||
    rawItem?.isoDate ||
    rawItem?.dcDate ||
    rawItem?.atomPublished ||
    rawItem?.atomUpdated;
  if (!rawDate) return null;
  const ms = new Date(rawDate).getTime();
  return Number.isFinite(ms) && !Number.isNaN(ms) && ms > 0 ? ms : null;
}

export function parseRssItemsToNews(
  rawItems: any[],
  feedConfig: {
    id?: string;
    category: NewsCategory;
    subCategory?: string;
    defaultSource: string;
    isGoogleNews?: boolean;
    isCustom?: boolean;
    isFailover?: boolean;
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

  // Sort items newest-first BEFORE slicing so poorly ordered XML feeds never drop latest breaking news
  const sortedRawItems = [...rawItems].sort((a, b) => {
    const validA = getRawRssItemTimestampMs(a) ?? 0;
    const validB = getRawRssItemTimestampMs(b) ?? 0;
    return validB - validA;
  });

  const nowMs = Date.now();
  const maxFutureMs = nowMs + 10 * 60 * 1000;
  let undatedFallbackIndex = 0;
  let duplicateCandidates = 0;
  let processedCandidates = 0;
  const seenBatchIds = new Set<string>();

  for (const item of sortedRawItems.slice(0, tierLimit)) {
    if (!item.title) continue;
    if (NON_ENGLISH_SCRIPT_REGEX.test(String(item.title))) continue;

    let { sourceName, cleanTitle, isRawUrlSource } = extractRssSourceName(
      item,
      feedConfig.defaultSource
    );
    // Authentic Google News publishers provide a registered publication name, never a raw http(s) URL
    if ((isGoogleAggregated || feedConfig.isGoogleNews) && isRawUrlSource) {
      continue;
    }
    let titleWordCount = cleanTitle ? cleanTitle.trim().split(/\s+/).filter(Boolean).length : 0;

    // Enrich statutory central-bank/regulator short titles (e.g. circular code only) from description
    if (
      titleWordCount > 0 &&
      titleWordCount < 4 &&
      (feedConfig.id === 'rbi-official' ||
        feedConfig.id === 'rbi-notifications' ||
        feedConfig.id === 'sebi-official')
    ) {
      const descCandidate = cleanText(String(item.contentSnippet || item.summary || item.content || ''));
      if (descCandidate) {
        const clauseBreak = descCandidate.search(/[.\n;]/);
        const rawClause = (clauseBreak > 12 ? descCandidate.slice(0, clauseBreak) : descCandidate).trim();
        const firstClause =
          rawClause.length > 130 ? `${rawClause.slice(0, 127).trimEnd()}…` : rawClause;
        if (firstClause && firstClause.toLowerCase() !== cleanTitle.toLowerCase()) {
          cleanTitle = `${cleanTitle}: ${firstClause}`;
          titleWordCount = cleanTitle.trim().split(/\s+/).filter(Boolean).length;
        }
      }
    }

    if (
      !cleanTitle ||
      titleWordCount < 4 ||
      !isValidEditorialNewsItem({ title: cleanTitle, summary: '', source: sourceName })
    ) {
      continue;
    }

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

    if (
      !isValidEditorialNewsItem({
        title: cleanTitle,
        summary: summaryText,
        fullContent: fullContentText,
        source: sourceName,
      })
    ) {
      continue;
    }

    // Deterministic SHA-256 RSS ID (stable across restarts, bookmarks, and re-syncs)
    const normalizedCleanTitle = cleanTitle.toLowerCase().replace(/\s+/g, ' ').trim();
    const canonicalSource = sourceName.toLowerCase().replace(/\s+/g, ' ').trim();
    const hash = crypto
      .createHash('sha256')
      .update(`${normalizedCleanTitle}::${canonicalSource}`)
      .digest('hex');
    const itemId = `rss-${hash.slice(0, 20)}`;

    processedCandidates++;
    if (seenBatchIds.has(itemId) || knownItemPublishedAt.has(itemId)) {
      duplicateCandidates++;
    }
    seenBatchIds.add(itemId);

    const parsedRawMs = getRawRssItemTimestampMs(item);
    let validPubDate: Date;
    let isUndated = false;

    if (parsedRawMs === null) {
      isUndated = true;
      const preservedIso = knownItemPublishedAt.get(itemId);
      if (preservedIso) {
        const preservedDate = new Date(preservedIso);
        validPubDate = Number.isNaN(preservedDate.getTime())
          ? new Date(nowMs - (6 * 60 + undatedFallbackIndex * 15) * 60 * 1000)
          : preservedDate;
      } else {
        // Stagger undated RSS items safely in the past so static XML feeds never spoof "just published"
        validPubDate = new Date(nowMs - (6 * 60 + undatedFallbackIndex * 15) * 60 * 1000);
        undatedFallbackIndex++;
      }
    } else if (parsedRawMs > maxFutureMs) {
      // Clamp clock-skewed future timestamps (>10m ahead) so broken feeds cannot pin stale dispatches at top
      validPubDate = new Date(nowMs);
    } else {
      validPubDate = new Date(parsedRawMs);
    }

    const timestamp = formatISTTimestamp(validPubDate);
    const cleanUrl = sanitizeArticleUrl(item.link);
    const isFailoverOrAggregated = Boolean(
      isGoogleAggregated || feedConfig.isGoogleNews || feedConfig.isFailover
    );
    const classified = classifyStoryCategory({
      title: cleanTitle,
      summary: summaryText,
      defaultCat: feedConfig.category,
      feedId: feedConfig.id,
      source: sourceName,
      subCategory: feedConfig.subCategory,
      isLockedFeed: !isFailoverOrAggregated,
    });
    const realCategory = classified.category;
    const resolvedSubCategory = classified.subCategory;
    const strictUrgency = classifyStrictUrgency(cleanTitle, summaryText, realCategory);

    const resolvedSummary = summaryText || cleanTitle;
    const builtItem: NewsItem = {
      id: itemId,
      timestamp,
      publishedAt: validPubDate.toISOString(),
      title: cleanTitle,
      summary: resolvedSummary,
      fullContent: fullContentText || resolvedSummary,
      category: realCategory,
      subCategory: resolvedSubCategory,
      source: sourceName,
      url: cleanUrl,
      urgency: strictUrgency,
      readTime: fullContentText.length > 900 ? '3 min read' : '2 min read',
      keyTakeaways: [
        cleanTitle,
        `Published at ${timestamp}`,
        `Category: ${realCategory.toUpperCase()}`,
      ],
      tags: [
        realCategory,
        ...(resolvedSubCategory ? [resolvedSubCategory] : []),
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
      signalTags: extractSignalTags(cleanTitle, resolvedSummary),
      extractedFigures: extractMacroFigures(cleanTitle, resolvedSummary),
    };

    if (isUndated) {
      undatedNewsItems.add(builtItem);
    }
    items.push(builtItem);
  }

  batchDuplicateRatioPct.set(
    items,
    processedCandidates > 0 ? Math.round((duplicateCandidates / processedCandidates) * 100) : 0
  );

  return items;
}

export function mergeIncomingItems(incoming: NewsItem[], isRealRssBatch = true): NewsItem[] {
  const validIncoming = incoming.filter((item) => isValidEditorialNewsItem(item));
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
    if (!knownItemPublishedAt.has(item.id) && item.publishedAt) {
      knownItemPublishedAt.set(item.id, item.publishedAt);
    }
    const pairKey = normalizePair(item);
    if (existingIds.has(item.id) || existingTitleSourcePairs.has(pairKey)) continue;
    existingIds.add(item.id);
    existingTitleSourcePairs.add(pairKey);
    uniqueNew.push(item);
  }

  if (uniqueNew.length > 0) {
    const receiptMs = Math.max(Date.now(), latestServerCursorMs + 1);
    latestServerCursorMs = receiptMs;
    for (const item of uniqueNew) {
      itemIngestedAtMs.set(item, receiptMs);
    }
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
// Lightweight concurrency lock for single-wave fast-tier wake blitz sweeps
let activeBlitzPromise: Promise<number> | null = null;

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
    ...prev,
    etag: etag ?? prev?.etag,
    lastModified: lastModified ?? prev?.lastModified,
    avgLatencyMs: smoothedLatency,
  });
}

function hasBreakingOrRecentItem(items: NewsItem[], nowMs: number): boolean {
  const recentCutoffMs = nowMs - 15 * 60 * 1000;
  const maxValidFutureMs = nowMs + 10 * 60 * 1000;
  for (const item of items) {
    if (item.urgency === 'flash') return true;
    if (undatedNewsItems.has(item)) continue;
    const pubMs = new Date(item.publishedAt).getTime();
    if (!Number.isNaN(pubMs) && pubMs >= recentCutoffMs && pubMs <= maxValidFutureMs) {
      return true;
    }
  }
  return false;
}

function recordFeedSuccessMeta(feedId: string, items: NewsItem[], nowMs: number): void {
  const prev = feedConditionalMeta.get(feedId);
  const shouldBoost = hasBreakingOrRecentItem(items, nowMs);
  feedConditionalMeta.set(feedId, {
    ...prev,
    consecutiveErrors: 0,
    backoffUntilMs: 0,
    hotBoostUntilMs: shouldBoost ? nowMs + 10 * 60 * 1000 : prev?.hotBoostUntilMs,
  });
}

function recordFeedErrorMeta(feedId: string, forceRefresh: boolean, nowMs: number): void {
  const prev = feedConditionalMeta.get(feedId);
  const consecutiveErrors = (prev?.consecutiveErrors || 0) + 1;
  const backoffUntilMs =
    consecutiveErrors >= 2 && !forceRefresh
      ? nowMs + Math.min(180_000, 20_000 * Math.pow(2, consecutiveErrors - 2))
      : prev?.backoffUntilMs;
  feedConditionalMeta.set(feedId, {
    ...prev,
    consecutiveErrors,
    backoffUntilMs,
  });
}

interface FeedFreshnessTelemetry {
  newestPublishedAt: string | null;
  newestAgeMinutes: number | null;
  freshnessTier: NonNullable<SourceHealthEntry['freshnessTier']>;
  isStaleOrEmpty: boolean;
  duplicateRatioPct: number;
}

function computeFeedFreshnessTelemetry(
  items: NewsItem[],
  feedConfig: Pick<FeedConfig, 'category' | 'tier'>,
  nowMs = Date.now(),
  overrideDuplicatePct?: number
): FeedFreshnessTelemetry {
  const duplicateRatioPct =
    typeof overrideDuplicatePct === 'number'
      ? overrideDuplicatePct
      : batchDuplicateRatioPct.get(items) ?? 0;

  if (!items || items.length === 0) {
    return {
      newestPublishedAt: null,
      newestAgeMinutes: null,
      freshnessTier: 'empty',
      isStaleOrEmpty: true,
      duplicateRatioPct,
    };
  }

  let newestMs = -1;
  for (const item of items) {
    if (undatedNewsItems.has(item)) continue;
    const ms = new Date(item.publishedAt).getTime();
    if (!Number.isNaN(ms) && ms > newestMs) {
      newestMs = ms;
    }
  }

  if (newestMs <= 0) {
    return {
      newestPublishedAt: null,
      newestAgeMinutes: null,
      freshnessTier: 'stale',
      isStaleOrEmpty: true,
      duplicateRatioPct,
    };
  }

  const ageMinutes = Math.max(0, Math.round((nowMs - newestMs) / 60000));
  const isFastTier = feedConfig.tier === 'fast' || FAST_TIER_CATEGORIES.has(feedConfig.category);
  const recoveryLimitMinutes = isFastTier ? 1440 : 2880;

  let freshnessTier: NonNullable<SourceHealthEntry['freshnessTier']>;
  if (ageMinutes <= 30) {
    freshnessTier = 'hot';
  } else if (ageMinutes <= 180) {
    freshnessTier = 'fresh';
  } else if (ageMinutes <= 1440) {
    freshnessTier = 'aging';
  } else {
    freshnessTier = 'stale';
  }

  return {
    newestPublishedAt: new Date(newestMs).toISOString(),
    newestAgeMinutes: ageMinutes,
    freshnessTier,
    isStaleOrEmpty: ageMinutes > recoveryLimitMinutes,
    duplicateRatioPct,
  };
}

function mergeRecoveredItems(primary: NewsItem[], recovered: NewsItem[]): NewsItem[] {
  const byId = new Map<string, NewsItem>();
  for (const item of recovered) {
    if (item?.id) byId.set(item.id, item);
  }
  for (const item of primary) {
    if (item?.id && !byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );
}

const DEDICATED_SINGLE_BEAT_DOMAINS = new Set([
  'sebi.gov.in',
  'rbi.org.in',
  'nseindia.com',
  'bseindia.com',
  'federalreserve.gov',
  'ecb.europa.eu',
  'espncricinfo.com',
  'variety.com',
  'hollywoodreporter.com',
  'phys.org',
  'space.com',
  'sciencedaily.com',
  'inc42.com',
  'techcrunch.com',
  'theverge.com',
  'arstechnica.com',
  'wired.com',
  'venturebeat.com',
  'technologyreview.com',
  'entrackr.com',
  'skysports.com',
]);

const CATEGORY_FAILOVER_SCOPES: Partial<Record<NewsCategory, string>> = {
  entertainment: '(cinema OR movie OR film OR bollywood OR hollywood OR ott OR actor OR series)',
  culture: '(art OR architecture OR film festival OR museum OR literature)',
  sports: '(cricket OR football OR sport OR ipl OR tennis OR f1 OR match)',
  india_markets: '(markets OR nifty OR sensex OR stocks OR economy OR rbi OR sebi)',
  global_business: '(markets OR economy OR fed OR inflation OR corporate OR earnings)',
  tech: '(tech OR ai OR software OR startup OR smartphone OR semiconductor)',
  science: '(space OR isro OR nasa OR science OR research OR climate)',
};

export function buildFailoverRecoveryQuery(
  feedConfig: Pick<FeedConfig, 'domain' | 'category' | 'failoverQuery'>,
  recoveryWindow: '6h' | '12h'
): string {
  const cleanDomain = (feedConfig.domain || '').replace(/^www\./i, '');
  if (feedConfig.failoverQuery && feedConfig.failoverQuery.trim()) {
    const trimmedQuery = feedConfig.failoverQuery.trim();
    if (/^site:/i.test(trimmedQuery)) {
      return `${trimmedQuery} when:${recoveryWindow}`;
    }
    return `site:${cleanDomain} ${trimmedQuery} when:${recoveryWindow}`;
  }
  if (!DEDICATED_SINGLE_BEAT_DOMAINS.has(cleanDomain)) {
    const scope = CATEGORY_FAILOVER_SCOPES[feedConfig.category];
    if (scope) {
      return `site:${cleanDomain} ${scope} when:${recoveryWindow}`;
    }
  }
  return `site:${cleanDomain} when:${recoveryWindow}`;
}

async function fetchGoogleDomainRecovery(
  feedConfig: FeedConfig,
  recoveryWindow: '6h' | '12h',
  timeoutMs: number
): Promise<NewsItem[]> {
  const query = buildFailoverRecoveryQuery(feedConfig, recoveryWindow);
  const recoveryUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
    query
  )}&hl=en-IN&gl=IN&ceid=IN:en`;
  const res = await fetchXmlWithTimeout(recoveryUrl, Math.max(timeoutMs, 4800));
  if (res.status >= 400 || !res.xml) {
    throw new Error(`Recovery HTTP ${res.status}`);
  }
  const parsed = await rssParser.parseString(res.xml);
  return parseRssItemsToNews(
    parsed.items || [],
    { ...feedConfig, isGoogleNews: true, isFailover: true },
    true
  );
}

async function fetchSingleFeedConfig(
  feedConfig: FeedConfig,
  forceRefresh: boolean,
  nowMs = Date.now(),
  recoveryWindow: '6h' | '12h' = '6h',
  options?: {
    fastOnly?: boolean;
    skipDomainRecovery?: boolean;
    timeoutCapMs?: number;
    chunkSize?: number;
    bypassTtl?: boolean;
  }
): Promise<NewsItem[]> {
  const ttlMs = getFeedCacheTtl(feedConfig.category, feedConfig.tier, feedConfig.id);
  const cached = feedMemoryCache.get(feedConfig.id);
  if (!forceRefresh && !options?.bypassTtl && cached && nowMs - cached.fetchedAt < ttlMs) {
    return cached.items.filter((item) => isEnglishOnlyItem(item));
  }

  const startTime = Date.now();
  const rawTimeout = feedConfig.timeoutMs || FEED_TIMEOUT_MS;
  const effectiveTimeout = options?.timeoutCapMs ? Math.min(rawTimeout, options.timeoutCapMs) : rawTimeout;
  const condMeta = feedConditionalMeta.get(feedConfig.id);
  if (
    !forceRefresh &&
    !options?.bypassTtl &&
    condMeta?.backoffUntilMs &&
    nowMs < condMeta.backoffUntilMs
  ) {
    return cached ? cached.items.filter((item) => isEnglishOnlyItem(item)) : [];
  }
  const canSelfHealDomain =
    !feedConfig.isGoogleNews &&
    !feedConfig.isCustom &&
    Boolean(feedConfig.domain) &&
    feedConfig.domain !== 'news.google.com';
  const allowDomainRecovery = canSelfHealDomain && !options?.skipDomainRecovery;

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
        newestPublishedAt: null,
        newestAgeMinutes: null,
        freshnessTier: 'empty',
        healedViaLiveSearch: false,
        duplicateRatioPct: 0,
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
        // Proceed to cache-bust / self-healing below
      }
    }

    if (result.status >= 400 && !result.notModified) {
      throw new Error(`HTTP ${result.status}`);
    }

    let finalItems = result.items;
    let finalTelemetry = computeFeedFreshnessTelemetry(finalItems, feedConfig, nowMs);
    let healedViaLiveSearch = false;

    // Self-Healing Stage 1: If direct XML is empty or stale, retry once with cache-busting query param
    if (allowDomainRecovery && finalTelemetry.isStaleOrEmpty) {
      try {
        const sep = feedConfig.url.includes('?') ? '&' : '?';
        const cacheBustedUrl = `${feedConfig.url}${sep}_cb=${Math.floor(Date.now() / 60000)}`;
        const cbResult = await tryParseDirectUrl(cacheBustedUrl, false);
        if (!cbResult.notModified && cbResult.status < 400 && cbResult.items.length > 0) {
          const cbTelemetry = computeFeedFreshnessTelemetry(cbResult.items, feedConfig, nowMs);
          if (
            !cbTelemetry.isStaleOrEmpty ||
            (cbTelemetry.newestAgeMinutes !== null &&
              (finalTelemetry.newestAgeMinutes === null ||
                cbTelemetry.newestAgeMinutes < finalTelemetry.newestAgeMinutes))
          ) {
            result = cbResult;
            finalItems = cbResult.items;
            finalTelemetry = cbTelemetry;
          }
        }
      } catch {
        // Continue to live Google News domain recovery
      }
    }

    // Self-Healing Stage 2: If still stale or empty, auto-heal via live Google News Domain Recovery
    if (allowDomainRecovery && finalTelemetry.isStaleOrEmpty) {
      try {
        const recoveredItems = await fetchGoogleDomainRecovery(
          feedConfig,
          recoveryWindow,
          effectiveTimeout
        );
        if (recoveredItems.length > 0) {
          const merged = mergeRecoveredItems(finalItems, recoveredItems);
          const mergedTelemetry = computeFeedFreshnessTelemetry(
            merged,
            feedConfig,
            nowMs,
            batchDuplicateRatioPct.get(recoveredItems) ?? finalTelemetry.duplicateRatioPct
          );
          finalItems = merged;
          finalTelemetry = mergedTelemetry;
          healedViaLiveSearch = true;
        }
      } catch {
        // Keep honest stale status below
      }
    }

    const latencyMs = Date.now() - startTime;
    const completedAtMs = Date.now();
    feedMemoryCache.set(feedConfig.id, { fetchedAt: completedAtMs, items: finalItems });
    recordConditionalAndLatency(feedConfig.id, latencyMs, result.etag, result.lastModified);
    recordFeedSuccessMeta(feedConfig.id, finalItems, completedAtMs);

    const status: SourceHealthEntry['status'] = finalTelemetry.isStaleOrEmpty
      ? 'stale'
      : healedViaLiveSearch
      ? 'failover'
      : 'live';

    sourceHealthMap.set(feedConfig.id, {
      id: feedConfig.id,
      name: feedConfig.defaultSource,
      domain: feedConfig.domain,
      category: feedConfig.category,
      status,
      itemCount: finalItems.length,
      lastFetchedAt: formatISTTimestamp(new Date()),
      latencyMs,
      isGoogleNews: Boolean(feedConfig.isGoogleNews) || healedViaLiveSearch,
      isCustom: Boolean(feedConfig.isCustom),
      newestPublishedAt: finalTelemetry.newestPublishedAt,
      newestAgeMinutes: finalTelemetry.newestAgeMinutes,
      freshnessTier: finalTelemetry.freshnessTier,
      healedViaLiveSearch,
      duplicateRatioPct: finalTelemetry.duplicateRatioPct,
    });
    return finalItems;
  } catch (err: any) {
    const msg = err?.message || 'Feed timeout or parse failure';

    if (allowDomainRecovery) {
      try {
        const recoveredItems = await fetchGoogleDomainRecovery(
          feedConfig,
          recoveryWindow,
          effectiveTimeout
        );
        if (recoveredItems.length > 0) {
          const latencyMs = Date.now() - startTime;
          const completedAtMs = Date.now();
          const telemetry = computeFeedFreshnessTelemetry(recoveredItems, feedConfig, nowMs);
          feedMemoryCache.set(feedConfig.id, { fetchedAt: completedAtMs, items: recoveredItems });
          recordConditionalAndLatency(feedConfig.id, latencyMs);
          recordFeedSuccessMeta(feedConfig.id, recoveredItems, completedAtMs);
          sourceHealthMap.set(feedConfig.id, {
            id: feedConfig.id,
            name: feedConfig.defaultSource,
            domain: feedConfig.domain,
            category: feedConfig.category,
            status: telemetry.isStaleOrEmpty ? 'stale' : 'failover',
            itemCount: recoveredItems.length,
            lastFetchedAt: formatISTTimestamp(new Date()),
            latencyMs,
            error: msg.slice(0, 90),
            isGoogleNews: true,
            isCustom: Boolean(feedConfig.isCustom),
            newestPublishedAt: telemetry.newestPublishedAt,
            newestAgeMinutes: telemetry.newestAgeMinutes,
            freshnessTier: telemetry.freshnessTier,
            healedViaLiveSearch: true,
            duplicateRatioPct: telemetry.duplicateRatioPct,
          });
          return recoveredItems;
        }
      } catch {
        // Proceed to honest error telemetry below
      }
    }

    const safeCached = (cached?.items || []).filter((item) => isEnglishOnlyItem(item));
    const cachedTelemetry = computeFeedFreshnessTelemetry(safeCached, feedConfig, nowMs);
    const latencyMs = Date.now() - startTime;
    recordConditionalAndLatency(feedConfig.id, latencyMs);
    recordFeedErrorMeta(feedConfig.id, forceRefresh, Date.now());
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
      newestPublishedAt: cachedTelemetry.newestPublishedAt,
      newestAgeMinutes: cachedTelemetry.newestAgeMinutes,
      freshnessTier: cachedTelemetry.freshnessTier,
      healedViaLiveSearch: false,
      duplicateRatioPct: cachedTelemetry.duplicateRatioPct,
    });
    return safeCached;
  }
}

async function executeGoogleAndFreeNewsSync(
  forceRefresh: boolean,
  options?: {
    fastOnly?: boolean;
    skipDomainRecovery?: boolean;
    timeoutCapMs?: number;
    chunkSize?: number;
    bypassTtl?: boolean;
  }
): Promise<number> {
  const nowMs = Date.now();
  if (forceRefresh) {
    feedMemoryCache.clear();
    riverItems = riverItems.filter((item) => isEnglishOnlyItem(item));
  }

  // Merge built-in feeds + enabled custom user wires, ordered fastest-first so slow feeds never stall early chunks
  const candidateFeeds = [...FREE_RSS_FEEDS, ...getEnabledCustomFeedConfigs()].filter(
    (cfg) =>
      !options?.fastOnly ||
      cfg.tier === 'fast' ||
      cfg.isCustom ||
      FAST_TIER_CATEGORIES.has(cfg.category)
  );
  const allActiveFeeds = candidateFeeds.sort((a, b) => {
    const la = feedConditionalMeta.get(a.id)?.avgLatencyMs ?? a.timeoutMs ?? FEED_TIMEOUT_MS;
    const lb = feedConditionalMeta.get(b.id)?.avgLatencyMs ?? b.timeoutMs ?? FEED_TIMEOUT_MS;
    return la - lb;
  });

  const allFetchedItems: NewsItem[] = [];

  const step = options?.chunkSize || FEED_CHUNK_SIZE;
  for (let i = 0; i < allActiveFeeds.length; i += step) {
    const chunk = allActiveFeeds.slice(i, i + step);
    const settled = await Promise.allSettled(
      chunk.map((cfg) => fetchSingleFeedConfig(cfg, forceRefresh, nowMs, '6h', options))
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
  lastSyncTime = formatISTTimestamp(new Date());
  if (!options?.fastOnly) {
    hasGeneralTierLoaded = true;
  }
  if (allFetchedItems.length > 0) {
    schedulePersistStore();
  }

  return allFetchedItems.length;
}

export async function healStaleAndErrorFeeds() {
  const nowMs = Date.now();
  const allConfigured = [...FREE_RSS_FEEDS, ...getEnabledCustomFeedConfigs()];
  const targets = allConfigured.filter((cfg) => {
    const health = sourceHealthMap.get(cfg.id);
    if (!health) return true;
    return (
      health.status === 'stale' ||
      health.status === 'error' ||
      health.freshnessTier === 'stale' ||
      health.freshnessTier === 'aging' ||
      health.freshnessTier === 'empty'
    );
  });

  const recoveredItems: NewsItem[] = [];
  for (let i = 0; i < targets.length; i += FEED_CHUNK_SIZE) {
    const chunk = targets.slice(i, i + FEED_CHUNK_SIZE);
    const settled = await Promise.allSettled(
      chunk.map((cfg) => fetchSingleFeedConfig(cfg, true, nowMs, '12h'))
    );
    for (const res of settled) {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        recoveredItems.push(...res.value);
      }
    }
  }

  recoveredItems.sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );
  const uniqueNew = mergeIncomingItems(recoveredItems, true);

  let healedCount = 0;
  for (const cfg of targets) {
    const updated = sourceHealthMap.get(cfg.id);
    if (updated && (updated.status === 'live' || updated.status === 'failover')) {
      healedCount++;
    }
  }

  lastSyncTime = formatISTTimestamp(new Date());
  schedulePersistStore();
  if (IS_VERCEL) {
    await flushPendingPersistence();
  }

  return {
    success: true,
    totalTargets: targets.length,
    healedCount,
    fetchedCount: recoveredItems.length,
    addedCount: uniqueNew.length,
    items: compactItemsForWire(riverItems.filter((item) => isEnglishOnlyItem(item))),
    sourceHealth: Array.from(sourceHealthMap.values()),
    lastSyncTime,
  };
}

export function fetchGoogleAndFreeNews(
  forceRefresh = false,
  options?: {
    fastOnly?: boolean;
    skipDomainRecovery?: boolean;
    timeoutCapMs?: number;
    chunkSize?: number;
    bypassTtl?: boolean;
  }
): Promise<number> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }
  activeSyncPromise = executeGoogleAndFreeNewsSync(forceRefresh, options).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

// 3-Ring rotating micro-sweep state (Hot 11s, Fast 22s, General 15-feed rotating slice)
let lastHotSweepMs = 0;
let lastFastSweepMs = 0;
let generalRotationCursor = 0;

export async function runAdaptiveRingSweep(): Promise<number> {
  if (activeSyncPromise) {
    await Promise.race([
      activeSyncPromise,
      new Promise<number>((resolve) => setTimeout(() => resolve(0), 1400)),
    ]);
    return 0;
  }
  if (activeBlitzPromise) {
    return activeBlitzPromise;
  }

  activeBlitzPromise = (async () => {
    const nowMs = Date.now();
    const customFeeds = getEnabledCustomFeedConfigs();
    const shouldSweepHot = nowMs - lastHotSweepMs >= HOT_RING_TTL_MS;
    const shouldSweepFast = nowMs - lastFastSweepMs >= FAST_TIER_TTL_MS;

    const selectedById = new Map<string, FeedConfig>();
    const addFeed = (cfg: FeedConfig) => {
      const backoffUntilMs = feedConditionalMeta.get(cfg.id)?.backoffUntilMs ?? 0;
      if (backoffUntilMs > nowMs) return;
      if (!selectedById.has(cfg.id)) selectedById.set(cfg.id, cfg);
    };

    if (shouldSweepHot) {
      for (const cfg of customFeeds) addFeed(cfg);
      for (const cfg of FREE_RSS_FEEDS) {
        const hotBoostUntilMs = feedConditionalMeta.get(cfg.id)?.hotBoostUntilMs ?? 0;
        if (HOT_RING_FEED_IDS.has(cfg.id) || hotBoostUntilMs > nowMs) addFeed(cfg);
      }
      lastHotSweepMs = nowMs;
    }

    if (shouldSweepFast) {
      const generalFeeds: FeedConfig[] = [];
      for (const cfg of FREE_RSS_FEEDS) {
        const isFast =
          cfg.tier === 'fast' || FAST_TIER_CATEGORIES.has(cfg.category);
        if (isFast) {
          addFeed(cfg);
        } else {
          generalFeeds.push(cfg);
        }
      }
      if (generalFeeds.length > 0) {
        const sliceCount = Math.min(15, generalFeeds.length);
        for (let k = 0; k < sliceCount; k++) {
          addFeed(generalFeeds[(generalRotationCursor + k) % generalFeeds.length]);
        }
        generalRotationCursor = (generalRotationCursor + 15) % Math.max(1, generalFeeds.length);
      }
      lastFastSweepMs = nowMs;
    }

    // Always pull up to 30 pending/errored feeds (outside backoff) until 0 remain 'pending'
    let pendingPicked = 0;
    for (const cfg of [...customFeeds, ...FREE_RSS_FEEDS]) {
      if (pendingPicked >= 30) break;
      const health = sourceHealthMap.get(cfg.id);
      if (health?.status === 'pending' || health?.status === 'error') {
        const backoffUntilMs = feedConditionalMeta.get(cfg.id)?.backoffUntilMs ?? 0;
        if (backoffUntilMs > nowMs) continue;
        if (!selectedById.has(cfg.id)) {
          selectedById.set(cfg.id, cfg);
          pendingPicked++;
        }
      }
    }

    const scoreFeedPriority = (cfg: FeedConfig): number => {
      const meta = feedConditionalMeta.get(cfg.id);
      const health = sourceHealthMap.get(cfg.id);
      const latency = meta?.avgLatencyMs ?? cfg.timeoutMs ?? FEED_TIMEOUT_MS;
      const isHotBoosted = (meta?.hotBoostUntilMs ?? 0) > nowMs;
      const isHotCore = HOT_RING_FEED_IDS.has(cfg.id);
      const isPending = health?.status === 'pending';
      const errorPenalty = (meta?.consecutiveErrors ?? 0) * 15000;
      const hotBonus = isHotBoosted ? -10000 : isPending ? -5000 : isHotCore ? -3000 : 0;
      return latency + errorPenalty + hotBonus;
    };

    const batch = Array.from(selectedById.values()).sort(
      (a, b) => scoreFeedPriority(a) - scoreFeedPriority(b)
    );

    if (batch.length === 0) return 0;

    const allFetchedItems: NewsItem[] = [];
    const healthySweepOptions = {
      skipDomainRecovery: true,
      timeoutCapMs: 2800,
    };
    const healingSweepOptions = {
      skipDomainRecovery: false,
      timeoutCapMs: 2800,
    };
    let recoveryBudget = 8;
    const shouldRecoverFeed = (cfg: FeedConfig): boolean => {
      if (recoveryBudget <= 0) return false;
      const health = sourceHealthMap.get(cfg.id);
      const cached = feedMemoryCache.get(cfg.id);
      const needsRecovery =
        health?.status === 'error' ||
        (cached !== undefined && cached.items.length === 0) ||
        Boolean(health && health.status !== 'pending' && health.itemCount === 0);
      if (!needsRecovery) return false;
      recoveryBudget--;
      return true;
    };

    for (let i = 0; i < batch.length; i += FEED_CHUNK_SIZE) {
      const chunk = batch.slice(i, i + FEED_CHUNK_SIZE);
      const settled = await Promise.allSettled(
        chunk.map((cfg) =>
          fetchSingleFeedConfig(
            cfg,
            false,
            nowMs,
            '6h',
            shouldRecoverFeed(cfg) ? healingSweepOptions : healthySweepOptions
          )
        )
      );
      const chunkItems: NewsItem[] = [];
      for (const res of settled) {
        if (res.status === 'fulfilled' && Array.isArray(res.value)) {
          chunkItems.push(...res.value);
        }
      }
      if (chunkItems.length > 0) {
        allFetchedItems.push(...chunkItems);
        chunkItems.sort(
          (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
        );
        mergeIncomingItems(chunkItems, true);
      }
    }

    lastSyncCompletedMs = Date.now();
    lastSyncTime = formatISTTimestamp(new Date());
    if (allFetchedItems.length > 0) {
      schedulePersistStore();
    }
    return allFetchedItems.length;
  })().finally(() => {
    activeBlitzPromise = null;
  });

  return activeBlitzPromise;
}

export async function runTurboWakeBlitz(): Promise<number> {
  return runAdaptiveRingSweep();
}

export async function getRiverPayload(
  sinceMs?: number,
  isWake = false,
  wakeStage: 'instant' | 'blitz' = 'blitz',
  clientCursorMs?: number,
  clientBootId?: string
) {
  const now = Date.now();
  const isDelta = typeof sinceMs === 'number' && Number.isFinite(sinceMs) && sinceMs > 0;

  const isBootMismatch = Boolean(clientBootId && clientBootId !== SERVER_BOOT_ID);
  let ranRingSweep = false;

  if (!hasLiveRssLoaded) {
    await fetchGoogleAndFreeNews(false, {
      fastOnly: false,
      skipDomainRecovery: false,
      timeoutCapMs: 3200,
      chunkSize: 50,
    }).catch(() => {});
  } else if (isWake) {
    if (wakeStage === 'blitz' && now - lastSyncCompletedMs > 10 * 1000) {
      ranRingSweep = true;
      await runAdaptiveRingSweep().catch(() => {});
    }
  } else if (IS_VERCEL && isDelta && now - lastSyncCompletedMs > 11 * 1000 && !activeSyncPromise) {
    ranRingSweep = true;
    await runAdaptiveRingSweep().catch(() => {});
  } else if (!IS_VERCEL && now - lastSyncCompletedMs > STALE_TRIGGER_MS && !activeSyncPromise) {
    ranRingSweep = true;
    runAdaptiveRingSweep().catch(() => {});
  }

  if (isBootMismatch && !hasGeneralTierLoaded && !activeSyncPromise && !ranRingSweep) {
    await runAdaptiveRingSweep().catch(() => {});
  }

  const sameServerInstance = Boolean(
    clientBootId &&
      clientBootId === SERVER_BOOT_ID &&
      typeof clientCursorMs === 'number' &&
      Number.isFinite(clientCursorMs) &&
      clientCursorMs > 0
  );
  const bootOverlapSinceMs = Math.max(0, (sinceMs || 0) - 20 * 60 * 1000);

  const englishItems = riverItems.filter((item) => isEnglishOnlyItem(item));
  const filteredItems = isDelta
    ? englishItems.filter((item) => {
        const pubMs = new Date(item.publishedAt).getTime();
        if (isBootMismatch) {
          return !Number.isNaN(pubMs) && pubMs > bootOverlapSinceMs;
        }
        const isNewerPub = !Number.isNaN(pubMs) && pubMs > sinceMs;
        if (sameServerInstance) {
          return (itemIngestedAtMs.get(item) || 0) > clientCursorMs! || isNewerPub;
        }
        return isNewerPub;
      })
    : IS_VERCEL
      ? englishItems.slice(0, INITIAL_SNAPSHOT_CAP)
      : englishItems;

  if (IS_VERCEL) {
    await flushPendingPersistence();
  }

  return {
    success: true,
    count: filteredItems.length,
    totalCount: englishItems.length,
    delta: isDelta,
    serverMode: IS_VERCEL ? ('serverless' as const) : ('persistent' as const),
    serverCursorMs: latestServerCursorMs,
    serverBootId: SERVER_BOOT_ID,
    lastSyncTime,
    sourceHealth: Array.from(sourceHealthMap.values()),
    items: compactItemsForWire(filteredItems),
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
  if (IS_VERCEL) {
    await flushPendingPersistence();
  }

  return {
    status: 200,
    body: {
      success: true,
      query: q,
      fetchedCount: parsedItems.length,
      addedCount: uniqueNew.length,
      items: compactItemsForWire(riverItems.filter((item) => isEnglishOnlyItem(item))),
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

  if (IS_VERCEL) {
    await flushPendingPersistence();
  }

  return {
    status: 200,
    body: {
      success: true,
      source: displaySourceName,
      resolvedDomain: resolvedDomain || null,
      fetchedCount: fetchedItems.length,
      addedCount: uniqueNew.length,
      totalForSource: sourceMatchedItems.length,
      items: compactItemsForWire(sourceMatchedItems),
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

    const customTelemetry = computeFeedFreshnessTelemetry(parsedItems, cfg, Date.now());
    feedMemoryCache.set(cfg.id, { fetchedAt: Date.now(), items: parsedItems });
    recordConditionalAndLatency(cfg.id, latencyMs, etag, lastModified);
    sourceHealthMap.set(cfg.id, {
      id: cfg.id,
      name: verifiedDef.name,
      domain: cfg.domain,
      category: verifiedDef.category,
      status: customTelemetry.isStaleOrEmpty ? 'stale' : 'live',
      itemCount: parsedItems.length,
      lastFetchedAt: formatISTTimestamp(new Date()),
      latencyMs,
      isGoogleNews: Boolean(cfg.isGoogleNews),
      isCustom: true,
      newestPublishedAt: customTelemetry.newestPublishedAt,
      newestAgeMinutes: customTelemetry.newestAgeMinutes,
      freshnessTier: customTelemetry.freshnessTier,
      healedViaLiveSearch: false,
      duplicateRatioPct: customTelemetry.duplicateRatioPct,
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
        items: compactItemsForWire(parsedItems),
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
  if (IS_VERCEL) {
    await flushPendingPersistence();
  }

  return {
    status: 200,
    body: {
      success: true,
      fetchedCount: fetchedItems.length,
      addedCount: uniqueNew.length,
      items: compactItemsForWire(riverItems.filter((item) => isEnglishOnlyItem(item))),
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
    runAdaptiveRingSweep().catch((e) => console.log('Adaptive ring sweep note:', e?.message || e));
  }, BACKGROUND_SYNC_INTERVAL_MS);

  setInterval(() => {
    fetchGoogleAndFreeNews(false).catch((e) => console.log('Full self-heal sync note:', e?.message || e));
  }, FULL_SELF_HEAL_INTERVAL_MS);
}
