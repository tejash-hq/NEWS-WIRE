import { NewsItem, NewsCategory, UrgencyLevel, ClusteredSource, SignalTag } from '../types.js';
import {
  classifyStoryCategory,
  getNaiveBayesTrainedDocCount,
  trainCategoryClassifierBatch,
  registerClassifierPpmiExpander,
} from './categoryClassifier.js';
import {
  registerBrainCanonicalKeyFn,
  observeClustersForScoopLedger,
  getLatestPpmiGraph,
  expandTokensViaPpmi,
  computeDeskRegimePulse,
  getPublisherAutonomousTrustScore,
  getPublisherClusterAppearances,
  findNarrativeArcForStory,
  extractSaoEventTuple,
  verifyClusterConsensus,
  predictDownstreamRipples,
} from './livingBrainEngine.js';

registerBrainCanonicalKeyFn((source) => getPublisherMeta(source).canonicalKey);
registerClassifierPpmiExpander((tokens) =>
  expandTokensViaPpmi(tokens, getLatestPpmiGraph(), 5)
);

// Strict English-only script gatekeeper: rejects Devanagari (Hindi), Indic, Arabic, and CJK scripts
export const NON_ENGLISH_SCRIPT_REGEX = /[\u0900-\u097F\u0980-\u0DFF\u0600-\u06FF\u4E00-\u9FFF]/;

export function containsNonEnglishScript(text?: string | null): boolean {
  if (!text) return false;
  return NON_ENGLISH_SCRIPT_REGEX.test(text);
}

export function isEnglishOnlyItem(
  item: Pick<NewsItem, 'title' | 'summary'> & { fullContent?: string }
): boolean {
  if (!item.title || containsNonEnglishScript(item.title)) return false;
  if (item.summary && containsNonEnglishScript(item.summary)) return false;
  if (item.fullContent && containsNonEnglishScript(item.fullContent)) return false;
  return true;
}

const ACADEMIC_JOB_PREFIX_REGEX =
  /^(associate professor|assistant professor|professor of |lecturer in |postdoctoral fellow|faculty position|job opening|hiring for |walk-in interview)\b/i;

const ACADEMIC_JOB_BOARD_REGEX =
  /(professor|chair|dean|fellow) of .*, (university|college|institute) of /i;

const REGIONAL_LANGUAGE_BULLETIN_REGEX =
  /\b(ndtv marathi|abp majha|zee 24 taas|etv telugu|sun news tamil|asianet news malayalam|tv9 marathi|tv9 kannada|kannada headlines|marathi .* headlines)\b/i;

const SCHEDULE_INDEX_STUB_REGEX =
  /\b(full\s+(?:fbs|nfl|nba|ipl|match)\s+schedule|tv\s+schedule|weather\s+forecast\s+for|horoscope\s+today|daily\s+crossword|wordle\s+hints?)\b/i;

const PAID_PR_WIRE_REGEX =
  /\b(pr\s*newswire|prnewswire|business\s*wire|businesswire|globenewswire|globe\s+newswire|accesswire|ein\s*presswire|einpresswire|prweb|prlog|newsfile|cision|openpr|newsvoir|vmpl|pnn|smpl|india\s+pr\s+distribution|pr\s+distribution|paid\s+press\s+release|press\s+release\s+wire|brand\s*wire|brand\s+connect|sponsored\s+content|partner\s+content|ani\s+pr|pti\s+pr)\b/i;

const ROUTINE_MICRO_FILING_REGEX =
  /\b(loss\s+of\s+share\s+certificates?|duplicate\s+share\s+certificates?|issue\s+of\s+duplicate\s+share|closure\s+of\s+trading\s+window|trading\s+window\s+closure|intimation\s+of\s+board\s+meeting|outcome\s+of\s+board\s+meeting|postal\s+ballot\s+notice|scrutinizer'?s?\s+report|corrigendum\s+to\s+notice|newspaper\s+(?:publication|advertisement)|reg(?:ulation|\.)?\s*30\b|reg(?:ulation|\.)?\s*39\s*\(3\)|investor\s+presentation|earnings\s+call\s+transcript|schedule\s+of\s+analyst|analyst\s*\/?\s*institutional\s+investor\s+meet|esop\s+allotment|allotment\s+of\s+esop|record\s+date\s+intimation|agm\s*\/?\s*egm\s+notice|compliance\s+certificate|secretarial\s+compliance|shareholding\s+pattern|statement\s+of\s+deviation|related\s+party\s+transactions?)\b/i;

const BLOCKED_NON_AUTHENTIC_SOURCE_REGEX =
  /\b(hacker\s+news|hnrss|reddit|slashdot|quora|medium|substack|pinkvilla|bollywood\s+hungama|bollywoodhungama|bollywoodlife|bollywoodshaadis|etimes|bombay\s+times|ht\s+city|news18\s+showsha|showsha|koimoi|filmfare|filmibeat|tellychakkar|telly\s+updates|india\s+forums|zoom(?:\s+tv)?|spotboye|lehren|instant\s+bollywood|viral\s+bhayani|manav\s+manglani|galatta|behindwoods|indiaglitz|cinejosh|mirchi9|greatandhra|gulte|tupaki|123telugu|tollywood\.net|ottplay|masala\.com|mensxp|idiva|scoopwhoop|hauterrfly|popxo|curly\s+tales|missmalini|tmz|page\s+six|daily\s+mail|dailymail|the\s+sun|the\s+mirror|daily\s+mirror|daily\s+star|daily\s+express|metro\.co\.uk|ok!\s*magazine|us\s+weekly|in\s+touch\s+weekly|life\s*&\s*style|star\s+magazine|national\s+enquirer|e!\s*online|e!\s*news|people(?:\s+magazine)?|just\s+jared|perez\s+hilton|perezhilton|radaronline|mediatakeout|the\s+shade\s+room|deuxmoi|popcrave|pop\s+base|buzzfeed|bored\s+panda|ladbible|unilad|cheezburger|screenrant|cbr|collider|we\s+got\s+this\s+covered|giant\s+freakin\s+robot|inside\s+the\s+magic|dexerto|sportskeeda|essentiallysports|soapcentral|cheatsheet|nicki\s+swift|the\s+list|looper|hello!\s*magazine|grazia|cosmopolitan|glamour|elle|teen\s+vogue|republic\s+world|dailyhunt|newscord|msn|aol|newsbreak|smartnews|flipboard|inshorts|opindia|siasat|hans\s+india|rising\s+kashmir|free\s*press\s*journal|freepressjournal|oneindia|latestly|india\.com|abp\s+live|news24online|zeenews|zee\s+news|dna\s+india|times\s+now|multibagg|quantisnow|traders\s+union|fxempire|fxstreet|simply\s+wall\s+st|stocktwits|benzinga|zacks|motley\s+fool|insider\s+monkey|guru\s+focus|tipranks|investorplace|24\/7\s*wall\s*st|finbold|ambcrypto|coingape|cryptopotato|u\.today|beincrypto|watchguru|watcher\.guru|kalkine|equitymaster|trade\s+brains|goodreturns|bankbazaar|paisabazaar|military\s+watch\s+magazine|thefact\.ng)\b/i;

const RAW_URL_SOURCE_REGEX = /^https?:\/\//i;
const BARE_DOMAIN_SOURCE_REGEX = /^[a-z0-9.-]+\.[a-z]{2,6}(?:\/.*)?$/i;

function normalizeSourceForGate(rawSource: string): string {
  return rawSource
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/.*$/, '')
    .trim();
}

const CELEBRITY_GOSSIP_HEADLINE_REGEX =
  /\b(dating\s+rumou?rs?|divorce\s+rumou?rs?|break-?up\s+rumou?rs?|engagement\s+rumou?rs?|pregnancy\s+rumou?rs?|rumou?red\s+(?:boyfriend|girlfriend|partner|beau)|spotted\s+(?:at\s+airport|outside\s+gym|on\s+dinner\s+date)|airport\s+look|gym\s+look|ootd\b|paparazzi|papped\b|netizens\s+(?:troll|slam|roast|react|can't\s+keep\s+calm)|gets\s+brutally\s+trolled|shuts\s+down\s+trolls|breaks\s+silence\s+on\s+(?:divorce|dating|trolling|breakup)|wardrobe\s+malfunction|oops\s+moment|steamy\s+scenes?|bold\s+avatar|bikini\s+pics?|drops\s+jaw-?dropping\s+photos|bigg\s+boss\s+\d*|khatron\s+ke\s+khiladi|splitsvilla|roadies|koffee\s+with\s+karan|love\s+island|kardashians?|jenner|royal\s+feud|meghan\s+markle\s+and\s+prince\s+harry)\b/i;

const AFFILIATE_DEAL_OR_GOSSIP_SPAM_REGEX =
  /\b(check\s+(?:the\s+)?deals?|big\s+price\s+cut|massive\s+price\s+cut|gets\s+(?:rs\.?|₹|\$)?\s*[\d,]+\s+(?:discount|price\s+cut|off)|available\s+(?:below|under)\s+(?:rs\.?|₹)\s*[\d,]+|flipkart\s+sale|amazon\s+(?:sale|deal|great\s+indian)|bank\s+offers?\s+and\s+discounts?|best\s+smartphones?\s+under|top\s+\d+\s+(?:phones|laptops|deals)|how\s+to\s+buy\s+online|coupon\s+code|promo\s+code)\b/i;

const BUYING_GUIDE_LISTICLE_REGEX =
  /\b(?:these\s+\d+\s+(?:portable|best|top|budget|affordable|must-have|smart)\b|can\s+come\s+in\s+handy\s+for\b|buying\s+guide\s*:|best\s+(?:tyre\s+inflators?|air\s+purifiers?|earbuds|smartwatches|power\s+banks?|trimmers?|vacuums?)\s+(?:under|in\s+india|for)\b|worth\s+buying\s+in\s+\d{4}\b)/i;

const PORTAL_SECTION_SUFFIX_REGEX =
  /(?:\(HT Tech\)|\(HT Lifestyle\)|News|LiveMint|India Today|Times of India)$/i;

const RAW_SOCIAL_LEAK_REGEX =
  /^(?:>\s*|top\s+comment\s+on\s+|watch:\s*netizens\s+|netizens\s+react)|\b(fuck|shit|bitch|asshole)\b/i;

const STRUCTURAL_ROUNDUP_DIGEST_REGEX =
  /:\s*(?:everything\s+from\b.+\bto\b|[^:]{0,60}\b(?:top\s+\d+\s+stories|news\s+wrap|daily\s+digest)\b)|\b(?:news\s+wrap|daily\s+digest)\b\s*(?:$|:)/i;

const ACTION_OR_CONNECTOR_CUE_REGEX =
  /\b(wins?|loses?|lost|beats?|cuts?|hikes?|raises?|drops?|falls?|fell|jumps?|surges?|soars?|slumps?|dives?|plunges?|rises?|rose|hits?|tops?|sets?|bans?|approves?|clears?|launches?|unveils?|opens?|closes?|halted?|halts?|dies|dead|killed|kills|warns?|urges?|vows?|calls?|backs?|blocks?|seeks?|plans?|eyes?|signs?|seals?|reports?|posts?|nets?|misses?|flags?|probes?|arrests?|held|charged?|faces?|joins?|exits?|quits?|steps|named|elected|ordered|orders?|rules?|ruling|grants?|denies?|rejects?|delays?|extends?|agrees?|reaches?|announces?|confirms?|reveals?|exposes?|sparks?|triggers?|says?|said|tells?|told|asks?|asked|to|in|on|at|for|with|over|after|amid|from|into|near|by|as|vs|is|are|was|were|has|have|had|will|may|can|could|should|not|no|new|set|get|got|sees?|seen|gets?|makes?|made|takes?|took|gives?|gave|moves?|holds?|keeps?|leads?|ends?|begins?|starts?|stops?|sues?|sells?|sold|buys?|bought|pays?|paid|earns?|grows?|grew|adds?|slashes?|boosts?|lifts?|pushes?|pulls?)\b/i;

/**
 * Strips trailing " - Publisher" or " | Publisher" attribution suffixes when
 * the suffix is 2–45 characters (or up to 55 chars for known portal section pipe
 * suffixes such as "| Technology News (HT Tech)") and the remaining headline is non-empty.
 */
export function stripTrailingPublisherSuffix(rawTitle: string): string {
  const normalized = (rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  const dashIdx = normalized.lastIndexOf(' - ');
  const pipeIdx = normalized.lastIndexOf(' | ');
  const sepIdx = Math.max(dashIdx, pipeIdx);
  if (sepIdx > 0) {
    const prefix = normalized.slice(0, sepIdx).trim();
    const suffix = normalized.slice(sepIdx + 3).trim();
    const isPortalPipeSuffix =
      sepIdx === pipeIdx && PORTAL_SECTION_SUFFIX_REGEX.test(suffix);
    const isRawUrlOrDomainSuffix =
      RAW_URL_SOURCE_REGEX.test(suffix) || BARE_DOMAIN_SOURCE_REGEX.test(suffix);
    const maxLen = isPortalPipeSuffix || isRawUrlOrDomainSuffix ? 55 : 45;
    if (prefix.length > 0 && suffix.length >= 2 && suffix.length <= maxLen) {
      return prefix;
    }
  }
  return normalized;
}

/**
 * Universal gatekeeper that rejects non-English scripts, syndicated university/corporate
 * job listings, regional-language video bulletins, schedule/index stubs, verbless
 * location/section titles, and sub-4-word / <22-char stubs across all feeds.
 */
/**
 * Fast O(L) Shannon entropy & lexical information-density check to drop
 * repetitive low-entropy stubs, keyword-stuffed spam, and bare Title-Case index labels.
 */
function hasEditorialInformationDensity(strippedTitle: string): boolean {
  const lower = strippedTitle.toLowerCase();
  const len = lower.length;
  if (len === 0) return false;

  // 1. Character Shannon entropy H = -sum(p * log2(p))
  const charCounts = new Map<string, number>();
  for (let i = 0; i < len; i++) {
    const ch = lower[i];
    charCounts.set(ch, (charCounts.get(ch) || 0) + 1);
  }
  let entropy = 0;
  for (const count of charCounts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  if (entropy < 3.35) return false;

  // 2. Unique-word ratio for >= 6 words (reject repetitive keyword-stuffed SEO spam)
  const rawWords = strippedTitle.split(/\s+/).filter(Boolean);
  if (rawWords.length >= 6) {
    const uniqueWords = new Set<string>();
    for (let i = 0; i < rawWords.length; i++) {
      uniqueWords.add(rawWords[i].toLowerCase().replace(/[^a-z0-9]/g, ''));
    }
    if (uniqueWords.size / rawWords.length < 0.52) return false;
  }

  // 3. Pure Title-Case label/index stub check (<= 5 words, all capitalized, no digits/punct/verbs)
  if (
    rawWords.length <= 5 &&
    !/\d/.test(strippedTitle) &&
    !/[:—–?]/.test(strippedTitle) &&
    !ACTION_OR_CONNECTOR_CUE_REGEX.test(strippedTitle) &&
    rawWords.every((w) => /^[A-Z]/.test(w))
  ) {
    return false;
  }

  return true;
}

export function isValidEditorialNewsItem(
  item: Pick<NewsItem, 'title' | 'summary'> & { fullContent?: string; source?: string }
): boolean {
  if (!isEnglishOnlyItem(item)) return false;
  if (item.source) {
    const trimmedSource = item.source.trim();
    const normalizedSource = normalizeSourceForGate(trimmedSource);
    if (
      RAW_URL_SOURCE_REGEX.test(trimmedSource) ||
      PAID_PR_WIRE_REGEX.test(trimmedSource) ||
      BLOCKED_NON_AUTHENTIC_SOURCE_REGEX.test(trimmedSource) ||
      BLOCKED_NON_AUTHENTIC_SOURCE_REGEX.test(normalizedSource)
    ) {
      return false;
    }
  }
  if (PAID_PR_WIRE_REGEX.test(item.title || '') || PAID_PR_WIRE_REGEX.test(item.summary || '')) {
    return false;
  }
  const stripped = stripTrailingPublisherSuffix(item.title || '');
  if (stripped.length < 22) return false;
  if (
    ROUTINE_MICRO_FILING_REGEX.test(stripped) ||
    ROUTINE_MICRO_FILING_REGEX.test(item.title || '') ||
    CELEBRITY_GOSSIP_HEADLINE_REGEX.test(stripped) ||
    CELEBRITY_GOSSIP_HEADLINE_REGEX.test(item.title || '') ||
    CELEBRITY_GOSSIP_HEADLINE_REGEX.test(item.summary || '') ||
    AFFILIATE_DEAL_OR_GOSSIP_SPAM_REGEX.test(stripped) ||
    AFFILIATE_DEAL_OR_GOSSIP_SPAM_REGEX.test(item.title || '') ||
    BUYING_GUIDE_LISTICLE_REGEX.test(stripped) ||
    BUYING_GUIDE_LISTICLE_REGEX.test(item.title || '') ||
    BUYING_GUIDE_LISTICLE_REGEX.test(item.summary || '') ||
    RAW_SOCIAL_LEAK_REGEX.test(stripped) ||
    RAW_SOCIAL_LEAK_REGEX.test(item.title || '') ||
    STRUCTURAL_ROUNDUP_DIGEST_REGEX.test(stripped) ||
    STRUCTURAL_ROUNDUP_DIGEST_REGEX.test(item.title || '')
  ) {
    return false;
  }
  const words = stripped.split(/\s+/).filter(Boolean);
  if (words.length < 4) return false;
  if (ACADEMIC_JOB_PREFIX_REGEX.test(stripped) || ACADEMIC_JOB_BOARD_REGEX.test(stripped)) {
    return false;
  }
  if (REGIONAL_LANGUAGE_BULLETIN_REGEX.test(stripped)) {
    return false;
  }
  if (SCHEDULE_INDEX_STUB_REGEX.test(stripped)) {
    return false;
  }
  if (
    words.length <= 4 &&
    !words.some((w) => /^[a-z]{2,}$/.test(w)) &&
    !ACTION_OR_CONNECTOR_CUE_REGEX.test(stripped)
  ) {
    return false;
  }
  if (!hasEditorialInformationDensity(stripped)) {
    return false;
  }
  return true;
}

export interface PublisherMeta {
  canonicalKey: string;
  dotColor: string;
  borderColor: string;
  bgTint: string;
  labelColor: string;
}

export function getPublisherMeta(source: string): PublisherMeta {
  const s = (source || 'Wire').toLowerCase();

  if (s.includes('sebi')) {
    return {
      canonicalKey: 'sebi',
      dotColor: '#F43F5E',
      borderColor: 'rgba(244, 63, 94, 0.45)',
      bgTint: 'rgba(244, 63, 94, 0.10)',
      labelColor: '#FDA4AF',
    };
  }
  if (s.includes('pib')) {
    return {
      canonicalKey: 'pib',
      dotColor: '#6366F1',
      borderColor: 'rgba(99, 102, 241, 0.45)',
      bgTint: 'rgba(99, 102, 241, 0.10)',
      labelColor: '#A5B4FC',
    };
  }
  if (s.includes('businessline') || s.includes('business line')) {
    return {
      canonicalKey: 'hindu-businessline',
      dotColor: '#38BDF8',
      borderColor: 'rgba(56, 189, 248, 0.35)',
      bgTint: 'rgba(56, 189, 248, 0.08)',
      labelColor: '#7DD3FC',
    };
  }
  if (s.includes('the hindu') || s.includes('hindu')) {
    return {
      canonicalKey: 'the-hindu',
      dotColor: '#3B82F6',
      borderColor: 'rgba(59, 130, 246, 0.35)',
      bgTint: 'rgba(59, 130, 246, 0.08)',
      labelColor: '#93C5FD',
    };
  }
  if (s.includes('times of india') || s === 'toi' || s.startsWith('toi ')) {
    return {
      canonicalKey: 'times-of-india',
      dotColor: '#EF4444',
      borderColor: 'rgba(239, 68, 68, 0.35)',
      bgTint: 'rgba(239, 68, 68, 0.08)',
      labelColor: '#FCA5A5',
    };
  }
  if (s.includes('ndtv profit')) {
    return {
      canonicalKey: 'ndtv-profit',
      dotColor: '#FB923C',
      borderColor: 'rgba(251, 146, 60, 0.40)',
      bgTint: 'rgba(251, 146, 60, 0.08)',
      labelColor: '#FDBA74',
    };
  }
  if (s.includes('ndtv')) {
    return {
      canonicalKey: 'ndtv',
      dotColor: '#F97316',
      borderColor: 'rgba(249, 115, 22, 0.35)',
      bgTint: 'rgba(249, 115, 22, 0.08)',
      labelColor: '#FDBA74',
    };
  }
  if (s.includes('moneycontrol')) {
    return {
      canonicalKey: 'moneycontrol',
      dotColor: '#10B981',
      borderColor: 'rgba(16, 185, 129, 0.35)',
      bgTint: 'rgba(16, 185, 129, 0.08)',
      labelColor: '#6EE7B7',
    };
  }
  if (s.includes('livemint') || s.includes('mint')) {
    return {
      canonicalKey: 'livemint',
      dotColor: '#F59E0B',
      borderColor: 'rgba(245, 158, 11, 0.35)',
      bgTint: 'rgba(245, 158, 11, 0.08)',
      labelColor: '#FCD34D',
    };
  }
  if (s.includes('reuters')) {
    return {
      canonicalKey: 'reuters',
      dotColor: '#FB923C',
      borderColor: 'rgba(251, 146, 60, 0.35)',
      bgTint: 'rgba(251, 146, 60, 0.08)',
      labelColor: '#FED7AA',
    };
  }
  if (s.includes('economic times') || s.startsWith('et ')) {
    return {
      canonicalKey: 'economic-times',
      dotColor: '#EAB308',
      borderColor: 'rgba(234, 179, 8, 0.32)',
      bgTint: 'rgba(234, 179, 8, 0.07)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('cnbc')) {
    return {
      canonicalKey: 'cnbc',
      dotColor: '#06B6D4',
      borderColor: 'rgba(6, 182, 212, 0.32)',
      bgTint: 'rgba(6, 182, 212, 0.07)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('indian express')) {
    return {
      canonicalKey: 'indian-express',
      dotColor: '#F43F5E',
      borderColor: 'rgba(244, 63, 94, 0.32)',
      bgTint: 'rgba(244, 63, 94, 0.07)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('bbc')) {
    return {
      canonicalKey: 'bbc',
      dotColor: '#DC2626',
      borderColor: 'rgba(220, 38, 38, 0.32)',
      bgTint: 'rgba(220, 38, 38, 0.07)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('bloomberg')) {
    return {
      canonicalKey: 'bloomberg',
      dotColor: '#A855F7',
      borderColor: 'rgba(168, 85, 247, 0.35)',
      bgTint: 'rgba(168, 85, 247, 0.08)',
      labelColor: '#D8B4FE',
    };
  }
  if (s.includes('financial times') || s === 'ft') {
    return {
      canonicalKey: 'financial-times',
      dotColor: '#F472B6',
      borderColor: 'rgba(244, 114, 182, 0.32)',
      bgTint: 'rgba(244, 114, 182, 0.07)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('wall street') || s.includes('wsj')) {
    return {
      canonicalKey: 'wsj',
      dotColor: '#94A3B8',
      borderColor: 'rgba(148, 163, 184, 0.35)',
      bgTint: 'rgba(148, 163, 184, 0.08)',
      labelColor: '#E2E8F0',
    };
  }
  if (s.includes('business standard')) {
    return {
      canonicalKey: 'business-standard',
      dotColor: '#FB7185',
      borderColor: 'rgba(251, 113, 133, 0.32)',
      bgTint: 'rgba(251, 113, 133, 0.07)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('inc42')) {
    return {
      canonicalKey: 'inc42',
      dotColor: '#F97316',
      borderColor: 'rgba(249, 115, 22, 0.32)',
      bgTint: 'rgba(249, 115, 22, 0.07)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('phys.org') || s.includes('space.com')) {
    return {
      canonicalKey: s.includes('space') ? 'space-com' : 'phys-org',
      dotColor: '#818CF8',
      borderColor: 'rgba(129, 140, 248, 0.35)',
      bgTint: 'rgba(129, 140, 248, 0.08)',
      labelColor: '#C7D2FE',
    };
  }
  if (s.includes('yahoo finance') || s.includes('investing.com') || s.includes('marketwatch')) {
    return {
      canonicalKey: s.includes('yahoo') ? 'yahoo-finance' : s.includes('investing') ? 'investing-com' : 'marketwatch',
      dotColor: '#22C55E',
      borderColor: 'rgba(34, 197, 94, 0.32)',
      bgTint: 'rgba(34, 197, 94, 0.07)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('rbi')) {
    return {
      canonicalKey: 'rbi',
      dotColor: '#F43F5E',
      borderColor: 'rgba(244, 63, 94, 0.45)',
      bgTint: 'rgba(244, 63, 94, 0.10)',
      labelColor: '#FDA4AF',
    };
  }
  if (s.includes('financial express')) {
    return {
      canonicalKey: 'financial-express',
      dotColor: '#14B8A6',
      borderColor: 'rgba(20, 184, 166, 0.35)',
      bgTint: 'rgba(20, 184, 166, 0.08)',
      labelColor: '#99F6E4',
    };
  }
  if (s.includes('nikkei') || s.includes('barron') || s.includes('seeking alpha')) {
    return {
      canonicalKey: s.includes('nikkei') ? 'nikkei-asia' : 'barrons-sa',
      dotColor: '#38BDF8',
      borderColor: 'rgba(56, 189, 248, 0.35)',
      bgTint: 'rgba(56, 189, 248, 0.08)',
      labelColor: '#BAE6FD',
    };
  }
  if (s.includes('nytimes') || s.includes('new york times') || s.includes('ap news') || s.includes('associated press')) {
    return {
      canonicalKey: s.includes('ap') ? 'ap-news' : 'nytimes',
      dotColor: '#E2E8F0',
      borderColor: 'rgba(226, 232, 240, 0.35)',
      bgTint: 'rgba(226, 232, 240, 0.08)',
      labelColor: '#F1F5F9',
    };
  }
  if (s.includes('hindustan times') || s.includes('deccan herald') || s.includes('scroll') || s.includes('the wire')) {
    return {
      canonicalKey: s.includes('hindustan')
        ? 'hindustan-times'
        : s.includes('deccan')
        ? 'deccan-herald'
        : s.includes('scroll')
        ? 'scroll-in'
        : 'the-wire',
      dotColor: '#60A5FA',
      borderColor: 'rgba(96, 165, 250, 0.32)',
      bgTint: 'rgba(96, 165, 250, 0.08)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('npr') || s.includes('dw ') || s.includes('france 24') || s.includes('scmp')) {
    return {
      canonicalKey: s.includes('npr')
        ? 'npr'
        : s.includes('dw')
        ? 'dw-news'
        : s.includes('france')
        ? 'france-24'
        : 'scmp',
      dotColor: '#38BDF8',
      borderColor: 'rgba(56, 189, 248, 0.32)',
      bgTint: 'rgba(56, 189, 248, 0.07)',
      labelColor: '#CBD5E1',
    };
  }
  if (s.includes('venturebeat') || s.includes('mit tech') || s.includes('entrackr') || s.includes('sciencedaily')) {
    return {
      canonicalKey: s.includes('venturebeat')
        ? 'venturebeat'
        : s.includes('mit')
        ? 'mit-tech-review'
        : s.includes('entrackr')
        ? 'entrackr'
        : 'sciencedaily',
      dotColor: '#A78BFA',
      borderColor: 'rgba(167, 139, 250, 0.35)',
      bgTint: 'rgba(167, 139, 250, 0.08)',
      labelColor: '#DDD6FE',
    };
  }

  if (s.includes('nse filings') || s.includes('nseindia')) {
    return {
      canonicalKey: 'nse-filings',
      dotColor: '#06B6D4',
      borderColor: 'rgba(6, 182, 212, 0.42)',
      bgTint: 'rgba(16, 185, 129, 0.10)',
      labelColor: '#67E8F9',
    };
  }
  if (s.includes('bse notices') || s.includes('bseindia')) {
    return {
      canonicalKey: 'bse-notices',
      dotColor: '#F59E0B',
      borderColor: 'rgba(245, 158, 11, 0.42)',
      bgTint: 'rgba(249, 115, 22, 0.10)',
      labelColor: '#FCD34D',
    };
  }
  if (s.includes('federal reserve')) {
    return {
      canonicalKey: 'federal-reserve',
      dotColor: '#8B5CF6',
      borderColor: 'rgba(139, 92, 246, 0.45)',
      bgTint: 'rgba(244, 63, 94, 0.10)',
      labelColor: '#C4B5FD',
    };
  }
  if (s.includes('ecb official') || /\becb\b/.test(s)) {
    return {
      canonicalKey: 'ecb',
      dotColor: '#3B82F6',
      borderColor: 'rgba(59, 130, 246, 0.42)',
      bgTint: 'rgba(59, 130, 246, 0.10)',
      labelColor: '#93C5FD',
    };
  }
  if (s.includes('india today')) {
    return {
      canonicalKey: 'india-today',
      dotColor: '#EF4444',
      borderColor: 'rgba(239, 68, 68, 0.35)',
      bgTint: 'rgba(239, 68, 68, 0.08)',
      labelColor: '#FCA5A5',
    };
  }
  if (s.includes('news18')) {
    return {
      canonicalKey: 'news18',
      dotColor: '#E11D48',
      borderColor: 'rgba(225, 29, 72, 0.35)',
      bgTint: 'rgba(245, 158, 11, 0.08)',
      labelColor: '#FDA4AF',
    };
  }

  return {
    canonicalKey: s.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'wire',
    dotColor: '#64748B',
    borderColor: 'var(--border-subtle)',
    bgTint: 'var(--bg-subtle)',
    labelColor: 'var(--text-secondary)',
  };
}

// Known-editorial canonical source registry seeded automatically from getPublisherMeta
// and expanded dynamically at runtime by direct non-Google-News RSS feeds seen in the river.
const VERIFIED_EDITORIAL_CANONICAL_SOURCES = new Set<string>([
  'sebi',
  'pib',
  'hindu-businessline',
  'the-hindu',
  'times-of-india',
  'ndtv-profit',
  'ndtv',
  'moneycontrol',
  'livemint',
  'reuters',
  'economic-times',
  'cnbc',
  'indian-express',
  'bbc',
  'bloomberg',
  'financial-times',
  'wsj',
  'business-standard',
  'inc42',
  'space-com',
  'phys-org',
  'yahoo-finance',
  'investing-com',
  'marketwatch',
  'rbi',
  'financial-express',
  'nikkei-asia',
  'barrons-sa',
  'ap-news',
  'nytimes',
  'hindustan-times',
  'deccan-herald',
  'scroll-in',
  'the-wire',
  'npr',
  'dw-news',
  'france-24',
  'scmp',
  'venturebeat',
  'mit-tech-review',
  'entrackr',
  'sciencedaily',
  'nse-filings',
  'bse-notices',
  'federal-reserve',
  'ecb',
  'india-today',
  'news18',
]);
const MAX_VERIFIED_EDITORIAL_SOURCES = 600;

// Strict high-impact FLASH classification:
// Only genuine high-impact dispatches (major court rulings, RBI/SEBI/central bank policy moves,
// geopolitical escalations, major launches/disasters) receive 'flash'.
const FLASH_PATTERNS: RegExp[] = [
  // Major Court Rulings
  /\b(supreme court|constitution bench|high court|cji|chief justice)\b.*\b(verdict|ruling|strikes down|quashes|stays|upholds|convicts|acquits|orders|grants bail|rejects bail|notice|landmark)\b/i,
  /\b(verdict|landmark ruling|strikes down|quashes|stay order)\b.*\b(supreme court|high court|tribunal|nclt)\b/i,

  // RBI / SEBI / Central Bank / Macro Policy & Market Shock
  /\b(rbi|reserve bank|mpc|federal reserve|fed|ecb|bank of england|boj)\b.*\b(rate cut|rate hike|repo rate|holds rates|interest rate|policy|liquidity|directive|bans|bars|penalty|monetary policy)\b/i,
  /\b(sebi|sec|cci|ministry of finance|union cabinet|gst council)\b.*\b(ban|bans|bars|order|circular|penalty|approves|ratifies|reform|overhaul|tariff|duty|tax|bill)\b/i,
  /\b(sensex|nifty|nasdaq|dow|s&p 500)\b.*\b(crashes|plunges|tumbles|circuit breaker|record high|all-time high|slumps|bloodbath)\b/i,
  /\b(central banks?)\b.*\b(liquidity|rate|emergency|coordinate|facility)\b/i,

  // Geopolitical Escalations & Security
  /\b(airstrike|airstrikes|missile strike|missiles fired|ceasefire|declares war|war escalat|nuclear alert|nuclear strike|military strike|border clash|troops deployed|terror attack|assassination|coup|martial law|sanctions imposed|embargo|hostage crisis)\b/i,
  /\b(iran|israel|gaza|ukraine|russia|china|taiwan|pakistan|north korea|nato)\b.*\b(strike|strikes|missile|attack|ceasefire|invasion|sanctions|retaliat|escalation|troops)\b/i,

  // Major Launches, Breakthroughs & Disasters
  /\b(isro|nasa|spacex|esa)\b.*\b(launch|launches|orbital insertion|liftoff|mission|splashdown|docking|moon|mars|satellite)\b/i,
  /\b(earthquake|tsunami|cyclone|hurricane|typhoon|wildfire|flood alert|red alert|landslide|volcano|plane crash|aircraft crash|train derail|rail accident|mass casualty|explosion|blast|nationwide outage|blackout|emergency declared)\b/i,
];

const DEVELOPING_PATTERNS: RegExp[] = [
  /\b(breaking|urgent|alert|developing|parliament|lok sabha|rajya sabha|election commission|inflation|gdp|rupee|ipo|merger|acquisition|antitrust|cyberattack|data breach|zero-day|strike|protest|summit|treaty|trade pact)\b/i,
];

const LOW_URGENCY_EXCLUSIONS: RegExp[] = [
  /\b(horoscope|astrology|box office|trailer|teaser|celebrity|gossip|fashion|recipe|lifestyle|quiz|wordle|crossword|fantasy xi|dream11|playing xi|match preview|how to watch|live streaming|birthdays|viral video|meme|bigg boss|net worth)\b/i,
];

export function classifyStrictUrgency(
  title: string,
  summary: string = '',
  category?: NewsCategory,
  originalUrgency?: UrgencyLevel
): UrgencyLevel {
  const combined = `${title} ${summary}`.trim();

  if (LOW_URGENCY_EXCLUSIONS.some((rx) => rx.test(combined))) {
    return 'standard';
  }

  if (FLASH_PATTERNS.some((rx) => rx.test(combined))) {
    return 'flash';
  }

  if (category === 'entertainment' || category === 'sports') {
    return originalUrgency === 'bulletin' ? 'bulletin' : 'standard';
  }

  if (DEVELOPING_PATTERNS.some((rx) => rx.test(combined))) {
    return 'developing';
  }

  if (originalUrgency === 'bulletin') {
    return 'bulletin';
  }

  return 'standard';
}

/**
 * Re-classify legacy ('culture', 'finance') and cached items using the shared
 * weighted classifier so existing snapshots and wires route cleanly.
 */
export function normalizeCategory(
  item: Pick<NewsItem, 'category' | 'source' | 'title' | 'summary' | 'location'> & {
    subCategory?: string;
    feedId?: string;
  }
): NewsCategory {
  return classifyStoryCategory({
    title: item.title,
    summary: item.summary,
    defaultCat: item.category,
    source: item.source,
    subCategory: item.subCategory,
    location: item.location,
    feedId: item.feedId,
  }).category;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after',
  'amid', 'about', 'under', 'above', 'more', 'than', 'will', 'have', 'has', 'had',
  'been', 'being', 'were', 'was', 'are', 'not', 'but', 'all', 'its', 'their', 'our',
  'your', 'his', 'her', 'who', 'what', 'when', 'where', 'why', 'how', 'can', 'may',
  'could', 'would', 'should', 'says', 'said', 'say', 'report', 'reports', 'reported',
  'news', 'live', 'updates', 'update', 'latest', 'breaking', 'watch', 'video', 'today',
  'just', 'now', 'new', 'first', 'next', 'top', 'big', 'key', 'here', 'know', 'check',
  'out', 'off', 'back', 'down', 'near', 'still', 'also', 'very', 'much', 'most', 'some',
  'such', 'only', 'then', 'them', 'they', 'there', 'these', 'those', 'while', 'during',
  'between', 'through', 'against', 'before', 'since', 'until', 'without', 'within',
  'india', 'indian', 'global', 'world', 'story', 'full', 'details', 'ahead', 'set',
  'percent', 'pct',
]);

const IMPORTANT_SHORT_TOKENS = new Set([
  'ai', 'ev', 'uk', 'us', 'un', 'eu', 'f1', 'pm', 'cm', 'it', 'sc', 'hc', 'ed', 'cbi',
  'rbi', 'sebi', 'gst', 'upi', 'ipo', 'gdp', 'fed', 'ecb', 'imf', 'wto', 'oil', 'war', 'pib',
  'q1', 'q2', 'q3', 'q4', 'supremecourt', 'reporate',
]);

const PROTECTED_COMPOUND_TOKENS = new Set(['supremecourt', 'reporate', 'policyrate']);

const HUB_TOKENS = new Set([
  'nifty', 'sensex', 'market', 'markets', 'stock', 'stocks', 'share', 'shares',
  'rupee', 'bank', 'banks', 'govt', 'government', 'governments', 'minister', 'ministers',
  'court', 'courts', 'police', 'company', 'companies', 'firm', 'firms', 'result', 'results',
  'profit', 'profits', 'revenue', 'revenues', 'price', 'prices', 'rate', 'rates',
  'policy', 'china', 'russia', 'us', 'trump', 'modi', 'chennai', 'mumbai', 'delhi',
  'university', 'college', 'institute', 'professor', 'department', 'festival', 'museum',
  'award', 'awards', 'tourism', 'promotes', 'promote', 'unveils', 'unveil',
  'clarifies', 'clarify', 'questions', 'question',
]);

const MARKET_RALLY_VERBS =
  /\b(jumps?|surges?|rallies|rally|gains?|rebounds?|soars?|climbs?|hits\s+high|up\s+\d)\b/i;
const MARKET_SELLOFF_VERBS =
  /\b(falls?|plunges?|slumps?|tumbles?|crashes?|drops?|slides?|sheds?|plummets?|down\s+\d)\b/i;
const MARKET_DOMAIN_CUES =
  /\b(nifty|sensex|bank\s+nifty|nasdaq|dow|s&p|stocks?|shares?|market|equities|rupee|index|indices|earnings|profit|q[1-4])\b/i;

const RATE_DOMAIN_CUES = /\b(rbi|mpc|fed|fomc|ecb|boj|repo\s*rate|interest\s*rate|policy\s*rate)\b/i;
const RATE_CUT_VERBS = /\b(cuts?|slash(?:es)?|lowers?|eases?|reduces?)\b/i;
const RATE_HIKE_VERBS = /\b(hikes?|raises?|increases?|lifts?|tightens?)\b/i;
const RATE_HOLD_VERBS = /\b(holds?|keeps?|leaves?|maintains?|unchanged|steady|pause[sd]?)\b/i;

function normalizeHeadlinePhrases(rawTitle: string): string {
  let s = rawTitle
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/\breserve bank of india\b/g, 'rbi')
    .replace(/\breserve bank\b/g, 'rbi')
    .replace(/\bsecurities and exchange board(?: of india)?\b/g, 'sebi')
    .replace(/\bsupreme court\b/g, 'supremecourt')
    .replace(/\bfederal reserve\b|\bus fed\b/g, 'fed')
    .replace(/\bchief minister\b/g, 'cm')
    .replace(/\bprime minister\b/g, 'pm')
    .replace(/\bfirst quarter\b|\b1st quarter\b/g, 'q1')
    .replace(/\bsecond quarter\b|\b2nd quarter\b/g, 'q2')
    .replace(/\bthird quarter\b|\b3rd quarter\b/g, 'q3')
    .replace(/\bfourth quarter\b|\b4th quarter\b/g, 'q4')
    .replace(/\bartificial intelligence\b/g, 'ai')
    .replace(/\belectric vehicles?\b/g, 'ev');

  // Normalize legal 'SC' (avoid turning e.g. SC/ST or US SC lightly; legal context cue check)
  if (/\b(verdict|bench|bail|court|plea|petition|justice|cji|notice|order|stay|quash|judg?ment)\b/i.test(s)) {
    s = s.replace(/\bsc\b/g, 'supremecourt');
  }

  // Normalize policy/interest rate & monetary status-quo synonyms alongside central bank cues
  if (/\b(rbi|mpc|fed|fomc|ecb|boj)\b/i.test(s)) {
    s = s
      .replace(/\b(?:interest|policy|repo)\s+rates?\b/g, 'reporate')
      .replace(/\b(?:status\s+quo|steady)\b/g, 'unchanged');
  }

  return s;
}

export function extractHeadlineTokens(title: string): Set<string> {
  const cleaned = normalizeHeadlinePhrases(title)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(' ');
  const tokens = new Set<string>();

  for (const w of words) {
    if (!w) continue;
    if (IMPORTANT_SHORT_TOKENS.has(w) || PROTECTED_COMPOUND_TOKENS.has(w)) {
      tokens.add(w);
      continue;
    }
    if (w.length < 3 || STOP_WORDS.has(w)) continue;
    let stem = w;
    if (stem.length > 5 && stem.endsWith('ing')) stem = stem.slice(0, -3);
    else if (stem.length > 4 && stem.endsWith('ies')) stem = stem.slice(0, -3) + 'y';
    else if (stem.length > 4 && stem.endsWith('es') && !stem.endsWith('ses')) stem = stem.slice(0, -2);
    else if (stem.length > 4 && stem.endsWith('s') && !stem.endsWith('ss')) stem = stem.slice(0, -1);
    tokens.add(stem);
  }

  return tokens;
}

function getExplicitQuarters(tokens: Set<string>): string[] {
  const quarters: string[] = [];
  for (const q of ['q1', 'q2', 'q3', 'q4']) {
    if (tokens.has(q)) quarters.push(q);
  }
  return quarters;
}

function hasDistinctQuarterMismatch(tokensA: Set<string>, tokensB: Set<string>): boolean {
  const qA = getExplicitQuarters(tokensA);
  const qB = getExplicitQuarters(tokensB);
  if (qA.length === 0 || qB.length === 0) return false;
  return !qA.some((q) => qB.includes(q));
}

function hasOppositeMarketDirection(titleA: string, titleB: string): boolean {
  if (!titleA || !titleB) return false;

  if (MARKET_DOMAIN_CUES.test(titleA) && MARKET_DOMAIN_CUES.test(titleB)) {
    const aRally = MARKET_RALLY_VERBS.test(titleA);
    const aSell = MARKET_SELLOFF_VERBS.test(titleA);
    const bRally = MARKET_RALLY_VERBS.test(titleB);
    const bSell = MARKET_SELLOFF_VERBS.test(titleB);

    const aPureRally = aRally && !aSell;
    const aPureSell = aSell && !aRally;
    const bPureRally = bRally && !bSell;
    const bPureSell = bSell && !bRally;

    if ((aPureRally && bPureSell) || (aPureSell && bPureRally)) {
      return true;
    }
  }

  if (RATE_DOMAIN_CUES.test(titleA) && RATE_DOMAIN_CUES.test(titleB)) {
    const actionOf = (t: string): 'cut' | 'hike' | 'hold' | null => {
      const cut = RATE_CUT_VERBS.test(t);
      const hike = RATE_HIKE_VERBS.test(t);
      const hold = RATE_HOLD_VERBS.test(t);
      const count = (cut ? 1 : 0) + (hike ? 1 : 0) + (hold ? 1 : 0);
      if (count !== 1) return null;
      return cut ? 'cut' : hike ? 'hike' : 'hold';
    };
    const actA = actionOf(titleA);
    const actB = actionOf(titleB);
    if (actA && actB && actA !== actB) {
      return true;
    }
  }

  return false;
}

const ROUNDUP_HEADLINE_REGEX =
  /\b(headlines|top stories|morning brief|evening wrap|news wrap|live updates:|in pics\b|photo gallery)\b/i;

/**
 * Multi-topic roundup / bulletin headlines MUST stand alone and never absorb
 * unrelated stories into false clusters or join existing story clusters.
 */
export function isRoundupHeadline(title: string): boolean {
  if (!title) return false;
  const pipeCount = (title.match(/\|/g) || []).length;
  if (pipeCount >= 2) return true;
  return ROUNDUP_HEADLINE_REGEX.test(title);
}

const NON_ANCHOR_CAPS = new Set([
  ...STOP_WORDS,
  ...HUB_TOKENS,
  'news', 'video', 'watch', 'live', 'report', 'reports', 'today', 'best', 'new', 'top',
  'pics', 'stars', 'star', 'assistant', 'associate', 'govt', 'government', 'official',
  'minister', 'ministry', 'former', 'chief', 'national', 'state', 'central', 'union',
  'high', 'big', 'major', 'exclusive', 'breaking', 'update', 'updates', 'latest',
  'opens', 'open', 'close', 'closes', 'rises', 'falls', 'jumps', 'drops', 'gains',
  'hits', 'gets', 'sees', 'says', 'amid', 'after', 'before', 'over', 'under', 'into',
  'from', 'with', 'about', 'against', 'between', 'during', 'how', 'why', 'what', 'when',
  'where', 'who', 'all', 'more', 'most', 'first', 'next', 'last', 'year', 'years', 'day',
  'days', 'week', 'month', 'world', 'global', 'india', 'indian', 'reacts', 'reveals',
  'shares', 'announces', 'launches', 'orders', 'warns', 'calls', 'names', 'plans', 'files',
  'seeks', 'shows', 'finds', 'makes', 'takes', 'gives', 'holds', 'keeps', 'cuts', 'hikes',
]);

function normalizeAndStemAnchor(rawLower: string): string {
  let stem = rawLower.replace(/[^a-z0-9]/g, '');
  if (!stem) return '';
  if (IMPORTANT_SHORT_TOKENS.has(stem) || PROTECTED_COMPOUND_TOKENS.has(stem)) return stem;
  if (stem.length > 5 && stem.endsWith('ing')) stem = stem.slice(0, -3);
  else if (stem.length > 4 && stem.endsWith('ies')) stem = stem.slice(0, -3) + 'y';
  else if (stem.length > 4 && stem.endsWith('es') && !stem.endsWith('ses')) stem = stem.slice(0, -2);
  else if (stem.length > 4 && stem.endsWith('s') && !stem.endsWith('ss')) stem = stem.slice(0, -1);
  return stem;
}

/**
 * Extracts proper-noun / acronym / numeric Anchor Entities from original-case headlines.
 */
export function extractAnchorTokens(rawTitle: string): Set<string> {
  const anchors = new Set<string>();
  if (!rawTitle) return anchors;

  // Map normalized canonical institution / macro entities if present in original title
  const lowerTitle = rawTitle.toLowerCase();
  if (/\breserve bank(?: of india)?\b|\brbi\b/i.test(lowerTitle)) anchors.add('rbi');
  if (/\bsupreme court\b/i.test(lowerTitle)) anchors.add('supremecourt');
  if (/\b(?:federal reserve|us fed)\b/i.test(lowerTitle)) anchors.add('fed');
  if (/\bsebi\b|\bsecurities and exchange board\b/i.test(lowerTitle)) anchors.add('sebi');
  if (/\bsensex\b/i.test(lowerTitle)) anchors.add('sensex');
  if (/\bnifty\b/i.test(lowerTitle)) anchors.add('nifty');
  if (/\bartificial intelligence\b|\bai\b/i.test(lowerTitle)) anchors.add('ai');
  if (
    /\bsc\b/i.test(lowerTitle) &&
    /\b(verdict|bench|bail|court|plea|petition|justice|cji|notice|order|stay|quash|judg?ment)\b/i.test(
      lowerTitle
    )
  ) {
    anchors.add('supremecourt');
  }

  const rawWords = rawTitle.split(/\s+/);
  for (let idx = 0; idx < rawWords.length; idx++) {
    const cleaned = rawWords[idx].replace(/^[^A-Za-z0-9]+|['’`][^A-Za-z0-9]*$/g, '').replace(/[^A-Za-z0-9.-]+$/g, '');
    if (!cleaned || cleaned.length < 2) continue;

    const lower = cleaned.toLowerCase();
    const isAllCapsAcronym = /^[A-Z0-9]{2,8}$/.test(cleaned);
    const hasDigit = /\d/.test(cleaned);
    const isCapitalized = /^[A-Z][A-Za-z0-9'.-]{1,}$/.test(cleaned);

    if (isAllCapsAcronym) {
      if (!NON_ANCHOR_CAPS.has(lower) || IMPORTANT_SHORT_TOKENS.has(lower)) {
        const stem = normalizeAndStemAnchor(lower);
        if (stem.length >= 2 && !NON_ANCHOR_CAPS.has(stem)) {
          anchors.add(stem);
        }
      }
      continue;
    }

    if (hasDigit) {
      const numericStem = lower.replace(/[^a-z0-9.]/g, '').replace(/\.+$/, '');
      if (numericStem.length >= 2) {
        anchors.add(numericStem);
      }
      continue;
    }

    if (isCapitalized) {
      const stem = normalizeAndStemAnchor(lower);
      if (!stem || stem.length < 3) continue;
      if (NON_ANCHOR_CAPS.has(lower) || NON_ANCHOR_CAPS.has(stem)) continue;
      // Ignore common sentence/clause starters at index 0 or right after ':' / '|' unless genuinely specific proper nouns
      const prevChar = idx > 0 ? rawWords[idx - 1].slice(-1) : '';
      const isClauseStart = idx === 0 || prevChar === ':' || prevChar === '|' || prevChar === '-';
      if (isClauseStart && STOP_WORDS.has(lower)) continue;
      anchors.add(stem);
    }
  }

  return anchors;
}

function canonicalClusterDesk(cat: NewsCategory): NewsCategory {
  if (cat === 'culture') return 'entertainment';
  if (cat === 'finance') return 'india_markets';
  return cat;
}

export function areClusterCategoriesCompatible(
  catA: NewsCategory,
  catB: NewsCategory
): boolean {
  const a = canonicalClusterDesk(catA);
  const b = canonicalClusterDesk(catB);
  if (a === b) return true;
  if ((a === 'india' && b === 'politics') || (a === 'politics' && b === 'india')) return true;
  if (
    (a === 'india_markets' && b === 'global_business') ||
    (a === 'global_business' && b === 'india_markets')
  ) {
    return true;
  }
  return false;
}

const MAX_TRIGRAM_CACHE = 4000;
const trigramSetCache = new Map<string, Set<string>>();

function charTrigramSet(s: string): Set<string> {
  const cached = trigramSetCache.get(s);
  if (cached) return cached;
  const padded = `^${s}$`;
  const tris = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i++) {
    tris.add(padded.slice(i, i + 3));
  }
  if (trigramSetCache.size >= MAX_TRIGRAM_CACHE) {
    const oldest = trigramSetCache.keys().next().value;
    if (oldest !== undefined) trigramSetCache.delete(oldest);
  }
  trigramSetCache.set(s, tris);
  return tris;
}

function trigramDiceSimilarity(a: string, b: string): number {
  const lenDiff = Math.abs(a.length - b.length);
  if (lenDiff > Math.max(a.length, b.length) * 0.45) return 0;
  const triA = charTrigramSet(a);
  const triB = charTrigramSet(b);
  const total = triA.size + triB.size;
  if (total === 0) return 0;
  let inter = 0;
  for (const g of triA) {
    if (triB.has(g)) inter++;
  }
  return (2 * inter) / total;
}

function countSharedAnchorsFuzzy(
  anchorsA: Set<string>,
  anchorsB: Set<string>
): number {
  if (anchorsA.size === 0 || anchorsB.size === 0) return 0;
  const matchedB = new Set<string>();
  let sharedCount = 0;
  const ppmiGraph = getLatestPpmiGraph();

  for (const a of anchorsA) {
    if (anchorsB.has(a) && !matchedB.has(a)) {
      matchedB.add(a);
      sharedCount++;
      continue;
    }

    let matchedFuzzy = false;
    // Character 3-gram Sørensen-Dice match for spelling/suffix variants (length >= 5)
    if (a.length >= 5) {
      for (const b of anchorsB) {
        if (matchedB.has(b) || b.length < 5) continue;
        if (trigramDiceSimilarity(a, b) >= 0.72) {
          matchedB.add(b);
          sharedCount++;
          matchedFuzzy = true;
          break;
        }
      }
    }

    if (matchedFuzzy) continue;

    // Strong PPMI co-occurrence link fallback in today's news cycle
    if (ppmiGraph) {
      const neighbors = ppmiGraph.neighbors.get(a);
      if (neighbors) {
        for (let i = 0; i < neighbors.length; i++) {
          const nb = neighbors[i];
          if (nb.ppmi < 3.2) break;
          if (anchorsB.has(nb.token) && !matchedB.has(nb.token)) {
            matchedB.add(nb.token);
            sharedCount++;
            break;
          }
        }
      }
    }
  }

  return sharedCount;
}

export function areHeadlinesSameStory(
  tokensA: Set<string>,
  tokensB: Set<string>,
  titleA = '',
  titleB = '',
  categoryA?: NewsCategory,
  categoryB?: NewsCategory,
  anchorsAOverride?: Set<string>,
  anchorsBOverride?: Set<string>,
  idfLookup?: Map<string, number>
): boolean {
  if (titleA && isRoundupHeadline(titleA)) return false;
  if (titleB && isRoundupHeadline(titleB)) return false;
  if (categoryA && categoryB && !areClusterCategoriesCompatible(categoryA, categoryB)) {
    return false;
  }
  if (tokensA.size < 2 || tokensB.size < 2) return false;
  if (hasDistinctQuarterMismatch(tokensA, tokensB)) return false;
  if (titleA && titleB && hasOppositeMarketDirection(titleA, titleB)) return false;

  const anchorsA =
    anchorsAOverride ?? (titleA ? extractAnchorTokens(titleA) : new Set<string>());
  const anchorsB =
    anchorsBOverride ?? (titleB ? extractAnchorTokens(titleB) : new Set<string>());

  let sharedAnchorCount = 0;
  if (titleA && titleB) {
    sharedAnchorCount = countSharedAnchorsFuzzy(anchorsA, anchorsB);
    if (sharedAnchorCount < 1) return false;
  }

  const baseWeight = (t: string): number => {
    const idf = idfLookup?.get(t);
    if (idf !== undefined) return idf;
    return HUB_TOKENS.has(t) ? 0.35 : 1.15;
  };

  let sumA = 0;
  let normSqA = 0;
  for (const t of tokensA) {
    const w = baseWeight(t) + (anchorsA.has(t) ? 0.35 : 0);
    sumA += w;
    normSqA += w * w;
  }

  let sumB = 0;
  let normSqB = 0;
  for (const t of tokensB) {
    const w = baseWeight(t) + (anchorsB.has(t) ? 0.35 : 0);
    sumB += w;
    normSqB += w * w;
  }

  let sharedSpecific = 0;
  let sharedSum = 0;
  let dot = 0;
  for (const t of tokensA) {
    if (!tokensB.has(t)) continue;
    const wA = baseWeight(t) + (anchorsA.has(t) ? 0.35 : 0);
    const wB = baseWeight(t) + (anchorsB.has(t) ? 0.35 : 0);
    const w = (wA + wB) * 0.5;
    sharedSum += w;
    dot += wA * wB;
    if (!HUB_TOKENS.has(t)) {
      sharedSpecific++;
    }
  }

  if (sharedSpecific < 2) return false;

  const minSum = Math.min(sumA, sumB);
  const denomCos = Math.sqrt(normSqA) * Math.sqrt(normSqB);
  if (minSum <= 0 || denomCos <= 0) return false;

  const idfOverlap = sharedSum / minSum;
  const idfCosine = dot / denomCos;

  if (idfCosine >= 0.46) return true;
  if (idfOverlap >= 0.58) return true;
  if (idfCosine >= 0.38 && sharedAnchorCount >= 2) return true;
  return false;
}

interface CompiledWatchlistMatcher {
  keyword: string;
  regex: RegExp;
}

function compileWatchlistMatchers(keywords: string[]): CompiledWatchlistMatcher[] {
  if (!keywords || keywords.length === 0) return [];
  const matchers: CompiledWatchlistMatcher[] = [];
  for (const rawKw of keywords) {
    const kw = rawKw.trim();
    if (!kw) continue;
    const escaped = kw.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    matchers.push({
      keyword: kw,
      regex: new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i'),
    });
  }
  return matchers;
}

function getWatchlistMatchesWithCompiled(
  item: NewsItem,
  matchers: CompiledWatchlistMatcher[]
): string[] {
  if (matchers.length === 0) return [];
  const clusterTitles = (item.clusteredSources || []).map((c) => c.title).join(' ');
  const haystack = `${item.title} ${item.summary} ${item.tags.join(' ')} ${item.source} ${clusterTitles}`.toLowerCase();

  const matches: string[] = [];
  for (let i = 0; i < matchers.length; i++) {
    if (matchers[i].regex.test(haystack)) {
      matches.push(matchers[i].keyword);
    }
  }
  return matches;
}

export function getWatchlistMatches(item: NewsItem, keywords: string[]): string[] {
  return getWatchlistMatchesWithCompiled(item, compileWatchlistMatchers(keywords));
}

/**
 * Matches desk sub-filter pills across all high-volume primary desks without
 * altering chronological ordering or capping stream items.
 */
export function matchesMarketSubFilter(item: NewsItem, subFilter: string): boolean {
  if (!subFilter || subFilter === 'all') return true;
  const text = `${item.subCategory || ''} ${item.source} ${item.title} ${item.summary} ${item.tags.join(' ')}`.toLowerCase();

  switch (subFilter) {
    // INDIA MARKETS
    case 'markets':
      return /\b(nifty|sensex|bank nifty|bse|nse|index|indices|market|markets|equity|equities|rally|selloff|fii|dii|futures|options|vix|gift nifty)\b/i.test(text);
    case 'stocks':
      return /\b(stock|stocks|share|shares|buzzing|ipo|dividend|buyback|target price|brokerage|earnings|q1|q2|q3|q4|profit|revenue|results|block deal)\b/i.test(text);
    case 'economy':
      return /\b(rbi|repo|inflation|cpi|wpi|gdp|fiscal|rupee|gst|monetary|economy|macro|exports|imports|trade deficit|forex|bond|yield)\b/i.test(text);
    case 'regulatory':
      return /\b(sebi|rbi|circular|order|ban|penalty|compliance|regulator|regulatory|ministry|cabinet|policy|tribunal|sat|nclt|cci|irdai)\b/i.test(text);
    case 'companies':
      return /\b(company|companies|corporate|ceo|board|acquisition|merger|stake|deal|tata|reliance|infosys|hdfc|icici|adani|wipro|tcs|startup|funding)\b/i.test(text);

    // GLOBAL BUSINESS
    case 'global_markets':
      return /\b(wall street|s&p|nasdaq|dow|ftse|nikkei|hang seng|stocks|equities|market|markets|treasury|yield|bond|rally|slump)\b/i.test(text);
    case 'macro':
      return /\b(fed|federal reserve|ecb|boj|imf|world bank|inflation|gdp|recession|tariff|trade|central bank|interest rate|payroll|jobs|macro)\b/i.test(text);
    case 'corporate':
      return /\b(earnings|revenue|profit|ceo|merger|acquisition|antitrust|nvidia|apple|microsoft|google|amazon|meta|tesla|jpmorgan|goldman|corporate|guidance)\b/i.test(text);
    case 'commodities':
      return /\b(oil|brent|crude|opec|gold|silver|copper|commodity|commodities|fx|forex|dollar|euro|yen|yuan|bitcoin|crypto|natural gas|lng)\b/i.test(text);

    // INDIA
    case 'chennai_south':
      return /\b(chennai|tamil nadu|madras|bengaluru|bangalore|karnataka|hyderabad|telangana|andhra|kerala|kochi|coimbatore|madurai|south india)\b/i.test(text);
    case 'policy_infra':
      return /\b(pib|railways?|metro|highway|expressway|airport|port|power|cabinet|policy|scheme|ministry|infrastructure|smart city|bullet train|budget)\b/i.test(text);
    case 'courts_law':
      return /\b(supreme court|high court|madras hc|delhi hc|bombay hc|bench|cji|livelaw|bar\s*&\s*bench|tribunal|verdict|bail|petition|plea|fir|arrest|investigation|police)\b/i.test(text);

    // TECH & AI
    case 'ai_models':
      return /\b(ai|artificial intelligence|llm|openai|anthropic|chatgpt|gemini|claude|deepseek|mistral|llama|model|agents?|inference|foundation model)\b/i.test(text);
    case 'chips_hardware':
      return /\b(nvidia|amd|intel|tsmc|semiconductor|chip|chips|gpu|processor|fab|foundry|silicon|arm|qualcomm|apple|iphone|hardware|robotics)\b/i.test(text);
    case 'startups_india':
      return /\b(inc42|entrackr|startup|startups|unicorn|funding|series [abc]|seed round|venture capital|vc|saas|fintech|upi|zepto|swiggy|zomato|flipkart|ola|paytm)\b/i.test(text);
    case 'cyber_security':
      return /\b(cyber|cyberattack|cybersecurity|ransomware|malware|hacker|phishing|zero-day|vulnerability|cve|data breach|encryption|infosec|ddos)\b/i.test(text);

    // WORLD
    case 'conflicts_defense':
      return /\b(war|missile|airstrike|strike|ceasefire|military|troops|nato|pentagon|idf|hamas|hezbollah|ukraine|russia|gaza|israel|iran|defense|drone)\b/i.test(text);
    case 'us_europe':
      return /\b(us|u\.s\.|america|washington|white house|trump|biden|europe|eu|uk|london|paris|berlin|germany|france|brussels|european)\b/i.test(text);
    case 'asia_middle_east':
      return /\b(china|beijing|taiwan|japan|tokyo|korea|asia|asean|middle east|iran|tehran|israel|saudi|uae|gulf|syria|lebanon|qatar)\b/i.test(text);
    case 'diplomacy_un':
      return /\b(un|united nations|unsc|summit|treaty|embassy|sanctions|diplomat|diplomacy|ambassador|bilateral|foreign minister|g7|g20|brics)\b/i.test(text);

    // SPORTS
    case 'cricket':
      return /\b(cricket|ipl|bcci|t20|odi|test match|test cricket|wicket|runs|kohli|rohit|bumrah|dhoni|espncricinfo|ashes|world cup)\b/i.test(text);
    case 'football':
      return /\b(football|soccer|premier league|champions league|europa league|fifa|la liga|bundesliga|serie a|messi|ronaldo|mbappe|haaland|isl|goal)\b/i.test(text);
    case 'f1_motorsport':
      return /\b(formula 1|f1|grand prix|verstappen|hamilton|ferrari|mercedes|red bull racing|motogp|qualifying|pole position|motorsport)\b/i.test(text);
    case 'tennis_olympic':
      return /\b(tennis|wimbledon|grand slam|us open|french open|australian open|atp|wta|djokovic|alcaraz|sinner|olympics|badminton|bwf|chess|fide|gukesh|athletics)\b/i.test(text);

    // ENT & CULTURE
    case 'indian_cinema_ott':
      return /\b(bollywood|kollywood|tollywood|mollywood|indian cinema|box office|netflix|prime video|jiohotstar|jiocinema|ott|filmfare|hindi|tamil|telugu|malayalam)\b/i.test(text);
    case 'hollywood_global':
      return /\b(hollywood|variety|hollywood reporter|oscar|oscars|cannes|emmy|golden globe|imdb|hbo|disney|warner|paramount|broadway|grammy)\b/i.test(text);
    case 'arts_culture':
      return /\b(culture|art|architecture|biennale|museum|gallery|literature|literary|booker|pulitzer|heritage|theatre|sculpture|design|classical music)\b/i.test(text);

    default:
      return true;
  }
}

export const matchesDeskSubFilter = matchesMarketSubFilter;

interface StoryCluster {
  master: NewsItem;
  tokens: Set<string>;
  anchors: Set<string>;
  publishedMs: number;
  sourcesMap: Map<string, ClusteredSource>;
  distinctPubKeys: Set<string>;
  hasClonedCentroid?: boolean;
}

const SIGNAL_TAG_RULES: { tag: SignalTag; regex: RegExp }[] = [
  {
    tag: 'RATE DECISION',
    regex:
      /\b(repo rate|rate cut|rate hike|mpc|fomc|fed rate|monetary policy|holds rates|basis points|bps)\b/i,
  },
  {
    tag: 'REGULATORY',
    regex:
      /\b(sebi|rbi circular|rbi directive|sec|cci|antitrust|irdai|compliance|ban|penalty|show-cause|circular|framework)\b/i,
  },
  {
    tag: 'EARNINGS',
    regex:
      /\b(quarterly results|q[1-4]\s+(?:results|profit|earnings|net)|net profit|ebitda|pat|eps|dividend declared|earnings beat|earnings miss|fy\d{2,4}\s+results)\b/i,
  },
  {
    tag: 'M&A / IPO',
    regex:
      /\b(ipo|fpo|qip|buyback|block deal|acquisition|acquires|merger|stake|fundraise|valuation)\b/i,
  },
  {
    tag: 'MACRO',
    regex:
      /\b(cpi|wpi|inflation|gdp|fiscal deficit|gst collection|pmi|payroll|treasury yield|trade deficit|forex reserves)\b/i,
  },
  {
    tag: 'JUDICIAL',
    regex:
      /\b(supreme court|high court|constitution bench|cji|nclt|nclat|securities appellate tribunal|verdict|court stays|sc stays|hc stays|stay order|quashes|bail plea|contempt of court)\b/i,
  },
  {
    tag: 'GEOPOLITICS',
    regex:
      /\b(ceasefire|sanctions|airstrike|missile|tariff|trade pact|bilateral|nato|unsc|embargo)\b/i,
  },
];

const BPS_REGEX = /\b(\d+(?:\.\d+)?)\s*(?:bps|basis points?)\b/gi;
const RUPEE_REGEX =
  /(?:₹|rs\.?\s*|inr\s*)(\d[\d,]*(?:\.\d+)?)(?:\s*(lakh\s+crore|crore|cr|lakh|thousand|k|billion|bn|b|million|mn|m))?\b/gi;
const CURRENCY_REGEX =
  /(\$|us\$|usd\s*|€|£)(\d[\d,]*(?:\.\d+)?)(?:\s*(trillion|tn|billion|bn|b|million|mn|m|thousand|k))?\b/gi;
const PERCENT_REGEX = /(?:^|[\s(])([+-]?\d+(?:\.\d+)?%)(?=$|[\s).,;:!?])/g;
const QUARTER_FY_REGEX = /\b(Q[1-4]|FY\s?\d{2,4})\b/gi;

export function extractSignalTags(title: string, summary: string = ''): SignalTag[] {
  const combined = `${title} ${summary}`;
  const tags: SignalTag[] = [];
  for (let i = 0; i < SIGNAL_TAG_RULES.length; i++) {
    if (SIGNAL_TAG_RULES[i].regex.test(combined)) {
      tags.push(SIGNAL_TAG_RULES[i].tag);
      if (tags.length >= 2) break;
    }
  }
  return tags;
}

function formatMagnitudeUnit(rawUnit?: string): string {
  if (!rawUnit) return '';
  const u = rawUnit.toLowerCase().replace(/\s+/g, ' ').trim();
  if (u === 'lakh crore') return ' Lakh Cr';
  if (u === 'crore' || u === 'cr') return ' Cr';
  if (u === 'lakh') return ' Lakh';
  if (u === 'trillion' || u === 'tn') return 'T';
  if (u === 'billion' || u === 'bn' || u === 'b') return 'B';
  if (u === 'million' || u === 'mn' || u === 'm') return 'M';
  if (u === 'thousand' || u === 'k') return 'K';
  return '';
}

export function extractMacroFigures(title: string, summary: string = ''): string[] {
  const text = `${title} ${summary}`;
  const results: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (rawToken: string) => {
    const clean = rawToken.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length > 22) return;
    const key = clean.toLowerCase().replace(/\s+/g, '');
    if (seen.has(key)) return;
    seen.add(key);
    results.push(clean);
  };

  BPS_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BPS_REGEX.exec(text)) !== null) {
    pushUnique(`${m[1]} bps`);
    if (results.length >= 3) return results;
  }

  RUPEE_REGEX.lastIndex = 0;
  while ((m = RUPEE_REGEX.exec(text)) !== null) {
    const unit = formatMagnitudeUnit(m[2]);
    pushUnique(`₹${m[1]}${unit}`);
    if (results.length >= 3) return results;
  }

  CURRENCY_REGEX.lastIndex = 0;
  while ((m = CURRENCY_REGEX.exec(text)) !== null) {
    const prefixRaw = m[1].trim().toLowerCase();
    const symbol =
      prefixRaw === '€' ? '€' : prefixRaw === '£' ? '£' : '$';
    const unit = formatMagnitudeUnit(m[3]);
    pushUnique(`${symbol}${m[2]}${unit}`);
    if (results.length >= 3) return results;
  }

  PERCENT_REGEX.lastIndex = 0;
  while ((m = PERCENT_REGEX.exec(text)) !== null) {
    pushUnique(m[1]);
    if (results.length >= 3) return results;
  }

  QUARTER_FY_REGEX.lastIndex = 0;
  while ((m = QUARTER_FY_REGEX.exec(text)) !== null) {
    pushUnique(m[1].toUpperCase().replace(/\s+/g, ''));
    if (results.length >= 3) return results;
  }

  return results;
}

interface ParsedComparableFigures {
  quarters: Set<string>;
  fiscalYears: Set<string>;
  inrCr: number[];
  usdMagMillions: number[];
  bps: number[];
  pct: number[];
}

function parseComparableFigures(figs: string[]): ParsedComparableFigures {
  const parsed: ParsedComparableFigures = {
    quarters: new Set(),
    fiscalYears: new Set(),
    inrCr: [],
    usdMagMillions: [],
    bps: [],
    pct: [],
  };
  for (let i = 0; i < figs.length; i++) {
    const raw = figs[i].trim();
    if (!raw) continue;
    const upper = raw.toUpperCase().replace(/\s+/g, ' ');

    if (/^Q[1-4]$/.test(upper)) {
      parsed.quarters.add(upper);
      continue;
    }
    const fyMatch = /^FY\s?(\d{2,4})$/.exec(upper);
    if (fyMatch) {
      const yr = fyMatch[1].length === 4 ? fyMatch[1].slice(2) : fyMatch[1];
      parsed.fiscalYears.add(`FY${yr}`);
      continue;
    }
    const bpsMatch = /^(\d+(?:\.\d+)?)\s*BPS$/.exec(upper);
    if (bpsMatch) {
      const val = parseFloat(bpsMatch[1]);
      if (Number.isFinite(val)) parsed.bps.push(val);
      continue;
    }
    const inrMatch = /^₹\s*([\d,]+(?:\.\d+)?)\s*(LAKH CR|CR)$/.exec(upper);
    if (inrMatch) {
      const num = parseFloat(inrMatch[1].replace(/,/g, ''));
      if (Number.isFinite(num)) {
        const val = inrMatch[2] === 'LAKH CR' ? num * 100000 : num;
        parsed.inrCr.push(val);
      }
      continue;
    }
    const usdMatch = /^\$\s*([\d,]+(?:\.\d+)?)\s*([KMBT])$/.exec(upper);
    if (usdMatch) {
      const num = parseFloat(usdMatch[1].replace(/,/g, ''));
      if (Number.isFinite(num)) {
        const unit = usdMatch[2];
        const mult = unit === 'T' ? 1_000_000 : unit === 'B' ? 1_000 : unit === 'M' ? 1 : 0.001;
        parsed.usdMagMillions.push(num * mult);
      }
      continue;
    }
    const pctMatch = /^([+-]?\d+(?:\.\d+)?)%$/.exec(upper);
    if (pctMatch) {
      const val = parseFloat(pctMatch[1]);
      if (Number.isFinite(val)) parsed.pct.push(val);
    }
  }
  return parsed;
}

function differsByOver20Pct(a: number, b: number): boolean {
  const denom = Math.max(Math.abs(a), Math.abs(b));
  if (denom === 0) return false;
  return Math.abs(a - b) / denom > 0.2;
}

function hasConflictingPrimaryFigures(figsA: string[], figsB: string[]): boolean {
  if (!figsA || !figsB || figsA.length === 0 || figsB.length === 0) return false;
  const a = parseComparableFigures(figsA);
  const b = parseComparableFigures(figsB);

  if (a.quarters.size > 0 && b.quarters.size > 0) {
    let sharedQ = false;
    for (const q of a.quarters) {
      if (b.quarters.has(q)) {
        sharedQ = true;
        break;
      }
    }
    if (!sharedQ) return true;
  }

  if (a.fiscalYears.size > 0 && b.fiscalYears.size > 0) {
    let sharedFy = false;
    for (const fy of a.fiscalYears) {
      if (b.fiscalYears.has(fy)) {
        sharedFy = true;
        break;
      }
    }
    if (!sharedFy) return true;
  }

  if (a.inrCr.length === 1 && b.inrCr.length === 1 && differsByOver20Pct(a.inrCr[0], b.inrCr[0])) {
    return true;
  }
  if (
    a.usdMagMillions.length === 1 &&
    b.usdMagMillions.length === 1 &&
    differsByOver20Pct(a.usdMagMillions[0], b.usdMagMillions[0])
  ) {
    return true;
  }
  if (a.bps.length === 1 && b.bps.length === 1 && differsByOver20Pct(a.bps[0], b.bps[0])) {
    return true;
  }

  return false;
}

const TEN_MINUTES_MS = 10 * 60 * 1000;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const THIRTY_MINUTES_MS = 30 * 60 * 1000;
const FORTY_FIVE_MINUTES_MS = 45 * 60 * 1000;

function computeClusterVelocity(
  sourcesMap: Map<string, ClusteredSource>
): {
  isSurge: boolean;
  surgeWindowMinutes?: number;
  velocityWiresCount: number;
} {
  // Collapse multiple sub-feed dispatches from the same media group into unique publisher keys
  // so 1 outlet with regional sub-feeds never triggers a false cross-outlet surge
  const uniquePubLatestMs = new Map<string, number>();
  for (const src of sourcesMap.values()) {
    const pubKey = getPublisherMeta(src.source).canonicalKey;
    const ms = new Date(src.publishedAt).getTime();
    const validMs = !Number.isNaN(ms) && ms > 0 ? ms : 0;
    const prev = uniquePubLatestMs.get(pubKey);
    if (prev === undefined || validMs > prev) {
      uniquePubLatestMs.set(pubKey, validMs);
    }
  }

  const velocityWiresCount = uniquePubLatestMs.size;
  if (velocityWiresCount < 3) {
    return { isSurge: false, velocityWiresCount };
  }

  const timestamps = Array.from(uniquePubLatestMs.values()).filter((ms) => ms > 0);
  if (timestamps.length < 3) {
    return { isSurge: false, velocityWiresCount };
  }

  timestamps.sort((a, b) => b - a);

  let min3SpanMs = Infinity;
  for (let i = 0; i <= timestamps.length - 3; i++) {
    const span = timestamps[i] - timestamps[i + 2];
    if (span < min3SpanMs) min3SpanMs = span;
  }

  let min4SpanMs = Infinity;
  if (timestamps.length >= 4) {
    for (let i = 0; i <= timestamps.length - 4; i++) {
      const span = timestamps[i] - timestamps[i + 3];
      if (span < min4SpanMs) min4SpanMs = span;
    }
  }

  // Continuous Hawkes self-excitation check across unique canonical publisher arrivals
  const latestMs = timestamps[0];
  let cascadeExcitation = 0;
  if (Date.now() - latestMs <= FORTY_FIVE_MINUTES_MS) {
    for (let i = 1; i < timestamps.length; i++) {
      const dt = latestMs - timestamps[i];
      if (dt >= 0) {
        cascadeExcitation += Math.exp(-dt / TEN_MINUTES_MS);
      }
    }
  }

  const isSurge =
    min3SpanMs <= FIFTEEN_MINUTES_MS ||
    min4SpanMs <= THIRTY_MINUTES_MS ||
    cascadeExcitation >= 1.65;

  if (!isSurge) {
    return { isSurge: false, velocityWiresCount };
  }

  return {
    isSurge: true,
    surgeWindowMinutes: Math.max(1, Math.round(min3SpanMs / 60000)),
    velocityWiresCount,
  };
}

const URGENCY_RANK: Record<UrgencyLevel, number> = {
  flash: 4,
  developing: 3,
  bulletin: 2,
  standard: 1,
};

const CATEGORY_DISPLAY_LABELS: Record<NewsCategory, string> = {
  all: 'ALL DESKS',
  india_markets: 'INDIA MARKETS',
  global_business: 'GLOBAL BUSINESS',
  india: 'INDIA',
  world: 'WORLD',
  tech: 'TECH & AI',
  politics: 'POLITICS',
  science: 'SCIENCE',
  sports: 'SPORTS',
  entertainment: 'ENT & CULTURE',
  culture: 'ENT & CULTURE',
  finance: 'MARKETS',
};

function getClusterWindowMs(category: NewsCategory): number {
  if (category === 'india_markets' || category === 'global_business' || category === 'finance') {
    return 8 * 60 * 60 * 1000;
  }
  if (category === 'india' || category === 'world' || category === 'politics') {
    return 18 * 60 * 60 * 1000;
  }
  return 24 * 60 * 60 * 1000;
}

export function formatCategoryLabel(category: NewsCategory): string {
  return CATEGORY_DISPLAY_LABELS[category] || category.toUpperCase();
}

/**
 * STRICT CHRONOLOGICAL STREAM PIPELINE (Zero throttling, zero capping, zero source reordering):
 */
export function buildItemSearchText(
  item: Pick<NewsItem, 'title' | 'summary' | 'source' | 'tags' | 'clusteredSources'>
): string {
  const parts: string[] = [item.title || '', item.summary || '', item.source || ''];
  if (item.tags && item.tags.length > 0) {
    for (let i = 0; i < item.tags.length; i++) {
      parts.push(item.tags[i]);
    }
  }
  if (item.clusteredSources && item.clusteredSources.length > 0) {
    for (let i = 0; i < item.clusteredSources.length; i++) {
      const c = item.clusteredSources[i];
      parts.push(c.source || '', c.title || '');
    }
  }
  return parts.join(' ').toLowerCase();
}

interface CachedItemIntelligence {
  category: NewsCategory;
  subCategory?: string;
  strictUrgency: UrgencyLevel;
  pubMs: number;
  pubKey: string;
  canCluster: boolean;
  tokens: Set<string>;
  anchors: Set<string>;
  indexTokens: string[];
  signalTags: SignalTag[];
  extractedFigures: string[];
  baseSearchText: string;
  nbMatureAtCache: boolean;
  nbDocsAtCache: number;
  ppmiBuiltAtCache: number;
}

const MAX_ITEM_INTEL_CACHE = 10000;
const itemIntelCache = new Map<string, CachedItemIntelligence>();

function getOrComputeItemIntelligence(
  item: NewsItem,
  reevalAmbiguous = false
): CachedItemIntelligence {
  const cacheKey = `${item.id}::${item.title}`;
  const cached = itemIntelCache.get(cacheKey);
  const nbDocsNow = getNaiveBayesTrainedDocCount();
  const nbMatureNow = nbDocsNow >= 40;
  const ppmiBuiltAtNow = getLatestPpmiGraph()?.builtAtMs ?? 0;
  const shouldReeval =
    Boolean(cached) &&
    ((item.isGoogleNews && !cached!.nbMatureAtCache && nbMatureNow) ||
      (reevalAmbiguous && cached!.nbDocsAtCache < nbDocsNow) ||
      (item.isGoogleNews &&
        ppmiBuiltAtNow > 0 &&
        cached!.ppmiBuiltAtCache !== ppmiBuiltAtNow));
  if (cached && !shouldReeval) {
    // Refresh LRU recency
    itemIntelCache.delete(cacheKey);
    itemIntelCache.set(cacheKey, cached);
    return cached;
  }

  const classified = classifyStoryCategory({
    title: item.title,
    summary: item.summary,
    defaultCat: item.category,
    source: item.source,
    subCategory: item.subCategory,
    location: item.location,
    isLockedFeed: !item.isGoogleNews,
  });
  const category = classified.category;
  const subCategory = classified.subCategory ?? item.subCategory;
  const strictUrgency = classifyStrictUrgency(item.title, item.summary, category, item.urgency);
  const parsedMs = new Date(item.publishedAt).getTime();
  const pubMs = Number.isNaN(parsedMs) ? 0 : parsedMs;
  const pubKey = getPublisherMeta(item.source).canonicalKey;
  const canCluster = !isRoundupHeadline(item.title);
  const tokens = extractHeadlineTokens(item.title);
  const anchors = extractAnchorTokens(item.title);

  const nonHubTokens: string[] = [];
  for (const token of tokens) {
    if (!HUB_TOKENS.has(token)) {
      nonHubTokens.push(token);
    }
  }
  const indexTokens = nonHubTokens.length >= 2 ? nonHubTokens : Array.from(tokens);

  const signalTags = Array.isArray(item.signalTags)
    ? item.signalTags
    : extractSignalTags(item.title, item.summary);
  const extractedFigures = Array.isArray(item.extractedFigures)
    ? item.extractedFigures
    : extractMacroFigures(item.title, item.summary);
  const baseSearchText = `${item.title} ${item.summary} ${item.source} ${(item.tags || []).join(' ')}`.toLowerCase();

  const intel: CachedItemIntelligence = {
    category,
    subCategory,
    strictUrgency,
    pubMs,
    pubKey,
    canCluster,
    tokens,
    anchors,
    indexTokens,
    signalTags,
    extractedFigures,
    baseSearchText,
    nbMatureAtCache: nbMatureNow,
    nbDocsAtCache: nbDocsNow,
    ppmiBuiltAtCache: ppmiBuiltAtNow,
  };

  if (itemIntelCache.size >= MAX_ITEM_INTEL_CACHE) {
    const oldestKey = itemIntelCache.keys().next().value;
    if (oldestKey !== undefined) {
      itemIntelCache.delete(oldestKey);
    }
  }
  itemIntelCache.set(cacheKey, intel);
  return intel;
}

function buildSearchTextFromBase(baseSearchText: string, clusteredSources?: ClusteredSource[]): string {
  if (!clusteredSources || clusteredSources.length === 0) {
    return baseSearchText;
  }
  const extras: string[] = [baseSearchText];
  for (let i = 0; i < clusteredSources.length; i++) {
    const c = clusteredSources[i];
    extras.push(c.source || '', c.title || '');
  }
  return extras.join(' ').toLowerCase();
}

export function processNewsRiver(
  items: NewsItem[],
  watchlistKeywords: string[],
  mutedPublishers: string[] = [],
  options?: { skipClustering?: boolean }
): NewsItem[] {
  if (!items || items.length === 0) return [];

  const mutedSet = new Set(mutedPublishers.map((m) => m.toLowerCase()));
  const watchlistMatchers = compileWatchlistMatchers(watchlistKeywords);
  const fallbackNowMs = Date.now();
  const skipClustering = Boolean(options?.skipClustering);

  // Pass 1: warm-train the feature-hashed learner across ALL verified direct non-Google-News RSS feeds FIRST
  let pass1LearnedDocs = 0;
  if (!skipClustering && items.length > 0) {
    const authBatch: Array<{
      title: string;
      summary?: string;
      category?: NewsCategory;
      source?: string;
      isGoogleNews?: boolean;
    }> = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.isGoogleNews) {
        if (VERIFIED_EDITORIAL_CANONICAL_SOURCES.size < MAX_VERIFIED_EDITORIAL_SOURCES) {
          const directKey = getPublisherMeta(it.source).canonicalKey;
          if (directKey && directKey !== 'wire') {
            VERIFIED_EDITORIAL_CANONICAL_SOURCES.add(directKey);
          }
        }
        authBatch.push({
          title: it.title,
          summary: it.summary,
          category: it.category,
          source: it.source,
          isGoogleNews: false,
        });
      }
    }
    if (authBatch.length > 0) {
      const beforeDocs = getNaiveBayesTrainedDocCount();
      trainCategoryClassifierBatch(authBatch);
      pass1LearnedDocs = Math.max(0, getNaiveBayesTrainedDocCount() - beforeDocs);
    }
  }
  const reevalAmbiguousNow = pass1LearnedDocs > 0;

  const normalized = items
    .filter((item) => {
      if (!isValidEditorialNewsItem(item)) return false;
      if (mutedSet.size === 0) return true;
      const pubKey = getPublisherMeta(item.source).canonicalKey;
      const lowerSrc = (item.source || '').toLowerCase();
      return !mutedSet.has(pubKey) && !mutedSet.has(lowerSrc);
    })
    .map((item) => {
      const intel = getOrComputeItemIntelligence(item, reevalAmbiguousNow);
      return {
        intel,
        pubMs: intel.pubMs,
        pubKey: intel.pubKey,
        item: {
          ...item,
          category: intel.category,
          subCategory: intel.subCategory,
          urgency: intel.strictUrgency,
          clusteredSources: [] as ClusteredSource[],
        },
      };
    })
    .sort((a, b) => b.pubMs - a.pubMs);

  if (skipClustering) {
    return normalized.map((entry) => {
      const finalized: NewsItem = {
        ...entry.item,
        clusteredSources: [],
        isSurge: false,
        velocityWiresCount: 1,
        signalTags: entry.intel.signalTags,
        extractedFigures: entry.intel.extractedFigures,
      };
      return {
        ...finalized,
        matchedWatchlist: getWatchlistMatchesWithCompiled(finalized, watchlistMatchers),
        _searchText: entry.intel.baseSearchText,
      };
    });
  }

  // Dynamic O(N) live Corpus-IDF map so flooding macro words deflate automatically
  const corpusDocFreq = new Map<string, number>();
  const totalNormDocs = normalized.length;
  for (let i = 0; i < totalNormDocs; i++) {
    const tks = normalized[i].intel.tokens;
    for (const t of tks) {
      corpusDocFreq.set(t, (corpusDocFreq.get(t) || 0) + 1);
    }
  }
  const corpusIdf = new Map<string, number>();
  for (const [t, df] of corpusDocFreq.entries()) {
    const idf = Math.log(1 + (totalNormDocs + 1) / (df + 1.5));
    corpusIdf.set(t, HUB_TOKENS.has(t) ? idf * 0.55 : idf);
  }

  const clusters: StoryCluster[] = [];
  const clusterIntelMap = new WeakMap<StoryCluster, CachedItemIntelligence>();
  const tokenToClusterIndices = new Map<string, number[]>();

  for (let n = 0; n < normalized.length; n++) {
    const entry = normalized[n];
    const item = entry.item;
    const intel = entry.intel;
    const pubMs = entry.pubMs || fallbackNowMs;
    const pubKey = entry.pubKey;
    const { canCluster, tokens, anchors, indexTokens } = intel;
    const sourceEntryKey = `${pubKey}::${item.id}`;

    let matchedCluster: StoryCluster | null = null;
    let matchedClusterIdx = -1;
    if (canCluster && tokens.size >= 2) {
      const candidateHits = new Map<number, number>();
      for (const token of indexTokens) {
        const clusterIndices = tokenToClusterIndices.get(token);
        if (!clusterIndices) continue;
        for (let i = 0; i < clusterIndices.length; i++) {
          const clusterIdx = clusterIndices[i];
          candidateHits.set(clusterIdx, (candidateHits.get(clusterIdx) || 0) + 1);
        }
      }

      const itemWindowMs = getClusterWindowMs(item.category);
      for (const [clusterIdx, hitCount] of candidateHits.entries()) {
        if (hitCount < 2) continue;
        const cluster = clusters[clusterIdx];
        if (!areClusterCategoriesCompatible(item.category, cluster.master.category)) continue;
        const maxWindowMs = Math.min(itemWindowMs, getClusterWindowMs(cluster.master.category));
        if (Math.abs(cluster.publishedMs - pubMs) > maxWindowMs) continue;
        const masterIntel = clusterIntelMap.get(cluster);
        if (
          hasConflictingPrimaryFigures(
            intel.extractedFigures,
            masterIntel?.extractedFigures || []
          )
        ) {
          continue;
        }
        if (
          areHeadlinesSameStory(
            tokens,
            cluster.tokens,
            item.title,
            cluster.master.title,
            item.category,
            cluster.master.category,
            anchors,
            cluster.anchors,
            corpusIdf
          )
        ) {
          matchedCluster = cluster;
          matchedClusterIdx = clusterIdx;
          break;
        }
      }
    }

    if (!matchedCluster) {
      const sourcesMap = new Map<string, ClusteredSource>();
      sourcesMap.set(sourceEntryKey, {
        id: item.id,
        source: item.source,
        title: item.title,
        url: item.url,
        timestamp: item.timestamp,
        publishedAt: item.publishedAt,
        isGoogleNews: item.isGoogleNews,
      });
      const distinctPubKeys = new Set<string>([pubKey]);
      const newClusterIdx = clusters.length;
      const newCluster: StoryCluster = {
        master: item,
        tokens,
        anchors,
        publishedMs: pubMs,
        sourcesMap,
        distinctPubKeys,
        hasClonedCentroid: false,
      };
      clusters.push(newCluster);
      clusterIntelMap.set(newCluster, intel);

      // Quarantine roundups from ever indexing into cluster lookup
      if (canCluster) {
        for (const token of indexTokens) {
          let list = tokenToClusterIndices.get(token);
          if (!list) {
            list = [];
            tokenToClusterIndices.set(token, list);
          }
          list.push(newClusterIdx);
        }
      }
    } else {
      if (URGENCY_RANK[item.urgency] > URGENCY_RANK[matchedCluster.master.urgency]) {
        matchedCluster.master.urgency = item.urgency;
      }
      if (item.bookmarked) {
        matchedCluster.master.bookmarked = true;
      }

      const isNewSourceEntry = !matchedCluster.sourcesMap.has(sourceEntryKey);
      const isDistinctPublisher = !matchedCluster.distinctPubKeys.has(pubKey);

      if (isNewSourceEntry) {
        matchedCluster.sourcesMap.set(sourceEntryKey, {
          id: item.id,
          source: item.source,
          title: item.title,
          url: item.url,
          timestamp: item.timestamp,
          publishedAt: item.publishedAt,
          isGoogleNews: item.isGoogleNews,
        });
      }

      // Bounded centroid token & anchor accretion for distinct canonical publishers
      if (isDistinctPublisher) {
        matchedCluster.distinctPubKeys.add(pubKey);
        if (!matchedCluster.hasClonedCentroid) {
          matchedCluster.tokens = new Set(matchedCluster.tokens);
          matchedCluster.anchors = new Set(matchedCluster.anchors);
          matchedCluster.hasClonedCentroid = true;
        }

        if (matchedCluster.tokens.size < 18) {
          const idfCandidates: { tok: string; idf: number }[] = [];
          for (const t of tokens) {
            if (matchedCluster.tokens.has(t)) continue;
            const idf = corpusIdf.get(t) ?? 0;
            if (idf >= 2.2) {
              idfCandidates.push({ tok: t, idf });
            }
          }
          if (idfCandidates.length > 0) {
            idfCandidates.sort((a, b) => b.idf - a.idf);
            const maxAddTokens = Math.min(4, 18 - matchedCluster.tokens.size, idfCandidates.length);
            for (let k = 0; k < maxAddTokens; k++) {
              const newTok = idfCandidates[k].tok;
              matchedCluster.tokens.add(newTok);
              if (matchedClusterIdx >= 0 && !HUB_TOKENS.has(newTok)) {
                let list = tokenToClusterIndices.get(newTok);
                if (!list) {
                  list = [];
                  tokenToClusterIndices.set(newTok, list);
                }
                if (list.indexOf(matchedClusterIdx) === -1) {
                  list.push(matchedClusterIdx);
                }
              }
            }
          }
        }

        if (matchedCluster.anchors.size < 12) {
          let addedAnchors = 0;
          for (const anc of anchors) {
            if (matchedCluster.anchors.has(anc)) continue;
            matchedCluster.anchors.add(anc);
            addedAnchors++;
            if (addedAnchors >= 3 || matchedCluster.anchors.size >= 12) break;
          }
        }
      }
    }
  }

  // Clusters are already populated from descending publishedMs order; sort once using cached cluster.publishedMs
  clusters.sort((a, b) => b.publishedMs - a.publishedMs);

  const finalClusters: NewsItem[] = [];
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    const altSources: ClusteredSource[] = [];
    for (const v of c.sourcesMap.values()) {
      if (v.id !== c.master.id) {
        altSources.push(v);
      }
    }
    const velocity = computeClusterVelocity(c.sourcesMap);
    const masterIntel = clusterIntelMap.get(c);

    // Autonomous Corroboration-Based Fringe-Blog Gate:
    // Unknown Google News publishers with < 2 prior corroborated cluster appearances
    // are admitted ONLY if at least 2 distinct wires report the same active story cluster.
    if (c.master.isGoogleNews) {
      const masterPubKey = masterIntel
        ? masterIntel.pubKey
        : getPublisherMeta(c.master.source).canonicalKey;
      const isKnownEditorial = VERIFIED_EDITORIAL_CANONICAL_SOURCES.has(masterPubKey);
      const hasCorroborationHistory =
        isKnownEditorial || getPublisherClusterAppearances(c.master.source) >= 1.9;
      if (!hasCorroborationHistory && velocity.velocityWiresCount < 2) {
        continue;
      }
    }

    const finalized: NewsItem = {
      ...c.master,
      clusteredSources: altSources,
      isSurge: velocity.isSurge,
      surgeWindowMinutes: velocity.surgeWindowMinutes,
      velocityWiresCount: velocity.velocityWiresCount,
      signalTags: masterIntel
        ? masterIntel.signalTags
        : extractSignalTags(c.master.title, c.master.summary),
      extractedFigures: masterIntel
        ? masterIntel.extractedFigures
        : extractMacroFigures(c.master.title, c.master.summary),
    };

    // Information-theoretic corpus surprisal urgency assist (novel vocabulary breaking shocks)
    const isUrgencyExcluded =
      finalized.category === 'entertainment' ||
      finalized.category === 'sports' ||
      LOW_URGENCY_EXCLUSIONS.some((rx) =>
        rx.test(`${finalized.title} ${finalized.summary || ''}`)
      );
    if (!isUrgencyExcluded) {
      let meanAnchorIdf = 0;
      if (c.anchors && c.anchors.size > 0) {
        let idfSum = 0;
        let idfCount = 0;
        for (const anchor of c.anchors) {
          const val = corpusIdf.get(anchor);
          if (val !== undefined) {
            idfSum += val;
            idfCount++;
          }
        }
        meanAnchorIdf = idfCount > 0 ? idfSum / idfCount : 0;
      }
      const hasQuantFigure = Boolean(
        finalized.extractedFigures && finalized.extractedFigures.length > 0
      );
      const publisherTrust = getPublisherAutonomousTrustScore(finalized.source);
      if (
        finalized.urgency === 'standard' &&
        meanAnchorIdf >= 4.2 &&
        (hasQuantFigure || velocity.velocityWiresCount >= 2) &&
        (publisherTrust >= 0.52 || velocity.velocityWiresCount >= 2)
      ) {
        finalized.urgency = 'developing';
      }
      if (
        finalized.urgency === 'developing' &&
        velocity.isSurge &&
        velocity.velocityWiresCount >= 4 &&
        (hasQuantFigure || (finalized.signalTags?.length || 0) > 0)
      ) {
        finalized.urgency = 'flash';
      }
    }

    finalClusters.push({
      ...finalized,
      matchedWatchlist: getWatchlistMatchesWithCompiled(finalized, watchlistMatchers),
      _searchText: masterIntel
        ? buildSearchTextFromBase(masterIntel.baseSearchText, altSources)
        : buildItemSearchText(finalized),
    });
  }

  observeClustersForScoopLedger(finalClusters, (src) => getPublisherMeta(src).canonicalKey);
  return finalClusters;
}

function splitCleanSentences(text: string): string[] {
  if (!text) return [];
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24);
}

/**
 * 100% Zero-AI Deterministic Dispatch Brief (<1ms client execution).
 * Extracts lead facts, corroboration coverage, desk classification, and related stories.
 */
export function buildDeterministicBrief(
  item: NewsItem,
  allRiverItems: NewsItem[]
): import('../types').DeterministicDispatchBrief {
  const fullText = (item.fullContent || item.summary || '').trim();
  const sentences = splitCleanSentences(fullText);

  const leadDispatch =
    sentences.slice(0, 2).join(' ') ||
    item.summary ||
    item.title;

  const altSources = item.clusteredSources || [];
  const totalOutlets = item.velocityWiresCount || 1 + altSources.length;
  const corroboratingOutlets = [item.source, ...altSources.map((c) => c.source)];

  let corroborationSummary = item.isSurge
    ? `HIGH-VELOCITY SURGE: Corroborated by ${totalOutlets} wires within ${
        item.surgeWindowMinutes || 1
      } minute${(item.surgeWindowMinutes || 1) === 1 ? '' : 's'} (${corroboratingOutlets
        .slice(0, 4)
        .join(', ')}${
        corroboratingOutlets.length > 4 ? ` +${corroboratingOutlets.length - 4} more` : ''
      }).`
    : totalOutlets > 1
    ? `Confirmed across ${totalOutlets} independent wires (${corroboratingOutlets.slice(0, 4).join(', ')}${
        corroboratingOutlets.length > 4 ? ` +${corroboratingOutlets.length - 4} more` : ''
      }).`
    : `Single-source wire dispatch from ${item.source}${item.isGoogleNews ? ' via Google News aggregation' : ' direct RSS feed'}.`;

  if (totalOutlets >= 2) {
    const consensusEntries = [
      { source: item.source, title: item.title, summary: item.summary },
      ...altSources.map((src) => ({ source: src.source, title: src.title })),
    ];
    const consensus = verifyClusterConsensus(
      consensusEntries,
      extractMacroFigures,
      (source) => getPublisherMeta(source).canonicalKey
    );
    if (consensus.summaryNote) {
      corroborationSummary = `${corroborationSummary} ${consensus.summaryNote}`;
    }
  }

  const watchlistHits = item.matchedWatchlist || [];
  let signalReason = 'Routine chronological wire dispatch.';
  if (item.isSurge) {
    signalReason = `HIGH-VELOCITY SURGE: Corroborated by ${totalOutlets} wires within ${
      item.surgeWindowMinutes || 1
    } minute${(item.surgeWindowMinutes || 1) === 1 ? '' : 's'}.`;
  } else if (item.urgency === 'flash') {
    signalReason = 'High-impact regulatory, judicial, central bank, market shock, or geopolitical trigger detected.';
  } else if (item.urgency === 'developing') {
    signalReason = 'Active policy, corporate, macro, or breaking wire signal.';
  } else if (watchlistHits.length > 0) {
    signalReason = `Matched active desk watchlist terms: ${watchlistHits.join(', ')}.`;
  }

  const sao = extractSaoEventTuple(item.title);
  if (
    sao &&
    sao.actor &&
    sao.target &&
    signalReason === 'Routine chronological wire dispatch.'
  ) {
    signalReason = `Structured dispatch (${sao.actor} -> ${sao.actionVerb.toUpperCase()} -> ${sao.target}).`;
  }

  const arc = findNarrativeArcForStory(item);
  if (
    arc &&
    (arc.daySpanCount >= 2 || arc.totalClustersLinked >= 2 || arc.phase !== 'EMERGING')
  ) {
    signalReason = `[ARC · DAY ${arc.daySpanCount} · ${arc.phase.replace('_', ' ')}] ${signalReason}`;
  }

  const rippleAnchors = extractAnchorTokens(item.title);
  if (rippleAnchors.size > 0) {
    const ripples = predictDownstreamRipples(Array.from(rippleAnchors), 3);
    if (ripples.length > 0) {
      signalReason = `${signalReason} · Causal ripple watch: ${ripples.map((r) => r.targetTerm).join(' -> ')}`;
    }
  }

  const extractedBullets =
    sentences.length >= 2
      ? sentences.slice(0, 3)
      : item.keyTakeaways && item.keyTakeaways.length > 0
      ? item.keyTakeaways.slice(0, 3)
      : [item.title];

  const targetTokens = getOrComputeItemIntelligence(item).tokens;
  const ppmiExpanded = expandTokensViaPpmi(
    Array.from(targetTokens),
    getLatestPpmiGraph(),
    6
  );
  const semanticTokens = ppmiExpanded.map((e) => e.token);
  const scoredRelated: { story: NewsItem; score: number }[] = [];
  const MAX_SCAN = 350;
  let scanned = 0;

  // Pass 1: prioritize same-category items for higher relevance within budget
  for (let i = 0; i < allRiverItems.length && scanned < MAX_SCAN; i++) {
    const candidate = allRiverItems[i];
    if (candidate.id === item.id || candidate.category !== item.category) continue;
    scanned++;
    const candTokens = getOrComputeItemIntelligence(candidate).tokens;
    let overlap = 0;
    for (const t of targetTokens) {
      if (candTokens.has(t)) overlap++;
    }
    let semanticHits = 0;
    for (let s = 0; s < semanticTokens.length; s++) {
      if (candTokens.has(semanticTokens[s])) semanticHits++;
    }
    const weightedOverlap = overlap + semanticHits * 0.55;
    if (weightedOverlap >= 0.55 || candidate.urgency === 'flash') {
      scoredRelated.push({ story: candidate, score: weightedOverlap * 2 + 0.5 });
    }
  }

  // Pass 2: fill remaining scan budget with cross-category items
  for (let i = 0; i < allRiverItems.length && scanned < MAX_SCAN; i++) {
    const candidate = allRiverItems[i];
    if (candidate.id === item.id || candidate.category === item.category) continue;
    scanned++;
    const candTokens = getOrComputeItemIntelligence(candidate).tokens;
    let overlap = 0;
    for (const t of targetTokens) {
      if (candTokens.has(t)) overlap++;
    }
    let semanticHits = 0;
    for (let s = 0; s < semanticTokens.length; s++) {
      if (candTokens.has(semanticTokens[s])) semanticHits++;
    }
    const weightedOverlap = overlap + semanticHits * 0.55;
    if (weightedOverlap >= 0.55) {
      scoredRelated.push({ story: candidate, score: weightedOverlap * 2 });
    }
  }

  scoredRelated.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (new Date(b.story.publishedAt).getTime() || 0) - (new Date(a.story.publishedAt).getTime() || 0);
  });

  const relatedDispatches = scoredRelated.slice(0, 4).map((x) => x.story);

  return {
    leadDispatch,
    corroboration: {
      sourceCount: totalOutlets,
      corroboratingOutlets,
      summary: corroborationSummary,
    },
    deskClassification: {
      urgency: item.urgency,
      categoryLabel: formatCategoryLabel(item.category),
      locationLabel: item.location || (item.category === 'india_markets' || item.category === 'india' ? 'INDIA' : 'GLOBAL'),
      watchlistHits,
      signalReason,
    },
    extractedBullets,
    relatedDispatches,
  };
}

const DIGEST_CATEGORY_ORDER: NewsCategory[] = [
  'india_markets',
  'global_business',
  'india',
  'world',
  'tech',
];

/**
 * 100% Zero-AI Deterministic 1-Hour Wire Digest (<1ms client execution).
 * Computes Desk Pulse Overview, Top 5 Multi-Source Stories, Category Breakdown,
 * and clean browser speech script.
 */
export function buildWireDigest(
  items: NewsItem[],
  activeCategory: NewsCategory = 'all'
): import('../types').WireDigestData {
  const now = Date.now();
  const oneHourMs = 60 * 60 * 1000;
  const threeHoursMs = 3 * 60 * 60 * 1000;

  const scopedItems =
    activeCategory === 'all'
      ? items
      : items.filter((item) => item.category === activeCategory);

  const pool = scopedItems.length > 0 ? scopedItems : items;

  const lastHourItems = pool.filter((item) => now - (new Date(item.publishedAt).getTime() || 0) <= oneHourMs);
  const last3HourItems = pool.filter((item) => now - (new Date(item.publishedAt).getTime() || 0) <= threeHoursMs);

  const windowItems =
    lastHourItems.length >= 6
      ? lastHourItems
      : last3HourItems.length >= 6
      ? last3HourItems
      : pool.slice(0, 80);

  const windowLabel =
    lastHourItems.length >= 6
      ? 'LAST 60 MINUTES'
      : last3HourItems.length >= 6
      ? 'LAST 3 HOURS'
      : 'LATEST WIRE CYCLE';

  let flashCount = 0;
  let developingCount = 0;
  const publisherCounts = new Map<string, number>();
  const categoryCounts = new Map<NewsCategory, number>();

  for (const item of windowItems) {
    if (item.urgency === 'flash') flashCount++;
    else if (item.urgency === 'developing') developingCount++;

    publisherCounts.set(item.source, (publisherCounts.get(item.source) || 0) + 1);
    categoryCounts.set(item.category, (categoryCounts.get(item.category) || 0) + 1);
  }

  const topPublishers = Array.from(publisherCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, count]) => ({ name, count }));

  let dominantCategory: NewsCategory = 'india_markets';
  let dominantCategoryCount = 0;
  for (const [cat, count] of categoryCounts.entries()) {
    if (count > dominantCategoryCount) {
      dominantCategory = cat;
      dominantCategoryCount = count;
    }
  }

  const rankedStories = windowItems
    .map((item) => {
      const altCount = item.clusteredSources?.length || 0;
      const sourceCount = 1 + altCount;
      const priorityScore = altCount * 3 + URGENCY_RANK[item.urgency];
      return { ...item, sourceCount, priorityScore };
    })
    .sort((a, b) => {
      if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
      return (new Date(b.publishedAt).getTime() || 0) - (new Date(a.publishedAt).getTime() || 0);
    });

  const topMultiSourceStories = rankedStories.slice(0, 5);

  const categoryBreakdown = DIGEST_CATEGORY_ORDER.map((cat) => {
    const catItems = pool.filter((item) => item.category === cat);
    const catFlashes = catItems.filter((item) => item.urgency === 'flash').length;
    return {
      id: cat,
      label: formatCategoryLabel(cat),
      count: catItems.length,
      flashCount: catFlashes,
      stories: catItems.slice(0, 4),
    };
  }).filter((group) => group.count > 0);

  const generatedAtLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date())
    .toUpperCase() + ' IST';

  const audioLines = [
    `Live Wire Desk Digest at ${generatedAtLabel}.`,
    `${lastHourItems.length} dispatches in the past hour and ${flashCount} flash alerts across the ${windowLabel.toLowerCase()}.`,
    `Lead desk activity is centered in ${formatCategoryLabel(dominantCategory)}.`,
    ...topMultiSourceStories.map(
      (s, i) =>
        `Story ${i + 1}, ${s.urgency === 'flash' ? 'Flash Alert, ' : ''}from ${s.source}${
          s.sourceCount > 1 ? ` and ${s.sourceCount - 1} corroborating wires` : ''
        }: ${s.title}.`
    ),
  ];

  return {
    generatedAtLabel,
    windowLabel,
    activeLastHour: lastHourItems.length,
    activeLast3Hours: last3HourItems.length,
    totalPoolCount: pool.length,
    flashCount,
    developingCount,
    dominantCategoryLabel: formatCategoryLabel(dominantCategory),
    dominantCategoryCount,
    topPublishers,
    topMultiSourceStories,
    categoryBreakdown,
    audioScript: audioLines.join(' '),
    regimePulse: computeDeskRegimePulse(windowItems),
  };
}

const FLOOD_GUARD_WINDOW_MS = 30 * 60 * 1000;
const FLOOD_GUARD_LOOKAHEAD = 160;

/**
 * Optional 100% Zero-Drop Publisher Flood Guard:
 * Smoothly interleaves standard non-priority items when one canonical publisher
 * would otherwise occupy 3+ consecutive rows while other publishers have dispatches
 * inside the same 30-minute window.
 *
 * Guarantees:
 * - Output array length ALWAYS equals input array length (0 items dropped/hidden).
 * - FLASH, SURGE, and Watchlist items are NEVER delayed or reordered past arrival.
 */
export function applyFloodGuardPacing(items: NewsItem[]): NewsItem[] {
  const len = items.length;
  if (len <= 3) return items;

  const isPriority = (item: NewsItem): boolean =>
    item.urgency === 'flash' ||
    Boolean(item.isSurge) ||
    Boolean(item.matchedWatchlist && item.matchedWatchlist.length > 0);

  const pubKeys = new Array<string>(len);
  const pubMs = new Array<number>(len);
  for (let i = 0; i < len; i++) {
    pubKeys[i] = getPublisherMeta(items[i].source).canonicalKey;
    const ms = new Date(items[i].publishedAt).getTime();
    pubMs[i] = !Number.isNaN(ms) && ms > 0 ? ms : 0;
  }

  const consumed = new Uint8Array(len);
  const result: NewsItem[] = new Array(len);
  let outIdx = 0;
  let lastPub1 = '';
  let lastPub2 = '';

  for (let i = 0; i < len; i++) {
    if (consumed[i]) continue;

    const currentItem = items[i];
    const currentPub = pubKeys[i];
    const consecutiveLimitHit =
      !isPriority(currentItem) && currentPub === lastPub1 && currentPub === lastPub2;

    if (consecutiveLimitHit) {
      const currentMs = pubMs[i];
      const maxSearch = Math.min(len, i + FLOOD_GUARD_LOOKAHEAD);
      let swapIdx = -1;

      for (let j = i + 1; j < maxSearch; j++) {
        if (consumed[j]) continue;
        if (currentMs > 0 && pubMs[j] > 0 && currentMs - pubMs[j] > FLOOD_GUARD_WINDOW_MS) {
          break;
        }
        if (pubKeys[j] !== lastPub1) {
          swapIdx = j;
          break;
        }
      }

      if (swapIdx !== -1) {
        consumed[swapIdx] = 1;
        result[outIdx++] = items[swapIdx];
        lastPub2 = lastPub1;
        lastPub1 = pubKeys[swapIdx];
        i--; // Keep current item next in line after interleaving
        continue;
      }
    }

    consumed[i] = 1;
    result[outIdx++] = currentItem;
    lastPub2 = lastPub1;
    lastPub1 = currentPub;
  }

  return outIdx === len ? result : result.slice(0, outIdx);
}


