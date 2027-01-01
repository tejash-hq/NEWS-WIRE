import { NewsCategory, NewsItem } from '../types.js';
import { getPublisherMeta } from './storyIntelligence.js';
import {
  initLivingBrainFromIdb,
  getIstSessionBucket,
  extractBanditFeatures,
  scoreStoryWithLinUCB,
  trainBanditOnline,
  buildPpmiSemanticGraph,
  expandTokensViaPpmi,
  getPublisherBayesianScoopScore,
  findNarrativeArcForStory,
  type PpmiGraph,
} from './livingBrainEngine.js';
import { reinforceCategoryClassifier } from './categoryClassifier.js';

// Kick off non-blocking IndexedDB hydration (safe in both Window and Web Worker)
void initLivingBrainFromIdb();

export const QUANT_AFFINITY_STORAGE_KEY = 'live_wire_quant_affinity_v1';
const MAX_AFFINITY_TOKENS = 80;
const MAX_AFFINITY_BIGRAMS = 60;
const AFFINITY_DECAY_PER_EVENT = 0.96;

export interface TopicSpikeEntry {
  term: string;
  normalizedKey: string;
  activeMentions: number;
  distinctPublishers: number;
  zScore: number;
  multiplier: number;
  hasFlashOrSurge: boolean;
  dominantCategory: NewsCategory;
  sparklineBuckets: number[];
  hawkesIntensity?: number;
  momentum?: 'accelerating' | 'peaking' | 'cooling';
}

export interface TextRankSynthesisPoint {
  text: string;
  source: string;
  centralityScore: number;
}

export interface TextRankSynthesisResult {
  leadSynthesis: string;
  rankedPoints: TextRankSynthesisPoint[];
  wiresSynthesizedCount: number;
}

export interface UserAffinityProfile {
  tokens: Record<string, number>;
  bigrams: Record<string, number>;
  categories: Record<string, number>;
  publishers: Record<string, number>;
  updatedAt: number;
}

export interface QuantRankResult {
  rankedItems: NewsItem[];
  scoreMap: Map<string, { score: number; reason: string }>;
}

export interface Bm25CorpusIndex {
  docCount: number;
  avgdl: number;
  dfMap: Map<string, number>;
  idfMap: Map<string, number>;
}

const KNOWN_ACRONYMS = new Set([
  'rbi', 'sebi', 'nse', 'bse', 'isro', 'fed', 'ecb', 'opec', 'nato', 'nasa',
  'imf', 'wto', 'gst', 'upi', 'ipo', 'gdp', 'cpi', 'wpi', 'pmi', 'fii', 'dii',
  'nclt', 'cci', 'irdai', 'fomc', 'boj', 'boe', 'sec', 'ai', 'ev', 'gpu', 'lng',
  'un', 'unsc', 'eu', 'uk', 'us', 'bcci', 'ipl', 'f1', 'ott', 'ed', 'cbi', 'sc',
]);

const KNOWN_DISPLAY_ACRONYMS: Record<string, string> = {
  rbi: 'RBI',
  sebi: 'SEBI',
  nse: 'NSE',
  bse: 'BSE',
  isro: 'ISRO',
  fed: 'Fed',
  ecb: 'ECB',
  opec: 'OPEC',
  nato: 'NATO',
  nasa: 'NASA',
  imf: 'IMF',
  wto: 'WTO',
  gst: 'GST',
  upi: 'UPI',
  ipo: 'IPO',
  gdp: 'GDP',
  cpi: 'CPI',
  wpi: 'WPI',
  pmi: 'PMI',
  fii: 'FII',
  dii: 'DII',
  nclt: 'NCLT',
  cci: 'CCI',
  irdai: 'IRDAI',
  fomc: 'FOMC',
  boj: 'BOJ',
  boe: 'BOE',
  sec: 'SEC',
  bcci: 'BCCI',
  ipl: 'IPL',
  ott: 'OTT',
  unsc: 'UNSC',
  supremecourt: 'Supreme Court',
  nifty: 'Nifty',
  sensex: 'Sensex',
  brent: 'Brent',
  gold: 'Gold',
  rupee: 'Rupee',
};

const SPIKE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after',
  'amid', 'about', 'under', 'above', 'more', 'than', 'will', 'have', 'has', 'had',
  'been', 'being', 'were', 'was', 'are', 'not', 'but', 'all', 'its', 'their', 'our',
  'your', 'his', 'her', 'who', 'what', 'when', 'where', 'why', 'how', 'can', 'may',
  'could', 'would', 'should', 'says', 'said', 'say', 'tell', 'tells', 'told',
  'report', 'reports', 'reported', 'news', 'live', 'updates', 'update', 'latest',
  'breaking', 'watch', 'video', 'today', 'just', 'now', 'new', 'first', 'next',
  'top', 'big', 'key', 'here', 'know', 'check', 'out', 'off', 'back', 'down',
  'near', 'still', 'also', 'very', 'much', 'most', 'some', 'such', 'only', 'then',
  'them', 'they', 'there', 'these', 'those', 'while', 'during', 'between', 'through',
  'against', 'before', 'since', 'until', 'without', 'within', 'india', 'indian',
  'world', 'global', 'market', 'markets', 'stock', 'stocks', 'share', 'shares',
  'year', 'years', 'day', 'days', 'week', 'weeks', 'month', 'months', 'time',
  'story', 'full', 'details', 'ahead', 'set', 'get', 'gets', 'got', 'make', 'makes',
  'made', 'take', 'takes', 'took', 'see', 'sees', 'seen', 'like', 'even', 'many',
  'percent', 'pct', 'crore', 'lakh', 'billion', 'million', 'trillion', 'rs', 'inr',
  'usd', 'price', 'prices', 'rate', 'rates', 'bank', 'banks', 'company', 'companies',
  'firm', 'firms', 'govt', 'government', 'minister', 'chief', 'state', 'central',
  'national', 'high', 'low', 'rise', 'rises', 'fall', 'falls', 'jump', 'jumps',
  'drop', 'drops', 'gain', 'gains', 'loss', 'losses', 'hit', 'hits', 'open', 'opens',
  'close', 'closes', 'plan', 'plans', 'deal', 'deals', 'move', 'moves', 'calls',
  'call', 'seek', 'seeks', 'show', 'shows', 'find', 'finds', 'give', 'gives',
  'hold', 'holds', 'keep', 'keeps', 'cut', 'cuts', 'hike', 'hikes', 'launches',
  'launch', 'announces', 'announce', 'unveils', 'unveil', 'releases', 'release',
  'reveals', 'reveal', 'warns', 'warn', 'orders', 'order', 'files', 'file',
  'former', 'official', 'source', 'sources', 'reuters', 'bloomberg', 'cnbc',
  'times', 'hindu', 'ndtv', 'mint', 'livemint', 'moneycontrol', 'economic',
  'business', 'financial', 'express', 'standard', 'daily', 'post', 'herald',
  'wire', 'press', 'pti', 'ani', 'pic', 'pics', 'photo', 'photos', 'read',
  'why', 'who', 'where', 'when', 'how', 'what', 'which', 'best', 'good', 'bad',
  'end', 'ends', 'start', 'starts', 'begins', 'begin', 'ahead', 'back', 'goes',
  'going', 'want', 'wants', 'need', 'needs', 'must', 'part', 'way', 'ways',
  'case', 'cases', 'issue', 'issues', 'talk', 'talks', 'meet', 'meets', 'meeting',
  'win', 'wins', 'won', 'beat', 'beats', 'lost', 'lose', 'loses', 'two', 'three',
  'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'one', 'last', 'past',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september',
  'october', 'november', 'december', 'week', 'session', 'trade', 'trading',
  'level', 'levels', 'index', 'indices', 'data', 'growth', 'profit', 'revenue',
  'quarter', 'quarterly', 'earnings', 'result', 'results', 'fund', 'funds',
  'investor', 'investors', 'equity', 'equities', 'sector', 'group', 'board',
  'court', 'police', 'house', 'power', 'right', 'rights', 'people', 'public',
  'local', 'major', 'minor', 'early', 'late', 'long', 'short', 'real', 'work',
  'city', 'country', 'region', 'global', 'south', 'north', 'east', 'west',
  'women', 'woman', 'man', 'men', 'child', 'family', 'life', 'home', 'care',
  'free', 'zero', 'half', 'third', 'second', 'fourth', 'fifth', 'next', 'again',
  'around', 'across', 'behind', 'toward', 'towards', 'along', 'below', 'beyond',
  'despite', 'whether', 'because', 'though', 'although', 'however', 'already',
  'almost', 'always', 'never', 'often', 'every', 'other', 'another', 'both',
  'each', 'much', 'less', 'least', 'own', 'same', 'able', 'possible', 'likely',
  'night', 'nights', 'morning', 'evening', 'sale', 'sales', 'body', 'youth',
  'person', 'station', 'states', 'cities', 'senate', 'senators', 'pm', 'cm',
  'leader', 'party', 'star', 'stars', 'title', 'american', 'us', 'uk', 'worth',
  'model', 'areas', 'wake', 'over', 'under', 'into', 'from', 'with',
]);

const QUANT_FIGURE_REGEX = /(?:₹|\$|€|£|%|\b(?:bps|basis points?|crore|lakh|billion|million|trillion|q[1-4]|fy\d{2,4})\b|\d+(?:\.\d+)?)/i;
const SIGNAL_TRIGGER_REGEX = /\b(rbi|sebi|fed|ecb|supreme court|high court|repo rate|rate cut|rate hike|inflation|cpi|gdp|ipo|merger|acquisition|sanctions|ceasefire|airstrike|tariff|earnings|profit|dividend|verdict|circular|penalty)\b/i;

function normalizeSimpleToken(raw: string): string {
  const lower = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!lower) return '';
  if (KNOWN_ACRONYMS.has(lower)) return lower;
  if (lower.length > 5 && lower.endsWith('ing')) return lower.slice(0, -3);
  if (lower.length > 4 && lower.endsWith('ies')) return `${lower.slice(0, -3)}y`;
  if (lower.length > 4 && lower.endsWith('es') && !lower.endsWith('ses')) return lower.slice(0, -2);
  if (lower.length > 4 && lower.endsWith('s') && !lower.endsWith('ss')) return lower.slice(0, -1);
  return lower;
}

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isAsciiAlphaNum(code: number): boolean {
  return isAsciiLetter(code) || isAsciiDigit(code);
}

const HIGH_SIGNAL_SPIKE_BIGRAMS = new Set([
  'repo rate',
  'rate cut',
  'rate hike',
  'block deal',
  'circuit breaker',
  'price band',
  'upper circuit',
  'lower circuit',
  'trade deficit',
  'fiscal deficit',
  'tariff hike',
  'ceasefire talks',
  'missile strike',
  'red alert',
]);

function isBigramBreakPunctuation(code: number): boolean {
  // : | — – - , . ? ;
  return (
    code === 58 ||
    code === 124 ||
    code === 8212 ||
    code === 8211 ||
    code === 45 ||
    code === 44 ||
    code === 46 ||
    code === 63 ||
    code === 59
  );
}

function extractSpikeCandidates(rawTitle: string): { key: string; display: string }[] {
  const out: { key: string; display: string }[] = [];
  const seen = new Set<string>();
  const len = rawTitle.length;
  if (len === 0) return out;

  if (
    rawTitle.indexOf('Supreme Court') !== -1 ||
    rawTitle.indexOf('supreme court') !== -1
  ) {
    seen.add('supremecourt');
    out.push({ key: 'supremecourt', display: 'Supreme Court' });
  }

  let bigramCount = 0;
  let prevTok: {
    lower: string;
    key: string;
    display: string;
    isProperOrAcronym: boolean;
    isStopword: boolean;
    hasTrailingBreak: boolean;
  } | null = null;

  let wordIdx = 0;
  let pos = 0;
  while (pos < len) {
    // Skip whitespace
    while (pos < len && rawTitle.charCodeAt(pos) <= 32) pos++;
    if (pos >= len) break;
    const wStart = pos;
    while (pos < len && rawTitle.charCodeAt(pos) > 32) pos++;
    let start = wStart;
    let end = pos;
    const currentWordIdx = wordIdx++;

    // Detect punctuation immediately preceding this token
    let hasLeadingBreak = false;
    for (let k = wStart; k < end; k++) {
      const cc = rawTitle.charCodeAt(k);
      if (isAsciiAlphaNum(cc)) break;
      if (isBigramBreakPunctuation(cc)) hasLeadingBreak = true;
    }

    // Trim leading non-alphanumeric
    while (start < end && !isAsciiAlphaNum(rawTitle.charCodeAt(start))) start++;
    if (end - start < 2) {
      prevTok = null;
      continue;
    }

    const origEnd = end;
    // Trim trailing non-alphanumeric and possessive 's / ’s
    while (end > start && !isAsciiAlphaNum(rawTitle.charCodeAt(end - 1))) end--;
    let hasTrailingBreak = false;
    for (let k = end; k < origEnd; k++) {
      if (isBigramBreakPunctuation(rawTitle.charCodeAt(k))) hasTrailingBreak = true;
    }
    if (end - start >= 2) {
      const last = rawTitle.charCodeAt(end - 1);
      const prev = rawTitle.charCodeAt(end - 2);
      if ((last === 115 || last === 83) && (prev === 39 || prev === 8217 || prev === 96)) {
        end -= 2;
        while (end > start && !isAsciiAlphaNum(rawTitle.charCodeAt(end - 1))) end--;
      }
    }
    const clen = end - start;
    if (clen < 2) {
      prevTok = null;
      continue;
    }

    let allCaps = true;
    let hasUpperAfterFirst = false;
    let hasLower = false;
    let allLowerAfterFirst = true;
    let hasLetter = false;
    let hasNonLowerAlpha = false;
    const firstCode = rawTitle.charCodeAt(start);
    const firstIsUpper = firstCode >= 65 && firstCode <= 90;
    if (firstCode >= 65 && firstCode <= 90) {
      hasLetter = true;
    } else if (firstCode >= 97 && firstCode <= 122) {
      hasLetter = true;
      allCaps = false;
      hasLower = true;
    } else {
      allCaps = false;
      hasNonLowerAlpha = true;
    }

    for (let k = start + 1; k < end; k++) {
      const c = rawTitle.charCodeAt(k);
      if (c >= 65 && c <= 90) {
        hasLetter = true;
        hasUpperAfterFirst = true;
        allLowerAfterFirst = false;
      } else if (c >= 97 && c <= 122) {
        hasLetter = true;
        allCaps = false;
        hasLower = true;
      } else if (c >= 48 && c <= 57) {
        allCaps = false;
        allLowerAfterFirst = false;
      } else {
        allCaps = false;
        allLowerAfterFirst = false;
        hasNonLowerAlpha = true;
      }
    }
    if (!hasLetter) {
      prevTok = null;
      continue;
    }

    const cleaned = rawTitle.slice(start, end);
    const lower = hasNonLowerAlpha
      ? cleaned.toLowerCase().replace(/[^a-z0-9]/g, '')
      : cleaned.toLowerCase();
    if (lower.length < 2) {
      prevTok = null;
      continue;
    }

    const isKnownAcronym = KNOWN_ACRONYMS.has(lower);
    const isAllCaps = allCaps && clen >= 2 && clen <= 6;
    const isMixedProper = firstIsUpper && hasLower && hasUpperAfterFirst && !hasNonLowerAlpha;
    const isCapitalized = firstIsUpper && allLowerAfterFirst && !hasNonLowerAlpha;
    const isProperOrAcronym = isKnownAcronym || isAllCaps || isMixedProper || isCapitalized;
    const isStopword = SPIKE_STOPWORDS.has(lower);

    const tokenKey =
      isKnownAcronym || isMixedProper || lower in KNOWN_DISPLAY_ACRONYMS
        ? lower
        : normalizeSimpleToken(lower);
    const tokenDisplay =
      KNOWN_DISPLAY_ACRONYMS[tokenKey] ||
      (isAllCaps || isMixedProper ? cleaned : cleaned.charAt(0).toUpperCase() + cleaned.slice(1));

    // Emit adjacent entity / high-signal macro-phrase bigram (capped at 4 per headline)
    if (prevTok && !prevTok.hasTrailingBreak && !hasLeadingBreak && bigramCount < 4) {
      const phraseLower = `${prevTok.lower} ${lower}`;
      const isMacroCompound = HIGH_SIGNAL_SPIKE_BIGRAMS.has(phraseLower);
      const isAdjacentEntity =
        prevTok.isProperOrAcronym &&
        isProperOrAcronym &&
        !prevTok.isStopword &&
        !isStopword &&
        prevTok.lower.length >= 3 &&
        lower.length >= 3;

      if (isMacroCompound || isAdjacentEntity) {
        const bgKey = isMacroCompound
          ? `${prevTok.lower}_${lower}`
          : `${prevTok.key}_${tokenKey}`;
        const skipDuplicateSc = prevTok.lower === 'supreme' && lower === 'court';
        if (!skipDuplicateSc && prevTok.lower !== lower && !seen.has(bgKey)) {
          seen.add(bgKey);
          const bgDisplay = isMacroCompound
            ? `${prevTok.lower.charAt(0).toUpperCase() + prevTok.lower.slice(1)} ${lower.charAt(0).toUpperCase() + lower.slice(1)}`
            : `${prevTok.display} ${tokenDisplay}`;
          out.push({ key: bgKey, display: bgDisplay });
          bigramCount++;
        }
      }
    }

    prevTok = {
      lower,
      key: tokenKey || lower,
      display: tokenDisplay,
      isProperOrAcronym,
      isStopword,
      hasTrailingBreak,
    };

    if (clen < 3 || lower.length < 3 || isStopword) continue;
    if (!isProperOrAcronym) continue;
    if (
      currentWordIdx === 0 &&
      !isKnownAcronym &&
      !isAllCaps &&
      !isMixedProper &&
      !(lower in KNOWN_DISPLAY_ACRONYMS)
    ) {
      continue;
    }

    if (!tokenKey || tokenKey.length < 3 || SPIKE_STOPWORDS.has(tokenKey) || seen.has(tokenKey)) {
      continue;
    }
    seen.add(tokenKey);
    out.push({ key: tokenKey, display: tokenDisplay });
  }

  return out;
}

interface TermAccumulator {
  displayVotes: Map<string, number>;
  buckets: Float64Array; // 24 x 30m buckets (0 = oldest, 23 = newest)
  sparkline: Float64Array; // 12 x 1h buckets (0 = oldest, 11 = newest)
  activeMentions: number;
  activeWeight: number;
  maxActiveAgeMs: number;
  activePubs: Set<string>;
  activePubCounts: Map<string, number>;
  bucketPubCounts: Map<string, number>;
  eventTimestampsMs: number[];
  eventWeights: number[];
  hasFlashOrSurge: boolean;
  catCounts: Map<NewsCategory, number>;
}

/**
 * Algorithm 1: Streaming EWMA, Z-Score & Continuous-Time Hawkes Topic Spike Detector.
 * Uses zero-allocation charCode entity scanning, per-source canonical key caching,
 * and a fast 18-minute Hawkes self-excitation kernel with 12-minute momentum derivative.
 */
export function computeTopicVelocitySpikes(
  items: NewsItem[],
  nowMs = Date.now(),
  maxResults = 8
): TopicSpikeEntry[] {
  if (!items || items.length === 0) return [];

  const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
  const BUCKET_MS = 30 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;
  const TAU_FAST_MS = 12 * 60 * 1000;
  const TAU_SLOW_MS = 90 * 60 * 1000;
  const LOOKBACK_MS = 10 * 60 * 1000;
  const FOURTEEN_MINUTES_MS = 14 * 60 * 1000;
  const ALPHA = 0.22;
  const ACTIVE_WINDOW_MIN_BUCKET = 22; // b=22..23 -> trailing 60 minutes

  const termMap = new Map<string, TermAccumulator>();
  const pubKeyCache = new Map<string, string>();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const pubMs = Date.parse(item.publishedAt);
    if (!Number.isFinite(pubMs) || pubMs <= 0) continue;
    const ageMs = nowMs - pubMs;
    if (ageMs < -5 * 60 * 1000 || ageMs >= TWELVE_HOURS_MS) continue;

    const clampedAgeMs = ageMs > 0 ? ageMs : 0;
    const bucketIdx = Math.min(23, Math.max(0, 23 - Math.floor(clampedAgeMs / BUCKET_MS)));
    const sparkIdx = Math.min(11, Math.max(0, 11 - Math.floor(clampedAgeMs / HOUR_MS)));
    const isActiveBucket = bucketIdx >= ACTIVE_WINDOW_MIN_BUCKET;

    const candidates = extractSpikeCandidates(item.title);
    if (candidates.length === 0) continue;

    let pubKey = pubKeyCache.get(item.source);
    if (pubKey === undefined) {
      pubKey = getPublisherMeta(item.source).canonicalKey;
      pubKeyCache.set(item.source, pubKey);
    }
    const storyWeight = 1 + Math.min(3, item.clusteredSources?.length || 0) * 0.35;
    const isHighSignal = item.urgency === 'flash' || Boolean(item.isSurge);

    for (let c = 0; c < candidates.length; c++) {
      const { key, display } = candidates[c];
      let acc = termMap.get(key);
      if (!acc) {
        acc = {
          displayVotes: new Map(),
          buckets: new Float64Array(24),
          sparkline: new Float64Array(12),
          activeMentions: 0,
          activeWeight: 0,
          maxActiveAgeMs: -1,
          activePubs: new Set(),
          activePubCounts: new Map(),
          bucketPubCounts: new Map(),
          eventTimestampsMs: [],
          eventWeights: [],
          hasFlashOrSurge: false,
          catCounts: new Map(),
        };
        termMap.set(key, acc);
      }

      acc.displayVotes.set(display, (acc.displayVotes.get(display) || 0) + 1);

      // Per-30m-window per-publisher cap of 2 so one noisy feed cannot self-excite its own Hawkes kernel
      const bucketPubKey = `${bucketIdx}:${pubKey}`;
      const bucketPubSeen = acc.bucketPubCounts.get(bucketPubKey) || 0;

      if (isActiveBucket) {
        const pubSeen = acc.activePubCounts.get(pubKey) || 0;
        // Anti-spam guard: cap at most 2 mentions per single publisher in the active 60m window
        if (pubSeen < 2) {
          acc.activePubCounts.set(pubKey, pubSeen + 1);
          acc.activePubs.add(pubKey);
          acc.activeMentions++;
          acc.activeWeight += storyWeight;
          if (clampedAgeMs > acc.maxActiveAgeMs) {
            acc.maxActiveAgeMs = clampedAgeMs;
          }
          acc.buckets[bucketIdx] += storyWeight;
          acc.sparkline[sparkIdx] += 1;
          if (bucketPubSeen < 2) {
            acc.bucketPubCounts.set(bucketPubKey, bucketPubSeen + 1);
            acc.eventTimestampsMs.push(clampedAgeMs);
            acc.eventWeights.push(storyWeight);
          }
        }
        if (isHighSignal) acc.hasFlashOrSurge = true;
        acc.catCounts.set(item.category, (acc.catCounts.get(item.category) || 0) + 1);
      } else {
        acc.buckets[bucketIdx] += storyWeight;
        acc.sparkline[sparkIdx] += 1;
        if (bucketPubSeen < 2) {
          acc.bucketPubCounts.set(bucketPubKey, bucketPubSeen + 1);
          acc.eventTimestampsMs.push(clampedAgeMs);
          acc.eventWeights.push(storyWeight);
        }
      }
    }
  }

  const scored: { entry: TopicSpikeEntry; rankScore: number }[] = [];

  for (const [normalizedKey, acc] of termMap.entries()) {
    const distinctPublishers = acc.activePubs.size;
    if (distinctPublishers < 2) continue;

    const isFreshTwoWireBurst =
      acc.activeMentions >= 2 &&
      acc.maxActiveAgeMs >= 0 &&
      acc.maxActiveAgeMs <= FOURTEEN_MINUTES_MS;
    if (acc.activeMentions < 3 && !isFreshTwoWireBurst) continue;

    // Historical baseline: b = 0..21 (eleven 60m-equivalent windows = 22 half-hour buckets)
    let ewmaMean30 = acc.buckets[0];
    let ewmaVar30 = 0;
    for (let b = 1; b < ACTIVE_WINDOW_MIN_BUCKET; b++) {
      const x = acc.buckets[b];
      const diff = x - ewmaMean30;
      ewmaMean30 += ALPHA * diff;
      ewmaVar30 = (1 - ALPHA) * (ewmaVar30 + ALPHA * diff * diff);
    }

    // Scale 30-min baseline parameters to match the 60-min active window (2 buckets)
    const mu = ewmaMean30 * 2;
    const sigma = Math.sqrt(Math.max(0, ewmaVar30) * 2);
    const sigmaEff = Math.max(sigma, Math.sqrt(Math.max(mu, 0.4)), 0.65);

    const activeRate = acc.activeWeight;
    const ewmaZScore = (activeRate - mu) / sigmaEff;

    // Dual-Kernel Multi-Scale Hawkes Intensity (12m fast shock vs 90m structural regime)
    let lambdaFast = 0;
    let lambdaSlow = 0;
    let lambdaFastPrev = 0;
    let historicalWeightSum = 0;
    const evAges = acc.eventTimestampsMs;
    const evWeights = acc.eventWeights;
    for (let k = 0; k < evAges.length; k++) {
      const age = evAges[k];
      const w = evWeights[k];
      lambdaFast += w * Math.exp(-age / TAU_FAST_MS);
      lambdaSlow += w * Math.exp(-age / TAU_SLOW_MS);
      if (age >= LOOKBACK_MS) {
        lambdaFastPrev += w * Math.exp(-(age - LOOKBACK_MS) / TAU_FAST_MS);
      }
      if (age > HOUR_MS) {
        historicalWeightSum += w;
      }
    }

    const muBase = historicalWeightSum / 55;
    const hawkesFastZ = (lambdaFast - muBase) / Math.max(0.45, Math.sqrt(muBase + 0.25));

    // Poisson Deviance / Log-Likelihood Ratio (G²) burst statistic
    const expectedRate = Math.max(mu, 0.35);
    const g2 =
      activeRate > expectedRate
        ? 2 * (activeRate * Math.log(activeRate / expectedRate) - (activeRate - expectedRate))
        : 0;
    const zG2 = Math.sqrt(Math.max(0, g2));

    const effectiveZ = Math.max(ewmaZScore, hawkesFastZ * 0.94, zG2 * 0.88);
    if (effectiveZ < 1.6) continue;

    let momentum: 'accelerating' | 'peaking' | 'cooling';
    if (
      lambdaFast > lambdaFastPrev * 1.18 &&
      (lambdaFast - lambdaFastPrev >= 0.4 || lambdaFast > lambdaSlow * 0.72)
    ) {
      momentum = 'accelerating';
    } else if (
      lambdaFast < lambdaFastPrev * 0.82 &&
      lambdaFast < lambdaSlow * 0.42
    ) {
      momentum = 'cooling';
    } else {
      momentum = 'peaking';
    }

    const multiplier = activeRate / expectedRate;

    // Choose best display casing by vote count (preferring acronyms/mixed case on ties)
    let bestDisplay = KNOWN_DISPLAY_ACRONYMS[normalizedKey] || normalizedKey;
    let bestVotes = -1;
    for (const [disp, votes] of acc.displayVotes.entries()) {
      if (
        votes > bestVotes ||
        (votes === bestVotes && /[A-Z]{2}|[a-z][A-Z]/.test(disp) && !/[A-Z]{2}|[a-z][A-Z]/.test(bestDisplay))
      ) {
        bestVotes = votes;
        bestDisplay = disp;
      }
    }

    let dominantCategory: NewsCategory = 'india';
    let maxCat = -1;
    for (const [cat, cnt] of acc.catCounts.entries()) {
      if (cnt > maxCat) {
        maxCat = cnt;
        dominantCategory = cat;
      }
    }

    const sparklineBuckets: number[] = new Array(12);
    for (let h = 0; h < 12; h++) {
      sparklineBuckets[h] = acc.sparkline[h];
    }

    const roundedZ = Math.round(effectiveZ * 10) / 10;
    const roundedMult = Math.round(multiplier * 10) / 10;
    const roundedHawkes = Math.round(lambdaFast * 100) / 100;
    const momentumFactor =
      momentum === 'accelerating' ? 1.18 : momentum === 'cooling' ? 0.88 : 1.0;
    const rankScore = effectiveZ * Math.log2(1 + distinctPublishers) * momentumFactor;

    scored.push({
      rankScore,
      entry: {
        term: bestDisplay,
        normalizedKey,
        activeMentions: acc.activeMentions,
        distinctPublishers,
        zScore: roundedZ,
        multiplier: roundedMult,
        hasFlashOrSurge: acc.hasFlashOrSurge,
        dominantCategory,
        sparklineBuckets,
        hawkesIntensity: roundedHawkes,
        momentum,
      },
    });
  }

  scored.sort((a, b) => b.rankScore - a.rankScore);

  // Subsumed unigram deduplication: suppress single-word spikes subsumed by selected bigrams
  const topPoolLimit = Math.min(scored.length, Math.max(maxResults * 3, 24));
  const selectedBigrams: { parts: [string, string]; mentions: number }[] = [];
  const prelimSelected: TopicSpikeEntry[] = [];

  for (let i = 0; i < topPoolLimit && prelimSelected.length < maxResults; i++) {
    const candidate = scored[i].entry;
    const isBigram = candidate.normalizedKey.includes('_');
    if (isBigram) {
      const splitParts = candidate.normalizedKey.split('_');
      if (splitParts.length === 2) {
        const p0 = splitParts[0];
        const p1 = splitParts[1];
        // Drop any earlier unigram already subsumed by this bigram
        for (let j = prelimSelected.length - 1; j >= 0; j--) {
          const existing = prelimSelected[j];
          if (
            (existing.normalizedKey === p0 || existing.normalizedKey === p1) &&
            existing.activeMentions <= candidate.activeMentions * 1.35
          ) {
            prelimSelected.splice(j, 1);
          }
        }
        selectedBigrams.push({ parts: [p0, p1], mentions: candidate.activeMentions });
      }
      prelimSelected.push(candidate);
      continue;
    }

    let isSubsumed = false;
    for (let b = 0; b < selectedBigrams.length; b++) {
      const bg = selectedBigrams[b];
      if (
        (bg.parts[0] === candidate.normalizedKey || bg.parts[1] === candidate.normalizedKey) &&
        candidate.activeMentions <= bg.mentions * 1.35
      ) {
        isSubsumed = true;
        break;
      }
    }
    if (!isSubsumed) {
      prelimSelected.push(candidate);
    }
  }

  return prelimSelected.slice(0, maxResults);
}

// --- Shared lightweight tokenization for TextRank, BM25 & PPMI ---
export function tokenizeQuantText(text: string): string[] {
  if (!text) return [];
  const raw = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/);
  const tokens: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i];
    if (!w) continue;
    if (KNOWN_ACRONYMS.has(w)) {
      tokens.push(w);
      continue;
    }
    if (w.length < 3 || SPIKE_STOPWORDS.has(w)) continue;
    tokens.push(normalizeSimpleToken(w));
  }
  return tokens;
}

function splitCandidateSentences(text: string): string[] {
  if (!text) return [];
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const parts = cleaned.split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i].trim();
    if (s.length >= 28 && s.length <= 320) {
      out.push(s);
    }
  }
  return out;
}

interface SentenceNode {
  text: string;
  source: string;
  tokens: Set<string>;
  index: number;
  isLead: boolean;
}

/**
 * Algorithm 2: Graph-Based Multi-Wire TextRank Extractive Synthesizer.
 * Synthesizes up to 3 high-information, non-redundant sentences across the
 * primary dispatch and all corroborating clustered wires using personalized
 * TextRank (d = 0.85, 10 iterations) and MMR (lambda = 0.72).
 */
export function synthesizeClusterTextRankBrief(
  primaryItem: NewsItem,
  corroboratingItems: NewsItem[] = [],
  options?: {
    extractedParagraphs?: string[];
    watchlistKeywords?: string[];
  }
): TextRankSynthesisResult {
  const MAX_SENTENCES = 36;
  const DAMPING = 0.85;
  const ITERATIONS = 10;
  const MMR_LAMBDA = 0.72;
  const MAX_OVERLAP_REJECT = 0.58;

  const uniqueSources = new Set<string>();
  const wireBuckets: { source: string; sentences: string[] }[] = [];

  // Primary item text (prefer extracted paragraphs when available)
  const primaryParts: string[] = [];
  if (options?.extractedParagraphs && options.extractedParagraphs.length >= 2) {
    for (let i = 0; i < Math.min(12, options.extractedParagraphs.length); i++) {
      primaryParts.push(...splitCandidateSentences(options.extractedParagraphs[i]));
    }
  } else {
    primaryParts.push(...splitCandidateSentences(primaryItem.fullContent || ''));
    if (primaryParts.length < 2) {
      primaryParts.push(...splitCandidateSentences(primaryItem.summary || ''));
    }
  }
  if (primaryParts.length === 0 && primaryItem.title.length >= 28) {
    primaryParts.push(primaryItem.title);
  }
  wireBuckets.push({ source: primaryItem.source, sentences: primaryParts });
  uniqueSources.add(getPublisherMeta(primaryItem.source).canonicalKey);

  // Corroborating cluster items
  for (let i = 0; i < corroboratingItems.length; i++) {
    const corr = corroboratingItems[i];
    if (!corr || corr.id === primaryItem.id) continue;
    const sents = [
      ...splitCandidateSentences(corr.fullContent || ''),
      ...splitCandidateSentences(corr.summary || ''),
    ];
    if (sents.length === 0 && corr.title && corr.title.length >= 28 && corr.title.length <= 320) {
      sents.push(corr.title);
    }
    if (sents.length > 0) {
      wireBuckets.push({ source: corr.source, sentences: sents });
      uniqueSources.add(getPublisherMeta(corr.source).canonicalKey);
    }
  }

  // Round-robin pick up to 36 sentences across wires so no single article monopolizes the graph
  const candidates: SentenceNode[] = [];
  const seenNormalized = new Set<string>();
  let round = 0;
  let addedInRound = true;
  while (candidates.length < MAX_SENTENCES && addedInRound) {
    addedInRound = false;
    for (let w = 0; w < wireBuckets.length; w++) {
      if (candidates.length >= MAX_SENTENCES) break;
      const bucket = wireBuckets[w];
      if (round >= bucket.sentences.length) continue;
      addedInRound = true;
      const raw = bucket.sentences[round].replace(/\s+/g, ' ').trim();
      const normKey = raw.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 90);
      if (!normKey || seenNormalized.has(normKey)) continue;
      seenNormalized.add(normKey);

      const tokArr = tokenizeQuantText(raw);
      if (tokArr.length < 3) continue;
      candidates.push({
        text: raw,
        source: bucket.source,
        tokens: new Set(tokArr),
        index: round,
        isLead: round === 0,
      });
    }
    round++;
  }

  const n = candidates.length;
  if (n === 0) {
    const fallback = primaryItem.summary || primaryItem.title;
    return {
      leadSynthesis: fallback,
      rankedPoints: fallback
        ? [{ text: fallback, source: primaryItem.source, centralityScore: 1 }]
        : [],
      wiresSynthesizedCount: uniqueSources.size || 1,
    };
  }

  if (n === 1) {
    return {
      leadSynthesis: candidates[0].text,
      rankedPoints: [
        { text: candidates[0].text, source: candidates[0].source, centralityScore: 1 },
      ],
      wiresSynthesizedCount: uniqueSources.size || 1,
    };
  }

  // Build weighted similarity matrix W[i*n + j] & outSum
  const weights = new Float64Array(n * n);
  const outSum = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const tokI = candidates[i].tokens;
    const logI = Math.log(tokI.size + 1);
    for (let j = i + 1; j < n; j++) {
      const tokJ = candidates[j].tokens;
      let shared = 0;
      for (const t of tokI) {
        if (tokJ.has(t)) shared++;
      }
      if (shared === 0) continue;
      const denom = logI + Math.log(tokJ.size + 1);
      const sim = denom > 0 ? shared / denom : 0;
      if (sim > 0) {
        weights[i * n + j] = sim;
        weights[j * n + i] = sim;
        outSum[i] += sim;
        outSum[j] += sim;
      }
    }
  }

  // Quantitative information-density prior P[i]
  const watchlistLower = (options?.watchlistKeywords || [])
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  const priors = new Float64Array(n);
  let priorSum = 0;

  for (let i = 0; i < n; i++) {
    const node = candidates[i];
    const lowerText = node.text.toLowerCase();
    let p = 0.2;
    if (QUANT_FIGURE_REGEX.test(node.text)) p += 0.35;
    if (node.isLead) p += 0.25;
    if (SIGNAL_TRIGGER_REGEX.test(lowerText)) {
      p += 0.2;
    } else if (watchlistLower.some((kw) => lowerText.includes(kw))) {
      p += 0.2;
    }
    priors[i] = p;
    priorSum += p;
  }

  for (let i = 0; i < n; i++) {
    priors[i] = priorSum > 0 ? priors[i] / priorSum : 1 / n;
  }

  // 10-iteration personalized TextRank
  let scores = new Float64Array(priors);
  let nextScores = new Float64Array(n);

  for (let iter = 0; iter < ITERATIONS; iter++) {
    nextScores.fill(0);
    let danglingMass = 0;
    for (let j = 0; j < n; j++) {
      if (outSum[j] === 0) {
        danglingMass += scores[j];
      } else {
        const contrib = (DAMPING * scores[j]) / outSum[j];
        const rowOffset = j * n;
        for (let i = 0; i < n; i++) {
          const wji = weights[rowOffset + i];
          if (wji > 0) {
            nextScores[i] += contrib * wji;
          }
        }
      }
    }
    for (let i = 0; i < n; i++) {
      nextScores[i] += (1 - DAMPING + DAMPING * danglingMass) * priors[i];
    }
    const tmp = scores;
    scores = nextScores;
    nextScores = tmp;
  }

  let maxScore = 0;
  for (let i = 0; i < n; i++) {
    if (scores[i] > maxScore) maxScore = scores[i];
  }
  const normScores = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    normScores[i] = maxScore > 0 ? scores[i] / maxScore : 0;
  }

  const tokenOverlapRatio = (a: Set<string>, b: Set<string>): number => {
    const minLen = Math.min(a.size, b.size);
    if (minLen === 0) return 0;
    let shared = 0;
    for (const t of a) {
      if (b.has(t)) shared++;
    }
    return shared / minLen;
  };

  // MMR greedy selection for top 3 diverse, high-centrality facts
  const selectedIndices: number[] = [];
  const used = new Uint8Array(n);

  for (let pick = 0; pick < Math.min(3, n); pick++) {
    let bestIdx = -1;
    let bestMmr = -Infinity;

    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      let maxSim = 0;
      let tooRedundant = false;
      for (let s = 0; s < selectedIndices.length; s++) {
        const overlap = tokenOverlapRatio(candidates[i].tokens, candidates[selectedIndices[s]].tokens);
        if (overlap > MAX_OVERLAP_REJECT) {
          tooRedundant = true;
          break;
        }
        if (overlap > maxSim) maxSim = overlap;
      }
      if (tooRedundant) continue;
      const mmr = MMR_LAMBDA * normScores[i] - (1 - MMR_LAMBDA) * maxSim;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break;
    used[bestIdx] = 1;
    selectedIndices.push(bestIdx);
  }

  const rankedPoints: TextRankSynthesisPoint[] = selectedIndices.map((idx) => ({
    text: candidates[idx].text,
    source: candidates[idx].source,
    centralityScore: Math.round(normScores[idx] * 100) / 100,
  }));

  return {
    leadSynthesis: rankedPoints[0]?.text || primaryItem.summary || primaryItem.title,
    rankedPoints,
    wiresSynthesizedCount: uniqueSources.size || 1,
  };
}

// --- Local Implicit Desk Affinity Vector (Bidirectional Online-Learning Brain) ---
const EMPTY_AFFINITY = (): UserAffinityProfile => ({
  tokens: {},
  bigrams: {},
  categories: {},
  publishers: {},
  updatedAt: Date.now(),
});

let cachedAffinityProfile: UserAffinityProfile | null = null;

function clampWeight(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function extractQuantBigrams(tokens: string[]): string[] {
  if (!tokens || tokens.length < 2) return [];
  const out: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    if (a && b && a !== b) {
      out.push(`${a}_${b}`);
    }
  }
  return out;
}

export function loadAffinityProfile(): UserAffinityProfile {
  if (cachedAffinityProfile) return cachedAffinityProfile;
  if (typeof window === 'undefined') {
    cachedAffinityProfile = EMPTY_AFFINITY();
    return cachedAffinityProfile;
  }
  try {
    const raw = localStorage.getItem(QUANT_AFFINITY_STORAGE_KEY);
    if (!raw) {
      cachedAffinityProfile = EMPTY_AFFINITY();
      return cachedAffinityProfile;
    }
    const parsed = JSON.parse(raw) as Partial<UserAffinityProfile>;
    cachedAffinityProfile = {
      tokens: parsed.tokens && typeof parsed.tokens === 'object' ? parsed.tokens : {},
      bigrams: parsed.bigrams && typeof parsed.bigrams === 'object' ? parsed.bigrams : {},
      categories: parsed.categories && typeof parsed.categories === 'object' ? parsed.categories : {},
      publishers: parsed.publishers && typeof parsed.publishers === 'object' ? parsed.publishers : {},
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
    return cachedAffinityProfile;
  } catch {
    cachedAffinityProfile = EMPTY_AFFINITY();
    return cachedAffinityProfile;
  }
}

function pruneMapWeights(
  record: Record<string, number>,
  maxEntries: number,
  decay: number
): Record<string, number> {
  const entries: [string, number][] = [];
  for (const [k, v] of Object.entries(record)) {
    const nextVal = v * decay;
    if (Math.abs(nextVal) >= 0.08) {
      entries.push([k, nextVal]);
    }
  }
  if (entries.length > maxEntries) {
    entries.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    entries.length = maxEntries;
  }
  const out: Record<string, number> = {};
  for (let i = 0; i < entries.length; i++) {
    out[entries[i][0]] = Math.round(entries[i][1] * 1000) / 1000;
  }
  return out;
}

function persistAffinityProfile(profile: UserAffinityProfile): void {
  cachedAffinityProfile = profile;
  try {
    localStorage.setItem(QUANT_AFFINITY_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore quota errors
  }
}

export function recordLivingBrainFeedback(item: NewsItem, reward: number): void {
  if (!item?.title || !Number.isFinite(reward) || reward === 0) return;
  trainBanditOnline(item, reward);
}

export function recordUserStoryAffinity(
  item: Pick<NewsItem, 'title' | 'category' | 'source' | 'tags'> & Partial<NewsItem>,
  weight = 1.0
): void {
  if (typeof window === 'undefined' || !item?.title || !Number.isFinite(weight) || weight === 0) {
    return;
  }
  const profile = loadAffinityProfile();
  const nextTokens = pruneMapWeights(profile.tokens, MAX_AFFINITY_TOKENS, AFFINITY_DECAY_PER_EVENT);
  const nextBigrams = pruneMapWeights(
    profile.bigrams || {},
    MAX_AFFINITY_BIGRAMS,
    AFFINITY_DECAY_PER_EVENT
  );
  const nextCategories = pruneMapWeights(profile.categories, 16, AFFINITY_DECAY_PER_EVENT);
  const nextPublishers = pruneMapWeights(profile.publishers, 40, AFFINITY_DECAY_PER_EVENT);

  const titleTokens = tokenizeQuantText(item.title);
  const uniqueTitleTokens = new Set(titleTokens);
  for (const tok of uniqueTitleTokens) {
    nextTokens[tok] = clampWeight((nextTokens[tok] || 0) + weight, -6, 12);
  }
  const uniqueBigrams = new Set(extractQuantBigrams(titleTokens));
  for (const bg of uniqueBigrams) {
    nextBigrams[bg] = clampWeight((nextBigrams[bg] || 0) + weight * 1.15, -6, 12);
  }
  if (item.category && item.category !== 'all') {
    nextCategories[item.category] = clampWeight(
      (nextCategories[item.category] || 0) + weight * 0.9,
      -8,
      15
    );
  }
  if (item.source) {
    const pubKey = getPublisherMeta(item.source).canonicalKey;
    nextPublishers[pubKey] = clampWeight(
      (nextPublishers[pubKey] || 0) + weight * 0.6,
      -8,
      12
    );
  }

  persistAffinityProfile({
    tokens: pruneMapWeights(nextTokens, MAX_AFFINITY_TOKENS, 1),
    bigrams: pruneMapWeights(nextBigrams, MAX_AFFINITY_BIGRAMS, 1),
    categories: pruneMapWeights(nextCategories, 16, 1),
    publishers: pruneMapWeights(nextPublishers, 40, 1),
    updatedAt: Date.now(),
  });

  // Forward signal to the 10-D Diagonal LinUCB contextual bandit
  const banditItem: NewsItem = {
    id: item.id || '',
    title: item.title,
    summary: item.summary || '',
    fullContent: item.fullContent || '',
    source: item.source,
    category: item.category,
    urgency: item.urgency || 'standard',
    timestamp: item.timestamp || '',
    publishedAt: item.publishedAt || new Date().toISOString(),
    url: item.url || '',
    readTime: item.readTime || '1 min read',
    keyTakeaways: item.keyTakeaways || [],
    tags: item.tags || [],
    impactScore: item.impactScore ?? 5,
    author: item.author || item.source,
    clusteredSources: item.clusteredSources,
    velocityWiresCount: item.velocityWiresCount,
    isSurge: item.isSurge,
    signalTags: item.signalTags,
    extractedFigures: item.extractedFigures,
  };
  trainBanditOnline(banditItem, weight);

  // Reinforce online Naive Bayes classifier from explicit positive user engagement
  if (weight >= 0.8 && item.category && item.category !== 'all') {
    reinforceCategoryClassifier(
      item.title,
      item.summary || '',
      item.category,
      Math.min(2.5, weight)
    );
  }
}

export function recordPublisherNegativeAffinity(sourceKey: string, weight = -3.0): void {
  if (typeof window === 'undefined' || !sourceKey) return;
  const key = getPublisherMeta(sourceKey).canonicalKey;
  const profile = loadAffinityProfile();
  const nextPublishers = pruneMapWeights(profile.publishers, 40, AFFINITY_DECAY_PER_EVENT);
  nextPublishers[key] = clampWeight((nextPublishers[key] || 0) + weight, -8, 12);

  persistAffinityProfile({
    tokens: profile.tokens,
    bigrams: profile.bigrams || {},
    categories: profile.categories,
    publishers: pruneMapWeights(nextPublishers, 40, 1),
    updatedAt: Date.now(),
  });

  const muteCarrier: NewsItem = {
    id: `mute:${key}`,
    title: sourceKey,
    summary: '',
    fullContent: '',
    source: sourceKey,
    category: 'all',
    urgency: 'standard',
    timestamp: '',
    publishedAt: new Date().toISOString(),
    url: '',
    readTime: '1 min read',
    keyTakeaways: [],
    tags: [],
    impactScore: 1,
    author: sourceKey,
  };
  trainBanditOnline(muteCarrier, -1.2, { tokenAffinityNorm: -1 });
}

// --- Algorithm 3: Okapi BM25 Corpus Index & Catch-Up Priority Ranker ---
const BM25_K1 = 1.5;
const BM25_B = 0.75;
const PRIORITY_HALF_LIFE_MIN = 150;

export function buildBm25CorpusIndex(corpusItems: NewsItem[]): Bm25CorpusIndex {
  const dfMap = new Map<string, number>();
  const docCount = corpusItems.length;
  let totalLen = 0;

  for (let i = 0; i < docCount; i++) {
    const item = corpusItems[i];
    const titleToks = tokenizeQuantText(item.title);
    totalLen += titleToks.length;

    const unique = new Set<string>(titleToks);
    for (const tok of unique) {
      dfMap.set(tok, (dfMap.get(tok) || 0) + 1);
    }
  }

  const avgdl = docCount > 0 ? Math.max(1, totalLen / docCount) : 1;
  const idfMap = new Map<string, number>();
  for (const [tok, df] of dfMap.entries()) {
    idfMap.set(tok, Math.log(1 + (docCount - df + 0.5) / (df + 0.5)));
  }

  return { docCount, avgdl, dfMap, idfMap };
}

export function scoreBm25Search(
  item: Pick<NewsItem, 'title' | 'summary' | 'tags'>,
  queryTokens: string[],
  corpusIndex: Bm25CorpusIndex
): number {
  if (queryTokens.length === 0 || corpusIndex.docCount === 0) return 0;

  const titleToks = tokenizeQuantText(item.title);
  const bodyToks = tokenizeQuantText(`${item.summary || ''} ${(item.tags || []).join(' ')}`);

  const tfMap = new Map<string, number>();
  for (let i = 0; i < titleToks.length; i++) {
    const t = titleToks[i];
    tfMap.set(t, (tfMap.get(t) || 0) + 2.2);
  }
  for (let i = 0; i < bodyToks.length; i++) {
    const t = bodyToks[i];
    tfMap.set(t, (tfMap.get(t) || 0) + 1.0);
  }

  const dl = titleToks.length * 2.2 + bodyToks.length;
  const norm = BM25_K1 * (1 - BM25_B + BM25_B * (dl / Math.max(1, corpusIndex.avgdl * 2.2)));

  let score = 0;
  for (let q = 0; q < queryTokens.length; q++) {
    const term = queryTokens[q];
    const tf = tfMap.get(term);
    if (!tf) continue;
    const idf = corpusIndex.idfMap.get(term) ?? Math.log(1 + (corpusIndex.docCount + 0.5) / 0.5);
    score += idf * ((tf * (BM25_K1 + 1)) / (tf + norm));
  }
  return score;
}

const URGENCY_PRIORITY_SCORE: Record<NewsItem['urgency'], number> = {
  flash: 4.5,
  developing: 2.4,
  bulletin: 1.2,
  standard: 0.4,
};

function computeAffinityBoost(item: NewsItem, profile: UserAffinityProfile): number {
  let boost = 0;
  const pubKey = getPublisherMeta(item.source).canonicalKey;
  const catW = profile.categories[item.category] || 0;
  const pubW = profile.publishers[pubKey] || 0;

  boost += clampWeight(catW * 0.08, -0.7, 0.7);
  boost += clampWeight(pubW * 0.1, -0.8, 0.65);

  const hasTokens = Object.keys(profile.tokens).length > 0;
  const bigramsMap = profile.bigrams || {};
  const hasBigrams = Object.keys(bigramsMap).length > 0;

  if (hasTokens || hasBigrams) {
    const titleToks = tokenizeQuantText(item.title);
    if (hasTokens) {
      let tokSum = 0;
      for (let i = 0; i < titleToks.length; i++) {
        const w = profile.tokens[titleToks[i]];
        if (w) tokSum += w;
      }
      boost += clampWeight(tokSum * 0.12, -0.9, 1.1);
    }
    if (hasBigrams) {
      const titleBigrams = extractQuantBigrams(titleToks);
      let bgSum = 0;
      for (let i = 0; i < titleBigrams.length; i++) {
        const w = bigramsMap[titleBigrams[i]];
        if (w) bgSum += w;
      }
      // 2x weight for exact 2-word phrase matches
      boost += clampWeight(bgSum * 0.24, -1.0, 1.35);
    }
  }

  return clampWeight(boost, -2.2, 2.8);
}

// Memoized PPMI graph cache to avoid rebuilding on every filter/keystroke (<1.8ms when rebuilt)
let cachedPpmiGraph: PpmiGraph | null = null;
let cachedPpmiLen = -1;
let cachedPpmiHeadId = '';

function getOrBuildPpmiGraph(corpus: NewsItem[]): PpmiGraph {
  const headId = corpus[0]?.id || '';
  if (cachedPpmiGraph && cachedPpmiLen === corpus.length && cachedPpmiHeadId === headId) {
    return cachedPpmiGraph;
  }
  const graph = buildPpmiSemanticGraph(corpus, tokenizeQuantText);
  cachedPpmiGraph = graph;
  cachedPpmiLen = corpus.length;
  cachedPpmiHeadId = headId;
  return graph;
}

function scoreBm25WithPpmiExpansion(
  item: Pick<NewsItem, 'title' | 'summary' | 'tags'>,
  titleToks: string[],
  queryTokens: string[],
  expandedTerms: { token: string; weight: number }[],
  corpusIndex: Bm25CorpusIndex
): { exactScore: number; semanticScore: number } {
  if ((queryTokens.length === 0 && expandedTerms.length === 0) || corpusIndex.docCount === 0) {
    return { exactScore: 0, semanticScore: 0 };
  }

  const bodyToks = tokenizeQuantText(`${item.summary || ''} ${(item.tags || []).join(' ')}`);
  const tfMap = new Map<string, number>();
  for (let i = 0; i < titleToks.length; i++) {
    const t = titleToks[i];
    tfMap.set(t, (tfMap.get(t) || 0) + 2.2);
  }
  for (let i = 0; i < bodyToks.length; i++) {
    const t = bodyToks[i];
    tfMap.set(t, (tfMap.get(t) || 0) + 1.0);
  }

  const dl = titleToks.length * 2.2 + bodyToks.length;
  const norm = BM25_K1 * (1 - BM25_B + BM25_B * (dl / Math.max(1, corpusIndex.avgdl * 2.2)));
  const defaultIdf = Math.log(1 + (corpusIndex.docCount + 0.5) / 0.5);

  let exactScore = 0;
  for (let q = 0; q < queryTokens.length; q++) {
    const term = queryTokens[q];
    const tf = tfMap.get(term);
    if (!tf) continue;
    const idf = corpusIndex.idfMap.get(term) ?? defaultIdf;
    exactScore += idf * ((tf * (BM25_K1 + 1)) / (tf + norm));
  }

  let semanticScore = 0;
  for (let e = 0; e < expandedTerms.length; e++) {
    const { token, weight } = expandedTerms[e];
    const tf = tfMap.get(token);
    if (!tf) continue;
    const idf = corpusIndex.idfMap.get(token) ?? defaultIdf;
    semanticScore += 0.42 * weight * idf * ((tf * (BM25_K1 + 1)) / (tf + norm));
  }

  return { exactScore, semanticScore };
}

/**
 * Ranks filtered river items using Okapi BM25 + PPMI Semantic Query Expansion
 * + Exponential Time-Decay (2.5h half-life) + Multi-Wire Corroboration
 * + Bayesian Publisher First-Mover Ledger + 10-D Diagonal LinUCB Contextual Bandit.
 */
export function rankRiverByPriority(
  items: NewsItem[],
  corpusItems: NewsItem[] = items,
  options?: {
    searchQuery?: string;
    nowMs?: number;
    affinityProfile?: UserAffinityProfile;
  }
): QuantRankResult {
  if (!items || items.length === 0) {
    return { rankedItems: [], scoreMap: new Map() };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const sessionBucket = getIstSessionBucket(nowMs);
  const profile = options?.affinityProfile ?? loadAffinityProfile();
  const activeCorpus = corpusItems.length > 0 ? corpusItems : items;
  const corpusIndex = buildBm25CorpusIndex(activeCorpus);
  const ppmiGraph = getOrBuildPpmiGraph(activeCorpus);
  const queryTokens = Array.from(new Set(tokenizeQuantText(options?.searchQuery || '')));
  const hasQuery = queryTokens.length > 0;
  const expandedQueryTerms = hasQuery
    ? expandTokensViaPpmi(queryTokens, ppmiGraph, 5)
    : [];

  const canonicalKeyFn = (src: string) => getPublisherMeta(src).canonicalKey;
  const pubScoopCache = new Map<string, { score: number; isProvenFirstMover: boolean }>();

  const scored = new Array<{
    item: NewsItem;
    rawScore: number;
    displayScore: number;
    reason: string;
    pubMs: number;
  }>(items.length);
  const scoreMap = new Map<string, { score: number; reason: string }>();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const pubMs = new Date(item.publishedAt).getTime() || 0;
    const ageMinutes = pubMs > 0 ? Math.max(0, (nowMs - pubMs) / 60000) : 720;
    const decay = Math.exp(-Math.LN2 * (ageMinutes / PRIORITY_HALF_LIFE_MIN));

    const wireCount = item.velocityWiresCount || 1 + (item.clusteredSources?.length || 0);
    const corroborationScore = Math.log2(1 + wireCount) * 2.4 + (item.isSurge ? 4.0 : 0);
    const urgencyScore = URGENCY_PRIORITY_SCORE[item.urgency] || 0.4;

    const titleToks = tokenizeQuantText(item.title);
    let idfSum = 0;
    for (let t = 0; t < titleToks.length; t++) {
      idfSum += corpusIndex.idfMap.get(titleToks[t]) ?? 0;
    }
    const avgIdfRarity = titleToks.length > 0 ? Math.min(2.2, (idfSum / titleToks.length) * 0.25) : 0;

    const signalCount = item.signalTags?.length || 0;
    const figureCount = Math.min(3, item.extractedFigures?.length || 0);
    const infoDensityScore = signalCount * 1.1 + figureCount * 0.75 + avgIdfRarity;

    const hasWatchlist = Boolean(item.matchedWatchlist && item.matchedWatchlist.length > 0);
    const affinityBoost = computeAffinityBoost(item, profile);
    const watchlistAndAffinityScore = (hasWatchlist ? 3.8 : 0) + affinityBoost;

    let bm25Boost = 0;
    let semanticBoost = 0;
    if (hasQuery) {
      const bm25Res = scoreBm25WithPpmiExpansion(
        item,
        titleToks,
        queryTokens,
        expandedQueryTerms,
        corpusIndex
      );
      bm25Boost = bm25Res.exactScore * 1.85;
      semanticBoost = bm25Res.semanticScore * 1.85;
    }

    let scoopInfo = pubScoopCache.get(item.source);
    if (!scoopInfo) {
      scoopInfo = getPublisherBayesianScoopScore(item.source, canonicalKeyFn);
      pubScoopCache.set(item.source, scoopInfo);
    }

    const tokenAffinityNorm = clampWeight(affinityBoost / 2.2, -1, 1);
    const semanticQuerySim = hasQuery ? Math.min(1, semanticBoost / 3.0) : 0;
    const banditFeatures = extractBanditFeatures(item, {
      tokenAffinityNorm,
      scoopScore: scoopInfo.score,
      semanticQuerySim,
      sessionBucket,
      nowMs,
    });
    const linUcb = scoreStoryWithLinUCB(banditFeatures);
    const scoopBonus = scoopInfo.isProvenFirstMover ? 0.85 : (scoopInfo.score - 0.333) * 1.1;
    const arc = findNarrativeArcForStory(item);
    const hasArcBonus = Boolean(
      arc &&
        (arc.phase === 'OFFICIAL_ACTION' ||
          arc.phase === 'CONTESTED' ||
          arc.daySpanCount >= 2)
    );

    const rawScore =
      (1.0 +
        corroborationScore +
        urgencyScore +
        infoDensityScore +
        watchlistAndAffinityScore +
        bm25Boost +
        semanticBoost +
        scoopBonus +
        (hasArcBonus ? 0.65 : 0) +
        linUcb.total * 0.55) *
      (0.22 + 0.78 * decay);

    const displayScore = Math.min(99, Math.max(1, Math.round(99 * (1 - Math.exp(-rawScore / 8.5)))));

    const reasons: string[] = [];
    if (bm25Boost >= 1.5) reasons.push('BM25');
    if (semanticBoost >= 0.45 && bm25Boost < 1.5) reasons.push('SEMANTIC');
    if (item.isSurge) reasons.push(`${wireCount}W SURGE`);
    else if (wireCount >= 2) reasons.push(`${wireCount}W`);
    if (scoopInfo.isProvenFirstMover) reasons.push('1ST MOVER');
    if (item.urgency === 'flash') reasons.push('FLASH');
    if (hasWatchlist) reasons.push('WATCHLIST');
    if (signalCount > 0) reasons.push(item.signalTags![0]);
    if (reasons.length < 2 && hasArcBonus && arc) {
      reasons.push(`ARC D${arc.daySpanCount}`);
    }
    if (reasons.length < 2 && linUcb.exploreUcb >= 0.14 && banditFeatures[8] >= 0.9) {
      reasons.push('NOVEL');
    }
    if (reasons.length === 0 && affinityBoost >= 0.7) reasons.push('AFFINITY');

    const reasonText =
      reasons.length > 0
        ? `${displayScore} QUANT · ${reasons.slice(0, 2).join(' + ')}`
        : `${displayScore} QUANT`;

    scoreMap.set(item.id, { score: displayScore, reason: reasonText });
    scored[i] = { item, rawScore, displayScore, reason: reasonText, pubMs };
  }

  scored.sort((a, b) => {
    if (b.rawScore !== a.rawScore) return b.rawScore - a.rawScore;
    return b.pubMs - a.pubMs;
  });

  const rankedItems = scored.map((entry) => ({
    ...entry.item,
    quantScore: entry.displayScore,
    quantReason: entry.reason,
  }));

  return { rankedItems, scoreMap };
}
