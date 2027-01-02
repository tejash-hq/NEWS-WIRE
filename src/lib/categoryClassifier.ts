import { NewsCategory } from '../types.js';

export type PrimaryDeskCategory =
  | 'india_markets'
  | 'global_business'
  | 'india'
  | 'world'
  | 'tech'
  | 'politics'
  | 'science'
  | 'sports'
  | 'entertainment';

export interface ClassifyCategoryInput {
  title: string;
  summary?: string;
  defaultCat?: NewsCategory;
  feedId?: string;
  source?: string;
  subCategory?: string;
  location?: string;
  isLockedFeed?: boolean;
}

export interface CategoryClassificationResult {
  category: PrimaryDeskCategory;
  subCategory?: string;
}

// ONLY lock truly dedicated single-industry domains/feeds (NEVER multi-beat news portals)
const HARD_LOCKED_FEED_IDS = new Map<string, PrimaryDeskCategory>([
  // India Markets dedicated statutory/regulatory feeds
  ['sebi-official', 'india_markets'],
  ['rbi-official', 'india_markets'],

  // Sports dedicated single-sport feed
  ['cricinfo-gnews', 'sports'],

  // Entertainment dedicated industry trades
  ['variety-gnews', 'entertainment'],
  ['hollywood-reporter', 'entertainment'],

  // Science dedicated single-discipline feeds
  ['phys-org', 'science'],
  ['space-com', 'science'],
  ['sciencedaily', 'science'],
]);

const HARD_LOCKED_SOURCE_MAP: { pattern: RegExp; category: PrimaryDeskCategory; subCategory?: string }[] = [
  { pattern: /\b(sebi official|rbi official)\b/i, category: 'india_markets' },
  { pattern: /\bespncricinfo\b/i, category: 'sports' },
  { pattern: /\b(variety|hollywood reporter)\b/i, category: 'entertainment' },
  { pattern: /\b(phys\.org|space\.com|sciencedaily)\b/i, category: 'science' },
];

const INDIA_PUBLISHER_REGEX =
  /\b(the hindu|hindu tn|hindu chennai|hindu businessline|hindu business|hindu economy|hindu markets|times of india|toi|indian express|ie explained|hindustan times|ndtv|deccan herald|scroll\.in|the wire|pib official|pti \/ ani|livelaw|bar\s*&\s*bench|legal & courts|moneycontrol|livemint|economic times|et markets|et economy|et corporate|et tech|business standard|bs finance|bs tech|financial express|fe industry|cnbc-tv18|inc42|entrackr|google news india|south india wire)\b/i;

const INDIA_BUSINESS_PUBLISHER_REGEX =
  /\b(moneycontrol|livemint|ndtv profit|economic times|et markets|et economy|et corporate|business standard|bs finance|cnbc-tv18|financial express|fe industry|the hindu businessline|the hindu business|the hindu economy|the hindu markets|nse\/bse wire|exchange filings|sebi official|rbi official)\b/i;

const INDIA_CUE_REGEX =
  /\b(india|indian|chennai|tamil nadu|bengaluru|bangalore|hyderabad|kolkata|kerala|karnataka|maharashtra|gujarat|uttar pradesh|bihar|delhi|new delhi|mumbai|pune|ahmedabad|telangana|andhra|odisha|rajasthan|punjab|haryana|kashmir|assam|goa|cbse|ugc|neet|jee|isro|drdo|rbi|sebi|nse|bse|nifty|sensex|rupee|inr|crore|lakh|lok sabha|rajya sabha|modi|sitharaman|stalin|rahul gandhi|amit shah|madras hc|delhi hc|bombay hc|nclt)\b/i;

const RUPEE_SYMBOL_REGEX = /(?:₹|\brs\.?\s*\d)/i;

// --- Disambiguators / Sanitization ---
const NON_CINEMA_FILM_REGEX =
  /\b(?:thin|plastic|poly|cling|stretch|solar|protective|tinted|coated|optical|oxide|liquid|oil|micro|packaging)[-\s]+films?\b/gi;
const NON_TECH_CHIP_REGEX =
  /\b(?:blue[-\s]+chips?|chip\s+stocks?|potato\s+chips?|chocolate\s+chips?|fish\s+and\s+chips?|casino\s+chips?)\b/gi;
const CORP_DIRECTOR_REGEX =
  /\b(?:managing|executive|independent|non-executive|whole-time|alternate|additional|board\s+of|ed|enforcement|cbi|revenue|finance|medical|marketing|sales|project)\s+directors?\b|\bdirectors?\s+(?:report|board|cut\s+stake)\b/gi;

// --- Political / Crime / Governance Veto Against Entertainment & Sports ---
const POLITICAL_LEADER_GOVERNANCE_VETO_REGEX =
  /\b(bhagwant mann|chandrababu naidu|amit shah|rahul gandhi|sharad pawar|supriya sule|narendra modi|mk stalin|mamata banerjee|arvind kejriwal|yogi adityanath|congress|bjp|aap|dmk|tdp|chief minister|governor|parliament|lok sabha|rajya sabha|state tourism)\b/i;

const CRIME_INVESTIGATION_VETO_REGEX =
  /\b(gangster|lawrence bishnoi|corruption charges|ed raid|cbi|murder|drugs|police custody)\b/i;

const OTT_DOCU_BIOPIC_EXCEPTION_REGEX =
  /\b(biopic|documentary|netflix|prime video|film based on|web series|ott release)\b/i;

const BOX_OFFICE_COLLECTION_REGEX =
  /\b(box office|day \d+ collection|worldwide collection|opening weekend|ticket sales|grosses)\b/i;

const DOMESTIC_CIVIC_SIGNAL_REGEX =
  /\b(police|arrest|arrested|accused|fir|custody|crime|scam|protest|strike|weather|rainfall|monsoon|cyclone|airport|railway|metro|highway|hospital|municipal|panchayat)\b/i;

// --- Weighted Term Tables ---
const ENTERTAINMENT_STRONG_REGEX =
  /\b(bollywood|hollywood|tollywood|kollywood|mollywood|box office|filmfare|oscars?|cannes|imdb|showbiz|ott release|theatrical release|movie review|film festival|web series|netflix|prime video|jiohotstar|jiocinema|architecture biennale|art exhibition|literature festival|museum exhibition|golden lion|soundtrack|music video)\b/i;

const ENTERTAINMENT_CONTEXT_REGEX =
  /\b(cinema|trailer|teaser|actor|actress|celebrity|blockbuster|premiere|movies?|films?|soundtrack|starring|biopic|director|directed\s+by|filmmaker|helmer|screenplay|cast|first\s+look|teams\s+up\s+with)\b/i;

const CULTURE_CUE_REGEX =
  /\b(architecture biennale|architecture|art exhibition|contemporary art|literature|literary festival|booker|pulitzer|museum|heritage|gallery|biennale|sculpture|classical music|theatre festival)\b/i;

const SUB_CHENNAI_SOUTH_REGEX =
  /\b(chennai|tamil nadu|madras|bengaluru|bangalore|karnataka|hyderabad|telangana|andhra|kerala|kochi|coimbatore|madurai|south india)\b/i;
const SUB_REGULATORY_REGEX =
  /\b(sebi|rbi|circular|order|ban|penalty|compliance|regulator|regulatory|ministry|cabinet|policy|tribunal|sat|nclt|cci|irdai)\b/i;
const SUB_INDICES_REGEX =
  /\b(nifty|sensex|bank nifty|bse|nse|index|indices|market|markets|equity|equities|rally|selloff|fii|dii|futures|options|vix|gift nifty)\b/i;
const SUB_STOCKS_REGEX =
  /\b(stock|stocks|share|shares|buzzing|ipo|dividend|buyback|target price|brokerage|earnings|q1|q2|q3|q4|profit|revenue|results|block deal)\b/i;
const SUB_MACRO_REGEX =
  /\b(fed|federal reserve|ecb|boj|imf|world bank|inflation|gdp|recession|tariff|trade|central bank|interest rate|payroll|jobs|macro)\b/i;
const SUB_AI_REGEX =
  /\b(ai|artificial intelligence|llm|openai|anthropic|chatgpt|gemini|claude|deepseek|mistral|llama|model|agents?|inference|foundation model)\b/i;

const SPORTS_STRONG_REGEX =
  /\b(cricket|ipl|bcci|t20|t20i|odi|wickets?|kohli|rohit sharma|bumrah|shubman gill|dhoni|suryakumar|premier league|champions league|europa league|fifa|la liga|bundesliga|serie a|messi|ronaldo|mbappe|haaland|formula 1|grand prix|verstappen|hamilton|wimbledon|grand slam|french open|us open|australian open|atp|wta|djokovic|alcaraz|sinner|nadal|nba|nfl|nhl|mlb|ncaa|cfp|cotton bowl|super bowl|touchdown|quarterfinal|semifinal|wtl|pkl|isl|steelers|ravens|blackhawks|lakers|celtics|warriors|yankees|dodgers|olympics|paralympics|badminton|bwf|pv sindhu|lakshya sen|chess|fide|gukesh|praggnanandhaa|carlsen|indian super league|pro kabaddi|test cricket|test match|test series|cricket match|odi match|t20 match|world cup|strike rate|hockey india)\b/i;

const INDIA_MARKETS_STRONG_REGEX =
  /\b(sensex|nifty|bank nifty|bse|nse|sebi|rbi|repo rate|mpc|dalal street|gift nifty|fii|fiis|dii|diis|rupee|inr|lakh crore|crore|irdai|nclt|nclat|ibbi|gst collection|ipo allotment|grey market|gmp|f&o|upper circuit|lower circuit|midcap|smallcap|mutual fund|amfi|sip inflows?)\b/i;

const GLOBAL_BUSINESS_STRONG_REGEX =
  /\b(wall street|s&p\s*500|nasdaq|dow jones|federal reserve|fomc|fed rate|treasury yields?|ecb|european central bank|bank of japan|boj|bank of england|boe|brent crude|wti crude|opec|imf|world bank|ftse|nikkei|hang seng|dax|cac 40|eurozone)\b/i;

const SHARED_FINANCE_REGEX =
  /\b(quarterly results|net profit|ebitda|dividend|buyback|ipo|qip|fpo|inflation|cpi|wpi|gdp|central bank|tariffs?|bonds?|stock market|stocks?|equities|shares?|blue[-\s]+chip|chip stocks?|earnings|guidance|revenue|mergers?|acquisitions?|block deal|interest rates?|bond yields?|amalgamation|demerger|record date|scheme of arrangement|rights issue|open offer|preferential issue|stock split|bonus issue)\b/i;

const POLITICS_STRONG_REGEX =
  /\b(lok sabha|rajya sabha|parliament|election commission|supreme court|high court|constitution bench|union cabinet|prime minister|chief minister|governor|assembly polls?|by-election|pib|bill passed|ordinance|bjp|congress party|indian national congress|dmk|aiadmk|aap|tmc|cpi\(m\)|nda|india bloc|opposition|mp|mla|parliamentary|poll campaign|voter turnout|delimitation|delimit\s+panel|panel\s+chairman|commission\s+chairman|takes\s+charge\s+as|ias\s+officer|ips\s+officer|cabinet\s+secretary|chief\s+secretary)\b/i;

const WORLD_STRONG_REGEX =
  /\b(ukraine|russia|kremlin|gaza|israel|idf|hamas|hezbollah|iran|tehran|pentagon|white house|state department|european union|nato|un security council|unsc|united nations|beijing|taiwan|tokyo|london|berlin|paris|moscow|kyiv|ceasefire|airstrike|airstrikes|embassy|foreigners|donald trump|joe biden|zelensky|vladimir putin|xi jinping|netanyahu|geopolitical)\b/i;

const FOREIGN_NEIGHBOR_DOMESTIC_REGEX =
  /\b(nepal|kathmandu|pokhara|sri lanka|colombo|kandy|bangladesh|dhaka|chittagong|maldives|male|bhutan|thimphu|islamabad|lahore|karachi|kabul|afghanistan|myanmar|yangon)\b/i;

const TECH_STRONG_REGEX =
  /\b(artificial intelligence|generative ai|llm|llms|openai|anthropic|chatgpt|gemini ai|claude ai|nvidia|semiconductors?|tsmc|qualcomm|intel|amd|foundry|iphone|ios|android|microsoft|google|meta ai|cybersecurity|cyberattack|ransomware|zero-day|data breach|open source|saas|startup funding|unicorn|fintech|quantum computing|data center|gpu|microchip)\b/i;

// Case-sensitive proper brand matcher (NO /i flag): avoids common-noun collisions like lowercase "apple", "amazon", "meta", "figure", "target"
const TECH_PROPER_BRAND_REGEX =
  /\b(?:Apple|Amazon|Meta|Alphabet|Figure|Cursor|Linear|Runway|Nothing|Snap|Discord|Slack|Stripe|Square|Block)\b/g;

const TECH_BRAND_CONTEXT_REGEX =
  /\b(?:AI|apps?|iOS|Mac|MacBook|iPhone|iPad|AirPods|Vision\s+Pro|chips?|CEO|cloud|AWS|Prime|stocks?|shares?|launch(?:es|ed)?|models?|API|users?|antitrust|software|devices?|hardware|retail|factory|factories|earnings|layoffs?|valuation|startup|funding)\b/i;

function hasCaseSensitiveTechBrand(rawText: string): boolean {
  if (!rawText) return false;
  TECH_PROPER_BRAND_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  const hasContext = TECH_BRAND_CONTEXT_REGEX.test(rawText);
  while ((match = TECH_PROPER_BRAND_REGEX.exec(rawText)) !== null) {
    const prefix = rawText.slice(0, match.index);
    const isMidSentence = /[A-Za-z0-9]/.test(prefix);
    if (isMidSentence || hasContext) {
      return true;
    }
  }
  return false;
}

const TECH_STAND_ALONE_AI_REGEX = /\bai\b/i;

const SCIENCE_STRONG_REGEX =
  /\b(isro|nasa|spacex|jwst|james webb|exoplanet|astrophysics|spacecraft|lunar|mars rover|chandrayaan|gaganyaan|aditya-l1|clinical trial|mrna|genome|crispr|vaccine|oncology|particle physics|cern|paleontology|climate model|asteroid|solar flare|supernova|black hole|quantum physics)\b/i;

// Tier-2 solo-bypass veto for 'science'/'entertainment' when strong civic/judicial/sports/commerce cues appear
const TIER2_NON_SCI_ENT_GUARD_REGEX =
  /\b(judge|court|law\s+commission|tribunal|olympic|ioc\b|fifa|hospital|quick\s+commerce|blinkit|zepto|swiggy|zomato|instamart|police|minister|election)\b/i;

// Tier-3 domain anchors that resolve generic-verb confusion
const SPORTS_ANCHOR_REGEX = /\b(olympics?|ioc\b)\b/i;
const LAW_JUDICIAL_ANCHOR_REGEX = /\b(law\s+commission|former\s+sc\s+judge|sc\s+judge)\b/i;
const QUICK_COMMERCE_ANCHOR_REGEX =
  /\b(quick\s+commerce|blinkit|zepto|swiggy|zomato|instamart)\b/i;

// Foreign domestic politics guard: transfer politics mass to world unless India is mentioned
const FOREIGN_DOMESTIC_POLITICS_COUNTRY_REGEX =
  /\b(nigerians?|nigeria|kenya|uganda|ghana|venezuela|brazil|france|uk|germany|pakistan|bangladesh|nepal|maldives|myanmar|syria|israel|ukraine|russia)\b/i;
const INDIA_POLITICS_EXCEPTION_REGEX = /\b(india|indian|modi|delhi)\b/i;

function sanitizeClassifierText(text: string): string {
  return text
    .replace(NON_CINEMA_FILM_REGEX, ' ')
    .replace(NON_TECH_CHIP_REGEX, ' bluechipmarket ')
    .replace(CORP_DIRECTOR_REGEX, ' corporateexecutive ');
}

// ============================================================================
// Online Self-Training Multinomial Naive Bayes Engine (100% Pure TS, Bounded)
// ============================================================================
const DESK_ORDER: PrimaryDeskCategory[] = [
  'india_markets',
  'global_business',
  'india',
  'world',
  'tech',
  'politics',
  'science',
  'sports',
  'entertainment',
];
const DESK_COUNT = DESK_ORDER.length;
const DESK_TO_INDEX = new Map<PrimaryDeskCategory, number>(
  DESK_ORDER.map((d, i) => [d, i])
);

const HASH_BUCKETS = 65536;
const HASH_MASK = HASH_BUCKETS - 1;
const MAX_NB_VOCAB = 2400;
const MAX_TRAINED_KEYS = 4000;
const NB_SMOOTHING_ALPHA = 0.45;
const NB_DECAY_INTERVAL = 1500;
const NB_DECAY_FACTOR = 0.97;
const NB_MIN_DOCS_FOR_INFERENCE = 25;
const NB_BASE_DESK_MASS = DESK_COUNT * NB_SMOOTHING_ALPHA;
const LOG_DESK_COUNT = Math.log(DESK_COUNT);

const DEDICATED_BEAT_FEED_PREFIXES: readonly string[] = [
  'mc-',
  'fe-',
  'cnbctv18-',
  'rbi-',
  'bloomberg-',
  'ft-',
];

const DEDICATED_BEAT_FEED_IDS = new Set<string>([
  'mc-results',
  'mc-ipo',
  'mc-buzzing',
  'livemint-markets',
  'livemint-companies',
  'livemint-economy',
  'livemint-politics',
  'livemint-tech',
  'livemint-ai',
  'et-markets-top',
  'et-stocks',
  'et-economy',
  'et-companies',
  'et-tech',
  'bs-markets',
  'bs-economy',
  'bs-companies',
  'bs-finance',
  'bs-tech',
  'cnbctv18-market',
  'sebi-official',
  'bloomberg-markets',
  'bloomberg-economics',
  'wsj-markets',
  'wsj-business',
  'cnbc-global',
  'cnbc-finance',
  'cnbc-tech',
  'techcrunch',
  'theverge',
  'arstechnica',
  'wired',
  'venturebeat-ai',
  'mit-tech-review',
  'inc42-feed',
  'entrackr',
  'phys-org',
  'space-com',
  'sciencedaily',
  'pib-official',
  'bbc-sport',
  'espn-global',
  'sky-sports',
  'cricinfo-gnews',
  'variety-gnews',
  'hollywood-reporter',
]);

const DEDICATED_BEAT_SOURCE_REGEX =
  /\b(techcrunch|the verge|ars technica|wired|venturebeat|mit tech(?:nology)? review|inc42|entrackr|pib official|rbi official|rbi notifications|sebi official|bbc sport|sky sports|espn|espncricinfo|bloomberg markets|bloomberg economics|bloomberg politics|bloomberg tech|wsj markets|wsj business|wsj world|cnbc-tv18|cnbc finance|cnbc tech|cnbc world|variety|hollywood reporter|phys\.org|space\.com|sciencedaily|moneycontrol|livemint markets|livemint companies|livemint economy|livemint politics|livemint tech|livemint ai|livemint industry|et markets|et stocks|et economy|et companies|et corporate|et tech|business standard markets|business standard economy|business standard companies|business standard finance|business standard tech|bs finance|bs tech|financial express markets|financial express economy|financial express industry|fe industry)\b/i;

const NB_STOP_WORDS = new Set<string>([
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
  'percent', 'pct', 'tells', 'told', 'asks', 'asked', 'year', 'years', 'day', 'days',
]);

const NB_TWO_CHAR_STOP = new Set<string>([
  'in', 'on', 'of', 'to', 'is', 'as', 'by', 'at', 'or', 'an', 'be', 'do', 'if',
  'no', 'so', 'up', 'we', 'me', 'my', 'he', 'go', 'vs', 'am',
]);

const NB_STORAGE_KEY = 'live_wire_nb_priors_v2';
const LEGACY_NB_STORAGE_KEY = 'live_wire_nb_priors_v1';
const NB_PERSIST_MAX_TOKENS = 450;
const NB_PERSIST_DOC_STEP = 20;
const NB_PERSIST_DEBOUNCE_MS = 4000;

// Flat zero-pruning 65536 x 9 Float32Array hashed weight table (~2.36 MB, zero GC, <0.3% collision)
const nbHashedCounts = new Float32Array(HASH_BUCKETS * DESK_COUNT);
const nbHashedDeskTotals = new Float64Array(DESK_COUNT).fill(NB_BASE_DESK_MASS);
const nbBucketActive = new Uint8Array(HASH_BUCKETS);
let nbActiveBucketCount = 0;

// Bounded exact-token prior map kept solely for compact cross-reload/worker persistence
const nbTokenCounts = new Map<string, Float64Array>();
const nbDeskTotals = new Float64Array(DESK_COUNT).fill(NB_BASE_DESK_MASS);
const nbDocCounts = new Float64Array(DESK_COUNT).fill(1);
const trainedItemKeys = new Set<string>();
let nbTotalTrainedDocs = 0;
let nbDocsSinceDecay = 0;
let nbDocsSincePersist = 0;
let nbPersistTimer: ReturnType<typeof setTimeout> | null = null;

export type ClassifierPpmiExpander = (
  tokens: string[]
) => { token: string; weight: number }[];

let classifierPpmiExpander: ClassifierPpmiExpander | null = null;

/**
 * Connects the live PPMI semantic co-occurrence graph into classification
 * via dependency injection (zero circular imports).
 */
export function registerClassifierPpmiExpander(fn: ClassifierPpmiExpander | null): void {
  classifierPpmiExpander = fn;
}

function fnv1aHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) & HASH_MASK;
}

function seedHashedTableFromTokenMap(): void {
  nbHashedCounts.fill(0);
  nbHashedDeskTotals.fill(NB_BASE_DESK_MASS);
  nbBucketActive.fill(0);
  nbActiveBucketCount = 0;

  for (const [key, vec] of nbTokenCounts.entries()) {
    const bucket = fnv1aHash(key);
    const base = bucket * DESK_COUNT;
    let added = false;
    for (let c = 0; c < DESK_COUNT; c++) {
      const v = vec[c];
      if (v > 0) {
        nbHashedCounts[base + c] += v;
        nbHashedDeskTotals[c] += v;
        added = true;
      }
    }
    if (added && nbBucketActive[bucket] === 0) {
      nbBucketActive[bucket] = 1;
      nbActiveBucketCount++;
    }
  }
}

function canUseNbLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function hydrateNbPriorsFromLocalStorage(): void {
  if (!canUseNbLocalStorage()) return;
  try {
    // Purge legacy v1 priors that suffered from unnormalized small-desk denominator bias
    localStorage.removeItem(LEGACY_NB_STORAGE_KEY);
    const raw = localStorage.getItem(NB_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      v?: number;
      tokens?: Array<[string, number[]]>;
      deskTotals?: number[];
      docCounts?: number[];
      totalDocs?: number;
    };
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 2) return;

    if (Array.isArray(parsed.deskTotals) && parsed.deskTotals.length === DESK_COUNT) {
      for (let c = 0; c < DESK_COUNT; c++) {
        const val = parsed.deskTotals[c];
        nbDeskTotals[c] =
          typeof val === 'number' && Number.isFinite(val)
            ? Math.max(NB_BASE_DESK_MASS, val)
            : NB_BASE_DESK_MASS;
      }
    }
    if (Array.isArray(parsed.docCounts) && parsed.docCounts.length === DESK_COUNT) {
      for (let c = 0; c < DESK_COUNT; c++) {
        const val = parsed.docCounts[c];
        nbDocCounts[c] =
          typeof val === 'number' && Number.isFinite(val) ? Math.max(1, val) : 1;
      }
    }
    if (typeof parsed.totalDocs === 'number' && Number.isFinite(parsed.totalDocs) && parsed.totalDocs >= 0) {
      nbTotalTrainedDocs = Math.floor(parsed.totalDocs);
    }
    if (Array.isArray(parsed.tokens)) {
      const limit = Math.min(parsed.tokens.length, NB_PERSIST_MAX_TOKENS);
      for (let i = 0; i < limit; i++) {
        const entry = parsed.tokens[i];
        if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !Array.isArray(entry[1])) {
          continue;
        }
        const key = entry[0];
        const arr = entry[1];
        if (!key || arr.length !== DESK_COUNT) continue;
        const vec = new Float64Array(DESK_COUNT);
        let mass = 0;
        for (let c = 0; c < DESK_COUNT; c++) {
          const num = arr[c];
          if (typeof num === 'number' && Number.isFinite(num) && num > 0) {
            vec[c] = num;
            mass += num;
          }
        }
        if (mass > 0) {
          nbTokenCounts.set(key, vec);
        }
      }
    }
    seedHashedTableFromTokenMap();
  } catch {
    // Ignore corrupt or blocked localStorage
  }
}

hydrateNbPriorsFromLocalStorage();

export interface SerializedNbPriorsSnapshot {
  tokens: Array<[string, number[]]>;
  deskTotals: number[];
  docCounts: number[];
  totalTrainedDocs: number;
}

function buildNbPriorsSnapshot(): SerializedNbPriorsSnapshot {
  const candidates: Array<{ key: string; mass: number; vec: Float64Array }> = [];
  for (const [key, vec] of nbTokenCounts.entries()) {
    let mass = 0;
    for (let c = 0; c < DESK_COUNT; c++) mass += vec[c];
    if (mass > 0.01) candidates.push({ key, mass, vec });
  }
  candidates.sort((a, b) => b.mass - a.mass);
  if (candidates.length > NB_PERSIST_MAX_TOKENS) {
    candidates.length = NB_PERSIST_MAX_TOKENS;
  }

  const tokens: Array<[string, number[]]> = new Array(candidates.length);
  for (let i = 0; i < candidates.length; i++) {
    const vec = candidates[i].vec;
    const rounded = new Array<number>(DESK_COUNT);
    for (let c = 0; c < DESK_COUNT; c++) {
      rounded[c] = Math.round(vec[c] * 100) / 100;
    }
    tokens[i] = [candidates[i].key, rounded];
  }

  const deskTotals = new Array<number>(DESK_COUNT);
  const docCounts = new Array<number>(DESK_COUNT);
  for (let c = 0; c < DESK_COUNT; c++) {
    deskTotals[c] = Math.round(nbDeskTotals[c] * 100) / 100;
    docCounts[c] = Math.round(nbDocCounts[c] * 100) / 100;
  }

  return {
    tokens,
    deskTotals,
    docCounts,
    totalTrainedDocs: nbTotalTrainedDocs,
  };
}

export function exportNbPriorsSnapshot(): SerializedNbPriorsSnapshot | null {
  if (nbTotalTrainedDocs <= 0) return null;
  return buildNbPriorsSnapshot();
}

export function hydrateNbPriorsSnapshot(snapshot?: SerializedNbPriorsSnapshot | null): void {
  if (!snapshot || typeof snapshot !== 'object') return;
  if (
    typeof snapshot.totalTrainedDocs !== 'number' ||
    !Number.isFinite(snapshot.totalTrainedDocs) ||
    snapshot.totalTrainedDocs <= nbTotalTrainedDocs
  ) {
    return;
  }

  if (Array.isArray(snapshot.deskTotals) && snapshot.deskTotals.length === DESK_COUNT) {
    for (let c = 0; c < DESK_COUNT; c++) {
      const val = snapshot.deskTotals[c];
      nbDeskTotals[c] =
        typeof val === 'number' && Number.isFinite(val)
          ? Math.max(NB_BASE_DESK_MASS, val)
          : NB_BASE_DESK_MASS;
    }
  }
  if (Array.isArray(snapshot.docCounts) && snapshot.docCounts.length === DESK_COUNT) {
    for (let c = 0; c < DESK_COUNT; c++) {
      const val = snapshot.docCounts[c];
      nbDocCounts[c] =
        typeof val === 'number' && Number.isFinite(val) ? Math.max(1, val) : 1;
    }
  }
  if (Array.isArray(snapshot.tokens)) {
    const limit = Math.min(snapshot.tokens.length, NB_PERSIST_MAX_TOKENS);
    for (let i = 0; i < limit; i++) {
      const entry = snapshot.tokens[i];
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !Array.isArray(entry[1])) {
        continue;
      }
      const key = entry[0];
      const arr = entry[1];
      if (!key || arr.length !== DESK_COUNT) continue;
      const vec = new Float64Array(DESK_COUNT);
      let mass = 0;
      for (let c = 0; c < DESK_COUNT; c++) {
        const num = arr[c];
        if (typeof num === 'number' && Number.isFinite(num) && num > 0) {
          vec[c] = num;
          mass += num;
        }
      }
      if (mass > 0) {
        nbTokenCounts.set(key, vec);
      }
    }
  }
  nbTotalTrainedDocs = Math.floor(snapshot.totalTrainedDocs);
  seedHashedTableFromTokenMap();
}

function flushNbPriorsToLocalStorage(): void {
  if (!canUseNbLocalStorage()) return;
  try {
    const snapshot = buildNbPriorsSnapshot();
    localStorage.setItem(
      NB_STORAGE_KEY,
      JSON.stringify({
        v: 2,
        tokens: snapshot.tokens,
        deskTotals: snapshot.deskTotals,
        docCounts: snapshot.docCounts,
        totalDocs: snapshot.totalTrainedDocs,
      })
    );
    nbDocsSincePersist = 0;
  } catch {
    // Silently ignore storage quota or privacy-mode errors
  }
}

function scheduleNbPersist(forceImmediateTrigger = false): void {
  if (!canUseNbLocalStorage()) return;
  if (!forceImmediateTrigger && nbDocsSincePersist < NB_PERSIST_DOC_STEP) return;
  if (nbPersistTimer !== null) {
    clearTimeout(nbPersistTimer);
  }
  nbPersistTimer = setTimeout(() => {
    nbPersistTimer = null;
    flushNbPriorsToLocalStorage();
  }, NB_PERSIST_DEBOUNCE_MS);
}

export function getNaiveBayesTrainedDocCount(): number {
  return nbTotalTrainedDocs;
}

interface NbToken {
  token: string;
  isCapitalized: boolean;
  isAllLower: boolean;
  isAllUpperAcronym: boolean;
  rawIndex: number;
}

interface NbWeightedFeature {
  key: string;
  bucket: number;
  weight: number;
  persistExact: boolean;
  isProperEntity?: boolean;
}

interface ExtractedNbFeatureSet {
  features: NbWeightedFeature[];
  titleTokenStrings: string[];
}

function tokenizeNbText(text: string, maxTokens: number): NbToken[] {
  if (!text) return [];
  const normalized = text
    .replace(/\bM&A\b/gi, 'MNA')
    .replace(/\bF&O\b/gi, 'FNO')
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return [];
  const raw = normalized.split(' ');
  const out: NbToken[] = [];
  for (let i = 0; i < raw.length && out.length < maxTokens; i++) {
    const rawTok = raw[i];
    if (!rawTok) continue;
    const lower = rawTok.toLowerCase();
    if (/^\d+$/.test(lower)) continue;

    if (lower.length < 2) continue;
    if (lower.length === 2) {
      const isUpper2 =
        rawTok === rawTok.toUpperCase() &&
        /[A-Z]/.test(rawTok) &&
        !NB_TWO_CHAR_STOP.has(lower);
      const isQuarterOrF1 =
        lower === 'q1' || lower === 'q2' || lower === 'q3' || lower === 'q4' || lower === 'f1';
      if (!isUpper2 && !isQuarterOrF1) continue;
    } else if (NB_STOP_WORDS.has(lower)) {
      continue;
    }

    const ch0 = rawTok.charCodeAt(0);
    const isCapitalized = ch0 >= 65 && ch0 <= 90;
    const isAllLower = /^[a-z]+$/.test(rawTok);
    const isAllUpperAcronym =
      rawTok.length >= 2 && rawTok === rawTok.toUpperCase() && /[A-Z]/.test(rawTok);
    out.push({ token: lower, isCapitalized, isAllLower, isAllUpperAcronym, rawIndex: i });
  }
  return out;
}

function pushFeature(
  features: NbWeightedFeature[],
  key: string,
  weight: number,
  persistExact: boolean,
  isProperEntity = false
): void {
  features.push({
    key,
    bucket: fnv1aHash(key),
    weight,
    persistExact,
    isProperEntity,
  });
}

function extractNbFeatures(cleanTitle: string, cleanSummary: string): ExtractedNbFeatureSet {
  const titleTokens = tokenizeNbText(cleanTitle, 20);
  const summaryTokens = tokenizeNbText(cleanSummary, 24);
  const features: NbWeightedFeature[] = [];
  const titleTokenStrings: string[] = new Array(titleTokens.length);

  for (let i = 0; i < titleTokens.length; i++) {
    const cur = titleTokens[i];
    const t = cur.token;
    titleTokenStrings[i] = t;

    const isPeriodShorthand = /^q[1-4]$|^h[1-2]$|^f1$/.test(t);
    // Title unigrams (weight 2.2); sentence-initial >=2-char uppercase acronyms (non-period) act as proper entities
    const emitTitleCasedEntity = cur.rawIndex > 0 && cur.isCapitalized && !isPeriodShorthand;
    const isInitialAcronymEntity =
      cur.rawIndex === 0 && cur.isAllUpperAcronym && !isPeriodShorthand;
    pushFeature(features, t, 2.2, true, isInitialAcronymEntity);

    // Case-aware entity / common-noun features for non-initial headline words
    if (cur.rawIndex > 0) {
      if (cur.isCapitalized) {
        pushFeature(features, `C:${t}`, 1.9, true, emitTitleCasedEntity);
      } else if (cur.isAllLower) {
        pushFeature(features, `lc:${t}`, 1.3, true);
      }
    }

    if (i + 1 < titleTokens.length) {
      const nextTok = titleTokens[i + 1].token;
      // Adjacent title word bigrams w1_w2 (weight 2.4)
      pushFeature(features, `${t}_${nextTok}`, 2.4, true);
      // Right-hand head-noun context frames *_w2 when w1 is capitalized (weight 1.5)
      if (cur.isCapitalized) {
        pushFeature(features, `*_${nextTok}`, 1.5, true);
      }
    }
  }

  for (let i = 0; i < summaryTokens.length; i++) {
    const cur = summaryTokens[i];
    const t = cur.token;
    const isPeriodShorthand = /^q[1-4]$|^h[1-2]$|^f1$/.test(t);
    // Summary unigrams (weight 1.0)
    pushFeature(features, t, 1.0, true);
    if (cur.isCapitalized || cur.isAllUpperAcronym) {
      pushFeature(features, `C:${t}`, 1.9, false, !isPeriodShorthand);
    }
  }

  return { features, titleTokenStrings };
}

const NB_PRUNE_BATCH = 300;

function pruneLowestMassNbTokens(): void {
  const candidates: Array<{ key: string; mass: number; vec: Float64Array }> = [];
  for (const [key, vec] of nbTokenCounts.entries()) {
    let mass = 0;
    for (let c = 0; c < DESK_COUNT; c++) {
      mass += vec[c];
    }
    candidates.push({ key, mass, vec });
  }
  const removeCount = Math.min(candidates.length, Math.max(1, candidates.length - (MAX_NB_VOCAB - NB_PRUNE_BATCH)));
  candidates.sort((a, b) => a.mass - b.mass);

  for (let i = 0; i < removeCount; i++) {
    const entry = candidates[i];
    nbTokenCounts.delete(entry.key);
    for (let c = 0; c < DESK_COUNT; c++) {
      nbDeskTotals[c] = Math.max(NB_BASE_DESK_MASS, nbDeskTotals[c] - entry.vec[c]);
    }
  }
}

function applyNbExponentialDecay(): void {
  for (let i = 0; i < nbHashedCounts.length; i++) {
    nbHashedCounts[i] *= NB_DECAY_FACTOR;
  }
  for (let c = 0; c < DESK_COUNT; c++) {
    nbHashedDeskTotals[c] = Math.max(NB_BASE_DESK_MASS, nbHashedDeskTotals[c] * NB_DECAY_FACTOR);
    nbDeskTotals[c] = Math.max(NB_BASE_DESK_MASS, nbDeskTotals[c] * NB_DECAY_FACTOR);
    nbDocCounts[c] = Math.max(1, nbDocCounts[c] * NB_DECAY_FACTOR);
  }
  for (const vec of nbTokenCounts.values()) {
    for (let c = 0; c < DESK_COUNT; c++) {
      vec[c] *= NB_DECAY_FACTOR;
    }
  }
}

function accumulateFeaturesIntoLearner(
  features: NbWeightedFeature[],
  deskIdx: number,
  sampleWeight: number
): void {
  for (let i = 0; i < features.length; i++) {
    const feat = features[i];
    const w = feat.weight * sampleWeight;
    if (w <= 0) continue;

    // 1. Zero-pruning flat Float32Array hashed brain (primary learner)
    const base = feat.bucket * DESK_COUNT;
    nbHashedCounts[base + deskIdx] += w;
    nbHashedDeskTotals[deskIdx] += w;
    if (nbBucketActive[feat.bucket] === 0) {
      nbBucketActive[feat.bucket] = 1;
      nbActiveBucketCount++;
    }

    // 2. Bounded exact-token prior map for compact localStorage/worker snapshot sync
    if (feat.persistExact) {
      let counts = nbTokenCounts.get(feat.key);
      if (!counts) {
        if (nbTokenCounts.size >= MAX_NB_VOCAB) {
          pruneLowestMassNbTokens();
        }
        counts = new Float64Array(DESK_COUNT);
        nbTokenCounts.set(feat.key, counts);
      }
      counts[deskIdx] += w;
      nbDeskTotals[deskIdx] += w;
    }
  }
}

function trainOnlineNbExample(
  rawTitle: string,
  extracted: ExtractedNbFeatureSet,
  desk: PrimaryDeskCategory,
  sampleWeight = 1.0
): void {
  if (!rawTitle || extracted.features.length === 0 || sampleWeight <= 0) return;
  const dedupKey = rawTitle.slice(0, 72).toLowerCase();
  if (!dedupKey || trainedItemKeys.has(dedupKey)) return;

  const deskIdx = DESK_TO_INDEX.get(desk);
  if (deskIdx === undefined) return;

  if (trainedItemKeys.size >= MAX_TRAINED_KEYS) {
    const oldest = trainedItemKeys.values().next().value;
    if (oldest !== undefined) trainedItemKeys.delete(oldest);
  }
  trainedItemKeys.add(dedupKey);

  accumulateFeaturesIntoLearner(extracted.features, deskIdx, sampleWeight);

  nbDocCounts[deskIdx] += sampleWeight;
  nbTotalTrainedDocs += 1;
  nbDocsSinceDecay += 1;
  nbDocsSincePersist += 1;

  if (nbDocsSinceDecay >= NB_DECAY_INTERVAL) {
    nbDocsSinceDecay = 0;
    applyNbExponentialDecay();
  }
  scheduleNbPersist(false);
}

/**
 * Reinforces the Online Feature-Hashed Learner from explicit user feedback
 * (reads, dwell, bookmarks) and schedules a main-thread snapshot save.
 */
export function reinforceCategoryClassifier(
  title: string,
  summary: string,
  category: NewsCategory,
  boostWeight = 1.5
): void {
  if (!title || !category || category === 'all') return;
  const resolvedDesk: PrimaryDeskCategory =
    category === 'culture'
      ? 'entertainment'
      : category === 'finance'
      ? 'india_markets'
      : category;
  const deskIdx = DESK_TO_INDEX.get(resolvedDesk);
  if (deskIdx === undefined) return;

  const cleanTitle = sanitizeClassifierText(title.trim());
  const cleanSummary = sanitizeClassifierText((summary || '').trim());
  const extracted = extractNbFeatures(cleanTitle, cleanSummary);
  if (extracted.features.length === 0) return;

  const w = Math.max(0.25, Math.min(3.0, Number.isFinite(boostWeight) ? boostWeight : 1.5));
  accumulateFeaturesIntoLearner(extracted.features, deskIdx, w);

  nbDocCounts[deskIdx] += w;
  nbTotalTrainedDocs += 1;
  nbDocsSincePersist += 1;
  scheduleNbPersist(true);
}

function scoreOnlineNaiveBayes(
  extracted: ExtractedNbFeatureSet
): {
  probs: Float64Array;
  confidence: number;
  topDesk: PrimaryDeskCategory;
  topProb: number;
  secondProb: number;
  matchedFeatureCount: number;
  matchedFeatureMass: number;
} | null {
  const { features, titleTokenStrings } = extracted;
  if (nbTotalTrainedDocs < NB_MIN_DOCS_FOR_INFERENCE || features.length === 0) {
    return null;
  }

  // Balanced desk-size denominator scale (eliminates small-desk denominator bias)
  let totalDeskMass = 0;
  for (let c = 0; c < DESK_COUNT; c++) {
    totalDeskMass += Math.max(NB_BASE_DESK_MASS, nbHashedDeskTotals[c]);
  }
  const meanDeskTotal = Math.max(1, totalDeskMass / DESK_COUNT);
  const epsilon = 1.5 / meanDeskTotal;

  // Uniform balanced desk priors (0 log-prior bias regardless of RSS feed count per desk)
  const logProb = new Float64Array(DESK_COUNT);
  const entityLogProb = new Float64Array(DESK_COUNT);
  const relRates = new Float64Array(DESK_COUNT);
  const matchedDirectBuckets = new Set<number>();

  let matchedFeatureMass = 0;
  let entityMatchedMass = 0;
  let hasQualifiedEntity = false;
  let unseenTitleCount = 0;
  const titleCount = titleTokenStrings.length;

  const accumulateBucketLogLift = (
    bucket: number,
    fw: number,
    isDirect: boolean,
    isProperEntity = false
  ): void => {
    if (nbBucketActive[bucket] === 0) return;
    const base = bucket * DESK_COUNT;
    let totalFeatureMass = 0;
    for (let c = 0; c < DESK_COUNT; c++) {
      totalFeatureMass += nbHashedCounts[base + c];
    }
    // Unseen features contribute strictly 0 to every desk
    if (totalFeatureMass <= 0) return;

    let sumSmoothed = 0;
    for (let c = 0; c < DESK_COUNT; c++) {
      const denom = Math.max(NB_BASE_DESK_MASS, nbHashedDeskTotals[c]);
      const rate = nbHashedCounts[base + c] / denom;
      const smoothed = rate + epsilon;
      relRates[c] = smoothed;
      sumSmoothed += smoothed;
    }
    if (sumSmoothed <= 0) return;

    const invSumSmoothed = 1 / sumSmoothed;
    const shrinkage = totalFeatureMass / (totalFeatureMass + 2.5);
    const effWeight = fw * shrinkage;

    for (let c = 0; c < DESK_COUNT; c++) {
      const pTilde = relRates[c] * invSumSmoothed;
      const logLift = effWeight * Math.log(DESK_COUNT * pTilde);
      logProb[c] += logLift;
      if (isProperEntity) {
        entityLogProb[c] += logLift;
      }
    }

    if (isProperEntity) {
      entityMatchedMass += fw;
      if (totalFeatureMass >= 2.0) {
        hasQualifiedEntity = true;
      }
    }

    matchedFeatureMass += fw;
    if (isDirect) {
      matchedDirectBuckets.add(bucket);
    }
  };

  for (let i = 0; i < features.length; i++) {
    const feat = features[i];
    if (nbBucketActive[feat.bucket] === 0) {
      if (feat.weight === 2.2) {
        unseenTitleCount++;
      }
      continue;
    }
    accumulateBucketLogLift(feat.bucket, feat.weight, true, Boolean(feat.isProperEntity));
  }

  // 1-hop live PPMI semantic neighborhood expansion for short or sparse headlines (0.45x weight)
  if (
    classifierPpmiExpander &&
    titleCount > 0 &&
    (titleCount <= 8 || unseenTitleCount >= 1)
  ) {
    const expanded = classifierPpmiExpander(titleTokenStrings);
    if (expanded && expanded.length > 0) {
      for (let i = 0; i < expanded.length; i++) {
        const exp = expanded[i];
        if (!exp || !exp.token || exp.weight <= 0) continue;
        const bucket = fnv1aHash(exp.token);
        if (nbBucketActive[bucket] === 0 || matchedDirectBuckets.has(bucket)) continue;
        accumulateBucketLogLift(bucket, exp.weight * 0.45, false, false);
      }
    }
  }

  // Require at least 2.0 active matched feature mass before producing any posterior
  if (matchedFeatureMass < 2.0) {
    return null;
  }

  // Full-sentence posterior
  let maxLog = -Infinity;
  for (let c = 0; c < DESK_COUNT; c++) {
    if (logProb[c] > maxLog) maxLog = logProb[c];
  }
  const fullProbs = new Float64Array(DESK_COUNT);
  let sumExp = 0;
  for (let c = 0; c < DESK_COUNT; c++) {
    const e = Math.exp(logProb[c] - maxLog);
    fullProbs[c] = e;
    sumExp += e;
  }
  const invSum = sumExp > 0 ? 1 / sumExp : 1 / DESK_COUNT;
  for (let c = 0; c < DESK_COUNT; c++) {
    fullProbs[c] = sumExp > 0 ? fullProbs[c] * invSum : 1 / DESK_COUNT;
  }

  // Learned Entity-Scope Context Fusion: fuse 0.45 entity-only prior + 0.55 full-sentence posterior
  const probs = new Float64Array(DESK_COUNT);
  if (hasQualifiedEntity && entityMatchedMass > 0) {
    let maxEntLog = -Infinity;
    for (let c = 0; c < DESK_COUNT; c++) {
      if (entityLogProb[c] > maxEntLog) maxEntLog = entityLogProb[c];
    }
    const entityProbs = new Float64Array(DESK_COUNT);
    let sumEntExp = 0;
    for (let c = 0; c < DESK_COUNT; c++) {
      const e = Math.exp(entityLogProb[c] - maxEntLog);
      entityProbs[c] = e;
      sumEntExp += e;
    }
    const invEntSum = sumEntExp > 0 ? 1 / sumEntExp : 1 / DESK_COUNT;
    let entTopIdx = 0;
    let entTopProb = 0;
    for (let c = 0; c < DESK_COUNT; c++) {
      const entP = sumEntExp > 0 ? entityProbs[c] * invEntSum : 1 / DESK_COUNT;
      entityProbs[c] = entP;
      if (entP > entTopProb) {
        entTopProb = entP;
        entTopIdx = c;
      }
      probs[c] = 0.55 * fullProbs[c] + 0.45 * entP;
    }

    // Autonomous Scope-Axis Resolution: when a learned proper entity peaks sharply (>= 0.55)
    // on a corporate or geographic scope desk, resolve domestic-vs-global ambiguity directly
    // (india_markets <-> global_business, india/politics <-> world) without static lists.
    if (entTopProb >= 0.55) {
      const entDesk = DESK_ORDER[entTopIdx];
      const marketsInIdx = DESK_TO_INDEX.get('india_markets')!;
      const marketsGlIdx = DESK_TO_INDEX.get('global_business')!;
      const indiaIdx = DESK_TO_INDEX.get('india')!;
      const politicsIdx = DESK_TO_INDEX.get('politics')!;
      const worldIdx = DESK_TO_INDEX.get('world')!;

      if (entDesk === 'global_business' && probs[marketsInIdx] > 0) {
        probs[marketsGlIdx] += probs[marketsInIdx] * 0.85;
        probs[marketsInIdx] *= 0.15;
      } else if (entDesk === 'india_markets' && probs[marketsGlIdx] > 0) {
        probs[marketsInIdx] += probs[marketsGlIdx] * 0.85;
        probs[marketsGlIdx] *= 0.15;
      } else if (entDesk === 'world') {
        if (probs[politicsIdx] > 0) {
          probs[worldIdx] += probs[politicsIdx] * 0.85;
          probs[politicsIdx] *= 0.15;
        }
        if (probs[indiaIdx] > 0) {
          probs[worldIdx] += probs[indiaIdx] * 0.85;
          probs[indiaIdx] *= 0.15;
        }
      } else if (entDesk === 'india' || entDesk === 'politics') {
        const targetIdx = entDesk === 'india' ? indiaIdx : politicsIdx;
        if (probs[worldIdx] > 0) {
          probs[targetIdx] += probs[worldIdx] * 0.85;
          probs[worldIdx] *= 0.15;
        }
      }
    }
  } else {
    for (let c = 0; c < DESK_COUNT; c++) {
      probs[c] = fullProbs[c];
    }
  }

  let entropy = 0;
  let topProb = 0;
  let secondProb = 0;
  let topIdx = 0;
  for (let c = 0; c < DESK_COUNT; c++) {
    const p = probs[c];
    if (p > topProb) {
      secondProb = topProb;
      topProb = p;
      topIdx = c;
    } else if (p > secondProb) {
      secondProb = p;
    }
    if (p > 1e-12) {
      entropy -= p * Math.log(p);
    }
  }

  const confidence = Math.max(0, Math.min(1, 1 - entropy / LOG_DESK_COUNT));
  return {
    probs,
    confidence,
    topDesk: DESK_ORDER[topIdx],
    topProb,
    secondProb,
    matchedFeatureCount: matchedDirectBuckets.size,
    matchedFeatureMass,
  };
}

/**
 * Pure sub-desk enricher: preserves existing sub-desk filter pills without ever altering `category`.
 */
function resolveSubCategoryForDesk(
  category: PrimaryDeskCategory,
  cleanTitle: string,
  fullText: string,
  inputSubCategory?: string,
  cultureHint = false
): string | undefined {
  const probe = `${cleanTitle} ${fullText}`;
  if (category === 'entertainment') {
    if (cultureHint || inputSubCategory === 'culture' || CULTURE_CUE_REGEX.test(probe)) {
      return 'culture';
    }
    return inputSubCategory;
  }
  if (category === 'india') {
    if (inputSubCategory === 'chennai_south' || SUB_CHENNAI_SOUTH_REGEX.test(probe)) {
      return 'chennai_south';
    }
    return inputSubCategory;
  }
  if (category === 'india_markets') {
    if (SUB_REGULATORY_REGEX.test(probe)) return 'regulatory';
    if (SUB_INDICES_REGEX.test(probe)) return 'indices';
    if (SUB_STOCKS_REGEX.test(probe)) return 'stocks';
    return inputSubCategory;
  }
  if (category === 'global_business') {
    if (SUB_MACRO_REGEX.test(probe)) return 'macro';
    return inputSubCategory;
  }
  if (category === 'tech') {
    if (SUB_AI_REGEX.test(probe)) return 'ai';
    return inputSubCategory;
  }
  return inputSubCategory;
}

function isDedicatedBeatSubFeed(feedId: string, source: string, baseline?: PrimaryDeskCategory): boolean {
  if (!baseline) return false;
  if (feedId) {
    if (DEDICATED_BEAT_FEED_IDS.has(feedId)) return true;
    for (let i = 0; i < DEDICATED_BEAT_FEED_PREFIXES.length; i++) {
      if (feedId.startsWith(DEDICATED_BEAT_FEED_PREFIXES[i])) return true;
    }
  }
  if (source && DEDICATED_BEAT_SOURCE_REGEX.test(source)) return true;
  return false;
}

function normalizeLegacyBaseline(
  defaultCat?: NewsCategory,
  hasIndiaCue?: boolean
): { baseline?: PrimaryDeskCategory; cultureHint: boolean } {
  if (!defaultCat || defaultCat === 'all') {
    return { baseline: undefined, cultureHint: false };
  }
  if (defaultCat === 'culture') {
    return { baseline: 'entertainment', cultureHint: true };
  }
  if (defaultCat === 'finance') {
    return {
      baseline: hasIndiaCue ? 'india_markets' : 'global_business',
      cultureHint: false,
    };
  }
  return { baseline: defaultCat, cultureHint: false };
}

export function classifyStoryCategory(
  input: ClassifyCategoryInput
): CategoryClassificationResult {
  const title = (input.title || '').trim();
  const summary = (input.summary || '').trim();
  const source = (input.source || '').trim();
  const feedId = (input.feedId || '').trim();
  const allowHardLock = input.isLockedFeed !== false;
  const combinedRaw = `${source} ${title} ${summary} ${input.location || ''}`;
  const cleanTitle = sanitizeClassifierText(title);
  const cleanSummary = sanitizeClassifierText(summary);
  const combinedClean = `${cleanTitle} ${cleanSummary}`;

  // Tier 1: Hard-Locked Dedicated Single-Beat Feeds & Sources ONLY (bypassed on failover/Google News)
  if (allowHardLock) {
    if (feedId && HARD_LOCKED_FEED_IDS.has(feedId)) {
      const lockedCat = HARD_LOCKED_FEED_IDS.get(feedId)!;
      trainOnlineNbExample(title, extractNbFeatures(cleanTitle, cleanSummary), lockedCat);
      return {
        category: lockedCat,
        subCategory: resolveSubCategoryForDesk(lockedCat, cleanTitle, combinedClean, input.subCategory),
      };
    }

    for (const rule of HARD_LOCKED_SOURCE_MAP) {
      if (rule.pattern.test(source)) {
        trainOnlineNbExample(title, extractNbFeatures(cleanTitle, cleanSummary), rule.category);
        return {
          category: rule.category,
          subCategory:
            rule.subCategory ||
            resolveSubCategoryForDesk(rule.category, cleanTitle, combinedClean, input.subCategory),
        };
      }
    }
  }

  const hasIndiaContext =
    INDIA_PUBLISHER_REGEX.test(source) ||
    INDIA_CUE_REGEX.test(combinedRaw) ||
    RUPEE_SYMBOL_REGEX.test(combinedRaw);

  const hasIndiaMarketAuthority =
    hasIndiaContext || INDIA_BUSINESS_PUBLISHER_REGEX.test(source);

  const { baseline, cultureHint } = normalizeLegacyBaseline(
    input.defaultCat,
    hasIndiaMarketAuthority
  );

  // Extract case-aware features & evaluate Living Brain FIRST before any legacy regexes
  const nbFeatures = extractNbFeatures(cleanTitle, cleanSummary);
  const nbResult = scoreOnlineNaiveBayes(nbFeatures);
  const isDedicatedFeed = allowHardLock && isDedicatedBeatSubFeed(feedId, source, baseline);

  // Tier 2: Living Brain Primary Authority — bypasses legacy regexes ONLY with genuine multi-word certainty
  const nbMargin = nbResult ? nbResult.topProb - nbResult.secondProb : 0;
  const blockedByTier2SciEntGuard =
    nbResult !== null &&
    (nbResult.topDesk === 'science' || nbResult.topDesk === 'entertainment') &&
    TIER2_NON_SCI_ENT_GUARD_REGEX.test(combinedClean);
  const blockedByForeignPoliticsGuard =
    nbResult !== null &&
    nbResult.topDesk === 'politics' &&
    FOREIGN_DOMESTIC_POLITICS_COUNTRY_REGEX.test(combinedClean) &&
    !INDIA_POLITICS_EXCEPTION_REGEX.test(combinedClean);

  if (
    nbResult !== null &&
    nbTotalTrainedDocs >= 45 &&
    nbResult.topProb >= 0.44 &&
    nbResult.confidence >= 0.36 &&
    nbMargin >= 0.18 &&
    !blockedByTier2SciEntGuard &&
    !blockedByForeignPoliticsGuard
  ) {
    const isBoxOfficeFast = BOX_OFFICE_COLLECTION_REGEX.test(combinedRaw);
    const hasConflictVetoFast =
      POLITICAL_LEADER_GOVERNANCE_VETO_REGEX.test(combinedRaw) ||
      CRIME_INVESTIGATION_VETO_REGEX.test(combinedRaw) ||
      (FOREIGN_NEIGHBOR_DOMESTIC_REGEX.test(cleanTitle) &&
        !INDIA_CUE_REGEX.test(cleanTitle) &&
        !RUPEE_SYMBOL_REGEX.test(cleanTitle));

    if (isDedicatedFeed && !hasConflictVetoFast) {
      trainOnlineNbExample(title, nbFeatures, baseline!, 1.0);
    } else if (
      nbResult.matchedFeatureCount >= 4 &&
      nbResult.confidence >= 0.78 &&
      nbResult.topProb >= 0.86 &&
      !hasConflictVetoFast &&
      !(isBoxOfficeFast && nbResult.topDesk === 'india_markets')
    ) {
      trainOnlineNbExample(title, nbFeatures, nbResult.topDesk, 0.5);
    }

    return {
      category: nbResult.topDesk,
      subCategory: resolveSubCategoryForDesk(
        nbResult.topDesk,
        cleanTitle,
        combinedClean,
        input.subCategory,
        cultureHint
      ),
    };
  }

  // Tier 3: Confusion / Cold-Start Legacy Fallback ONLY
  // Runs ONLY when Living Brain is cold (<45 docs) or uncertain/low-margin.
  const scores: Record<PrimaryDeskCategory, number> = {
    india_markets: 0,
    global_business: 0,
    india: 0,
    world: 0,
    tech: 0,
    politics: 0,
    science: 0,
    sports: 0,
    entertainment: 0,
  };

  if (baseline) {
    scores[baseline] += 2.0;
  }

  const isBoxOfficeReport = BOX_OFFICE_COLLECTION_REGEX.test(combinedRaw);

  const applyWeightedRegex = (
    cat: PrimaryDeskCategory,
    rx: RegExp,
    titlePoints: number,
    summaryPoints: number
  ) => {
    if (rx.test(cleanTitle)) scores[cat] += titlePoints;
    if (cleanSummary && rx.test(cleanSummary)) scores[cat] += summaryPoints;
  };

  // Strong 2x Title vs 1x Summary Scoring
  applyWeightedRegex('sports', SPORTS_STRONG_REGEX, 6.0, 3.5);
  applyWeightedRegex('sports', SPORTS_ANCHOR_REGEX, 6.5, 3.5);
  applyWeightedRegex('entertainment', ENTERTAINMENT_STRONG_REGEX, 6.0, 3.0);

  // Law Commission / SC Judge civic-judicial anchor -> india / politics
  applyWeightedRegex('india', LAW_JUDICIAL_ANCHOR_REGEX, 6.5, 3.5);
  applyWeightedRegex('politics', LAW_JUDICIAL_ANCHOR_REGEX, 4.5, 2.5);

  // Quick Commerce anchor -> india_markets
  if (!isBoxOfficeReport) {
    applyWeightedRegex('india_markets', QUICK_COMMERCE_ANCHOR_REGEX, 7.0, 3.5);
  }

  // India Markets Strong (never misroute film box-office crores into India Markets)
  if (
    !isBoxOfficeReport &&
    (INDIA_MARKETS_STRONG_REGEX.test(cleanTitle) || RUPEE_SYMBOL_REGEX.test(title))
  ) {
    scores.india_markets += 7.0;
  }
  if (
    !isBoxOfficeReport &&
    (INDIA_MARKETS_STRONG_REGEX.test(cleanSummary) || RUPEE_SYMBOL_REGEX.test(summary))
  ) {
    scores.india_markets += 3.5;
  }

  // Global Business Strong
  applyWeightedRegex('global_business', GLOBAL_BUSINESS_STRONG_REGEX, 6.0, 3.0);

  // Shared Corporate/Finance Signals -> Route cleanly via Indian vs Global cues
  const marketTarget: PrimaryDeskCategory = hasIndiaMarketAuthority
    ? 'india_markets'
    : 'global_business';
  applyWeightedRegex(marketTarget, SHARED_FINANCE_REGEX, 4.0, 2.0);
  if (cleanTitle.includes('bluechipmarket')) scores[marketTarget] += 4.0;
  if (cleanSummary.includes('bluechipmarket')) scores[marketTarget] += 2.0;

  // Politics Strong
  applyWeightedRegex('politics', POLITICS_STRONG_REGEX, 6.0, 3.0);

  // World Geopolitics Strong
  applyWeightedRegex('world', WORLD_STRONG_REGEX, 6.0, 3.0);

  // Foreign South-Asian Neighbor Domestic News (override Indian portal/gnews-india baseline unless India is in headline)
  const hasForeignNeighborTitle = FOREIGN_NEIGHBOR_DOMESTIC_REGEX.test(cleanTitle);
  const hasIndiaTitleCue =
    INDIA_CUE_REGEX.test(cleanTitle) || RUPEE_SYMBOL_REGEX.test(cleanTitle);
  const hasForeignNeighborNoIndia = hasForeignNeighborTitle && !hasIndiaTitleCue;
  applyWeightedRegex('world', FOREIGN_NEIGHBOR_DOMESTIC_REGEX, 6.0, 3.0);
  if (hasForeignNeighborNoIndia) {
    scores.india -= 4.0;
  }

  // Tech & AI Strong (case-ambiguous brands matched strictly case-sensitively)
  const hasTechTitle =
    TECH_STRONG_REGEX.test(cleanTitle) ||
    TECH_STAND_ALONE_AI_REGEX.test(cleanTitle) ||
    hasCaseSensitiveTechBrand(cleanTitle);
  const hasTechSummary =
    Boolean(cleanSummary) &&
    (TECH_STRONG_REGEX.test(cleanSummary) ||
      TECH_STAND_ALONE_AI_REGEX.test(cleanSummary) ||
      hasCaseSensitiveTechBrand(cleanSummary));
  if (hasTechTitle) scores.tech += 6.0;
  if (hasTechSummary) scores.tech += 3.0;

  // Science Strong
  applyWeightedRegex('science', SCIENCE_STRONG_REGEX, 6.0, 3.0);

  // Contextual Entertainment ONLY if no strong Market / Politics / Science / Tech / Sports cue scored
  const hasNonEntStrongSignal =
    scores.india_markets >= 4 ||
    scores.global_business >= 4 ||
    scores.politics >= 4 ||
    scores.science >= 4 ||
    scores.tech >= 4 ||
    scores.sports >= 4;

  if (!hasNonEntStrongSignal) {
    applyWeightedRegex('entertainment', ENTERTAINMENT_CONTEXT_REGEX, 2.0, 1.0);
  }

  // Hard Political / Crime / Governance Veto Against Entertainment & Sports
  const hasPoliticalVeto = POLITICAL_LEADER_GOVERNANCE_VETO_REGEX.test(combinedRaw);
  const hasCrimeVeto = CRIME_INVESTIGATION_VETO_REGEX.test(combinedRaw);
  const isOttDocuOrBiopic = OTT_DOCU_BIOPIC_EXCEPTION_REGEX.test(combinedRaw);

  if ((hasPoliticalVeto || hasCrimeVeto) && !isOttDocuOrBiopic) {
    if (hasPoliticalVeto) {
      scores.politics += 6.0;
    } else {
      scores.india += 6.0;
    }
    scores.entertainment -= 8.0;
    scores.sports -= 8.0;
  }

  // Domestic Civic/Crime/Weather Anchor
  const domesticTarget: PrimaryDeskCategory = hasIndiaContext ? 'india' : 'world';
  if (DOMESTIC_CIVIC_SIGNAL_REGEX.test(cleanTitle)) {
    scores[domesticTarget] += 3.0;
  } else if (cleanSummary && DOMESTIC_CIVIC_SIGNAL_REGEX.test(cleanSummary)) {
    scores[domesticTarget] += 1.5;
  }

  // Indian National Anchor
  if (hasIndiaContext && !WORLD_STRONG_REGEX.test(cleanTitle)) {
    scores.india += 1.8;
  }

  // Evaluate pre-NB prior margins for self-supervised teacher gate
  let priorTopCat: PrimaryDeskCategory = baseline || (hasIndiaContext ? 'india' : 'world');
  let priorTopScore = -Infinity;
  let priorSecondScore = -Infinity;
  for (let c = 0; c < DESK_COUNT; c++) {
    const cat = DESK_ORDER[c];
    const s = scores[cat];
    if (s > priorTopScore) {
      priorSecondScore = priorTopScore;
      priorTopScore = s;
      priorTopCat = cat;
    } else if (s > priorSecondScore) {
      priorSecondScore = s;
    }
  }

  // Smooth Brain + Anchor Fusion in Tier 3 (probs * 9.5)
  if (nbResult) {
    const blockEntSports = (hasPoliticalVeto || hasCrimeVeto) && !isOttDocuOrBiopic;
    const hasSportsCue =
      SPORTS_STRONG_REGEX.test(combinedClean) || SPORTS_ANCHOR_REGEX.test(combinedClean);
    const hasScienceCue = SCIENCE_STRONG_REGEX.test(combinedClean);
    const hasEntertainmentCue =
      ENTERTAINMENT_STRONG_REGEX.test(combinedClean) ||
      ENTERTAINMENT_CONTEXT_REGEX.test(combinedClean);
    for (let c = 0; c < DESK_COUNT; c++) {
      const cat = DESK_ORDER[c];
      if (blockEntSports && (cat === 'entertainment' || cat === 'sports')) continue;
      if (priorTopScore >= 5.0 && cat === 'sports' && !hasSportsCue) continue;
      if (priorTopScore >= 5.0 && cat === 'science' && !hasScienceCue) continue;
      if (priorTopScore >= 5.0 && cat === 'entertainment' && !hasEntertainmentCue) continue;
      if (isBoxOfficeReport && cat === 'india_markets') continue;
      if (hasForeignNeighborNoIndia && cat === 'india') continue;
      scores[cat] += nbResult.probs[c] * 9.5;
    }
  }

  // Foreign Domestic Politics -> WORLD Guard (politics desk is strictly Indian domestic politics)
  if (
    scores.politics > 0 &&
    FOREIGN_DOMESTIC_POLITICS_COUNTRY_REGEX.test(combinedClean) &&
    !INDIA_POLITICS_EXCEPTION_REGEX.test(combinedClean)
  ) {
    scores.world += scores.politics;
    scores.politics = 0;
  }

  // Two-Stage Self-Supervised Teacher Gate (dedicated feeds + clear heuristic margins)
  const hasConflictVeto = hasPoliticalVeto || hasCrimeVeto || hasForeignNeighborNoIndia;
  if (isDedicatedFeed && !hasConflictVeto) {
    trainOnlineNbExample(title, nbFeatures, baseline!, 1.0);
  } else if (priorTopScore >= 6.0 && priorSecondScore <= 1.0 && !hasConflictVeto) {
    trainOnlineNbExample(title, nbFeatures, priorTopCat, 1.0);
  } else if (
    nbResult &&
    nbResult.matchedFeatureCount >= 4 &&
    nbResult.confidence >= 0.78 &&
    nbResult.topProb >= 0.86 &&
    !hasConflictVeto &&
    !(isBoxOfficeReport && nbResult.topDesk === 'india_markets') &&
    !(hasForeignNeighborNoIndia && nbResult.topDesk === 'india')
  ) {
    trainOnlineNbExample(title, nbFeatures, nbResult.topDesk, 0.5);
  }

  // Determine highest scoring category
  let bestCat: PrimaryDeskCategory = baseline || (hasIndiaContext ? 'india' : 'world');
  let bestScore = -Infinity;

  for (const cat of Object.keys(scores) as PrimaryDeskCategory[]) {
    if (scores[cat] > bestScore) {
      bestScore = scores[cat];
      bestCat = cat;
    }
  }

  // Override Threshold: switch away from feed baseline when vetoed (< 0) or winner clearly beats baseline
  let finalCat: PrimaryDeskCategory;
  if (baseline) {
    const baselineScore = scores[baseline];
    if (bestCat !== baseline && (baselineScore < 0 || bestScore - baselineScore >= 1.5)) {
      finalCat = bestCat;
    } else {
      finalCat = baseline;
    }
  } else {
    finalCat = bestScore > 0 ? bestCat : hasIndiaContext ? 'india' : 'world';
  }

  return {
    category: finalCat,
    subCategory: resolveSubCategoryForDesk(
      finalCat,
      cleanTitle,
      combinedClean,
      input.subCategory,
      cultureHint
    ),
  };
}

export function trainCategoryClassifierBatch(
  items: Array<{
    title: string;
    summary?: string;
    category?: NewsCategory;
    source?: string;
    feedId?: string;
    isGoogleNews?: boolean;
  }>
): void {
  if (!items || items.length === 0) return;

  // Pass 1A: dedicated single-beat / hard-locked ground-truth feeds teach the brain first at 1.0 weight
  const directEditorial: typeof items = [];
  const otherItems: typeof items = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.title) continue;
    const fid = (it.feedId || '').trim();
    const src = (it.source || '').trim();
    const isDirect = it.isGoogleNews !== true;
    const isHardLocked =
      isDirect &&
      ((fid !== '' && HARD_LOCKED_FEED_IDS.has(fid)) ||
        HARD_LOCKED_SOURCE_MAP.some((r) => r.pattern.test(src)));
    const isDedicated =
      isHardLocked ||
      (isDirect &&
        ((fid !== '' &&
          (DEDICATED_BEAT_FEED_IDS.has(fid) ||
            DEDICATED_BEAT_FEED_PREFIXES.some((p) => fid.startsWith(p)))) ||
          (src !== '' && DEDICATED_BEAT_SOURCE_REGEX.test(src))));

    if (isDedicated) {
      classifyStoryCategory({
        title: it.title,
        summary: it.summary,
        defaultCat: it.category,
        source: it.source,
        feedId: it.feedId,
        isLockedFeed: true,
      });
    } else if (isDirect && it.category && it.category !== 'all') {
      directEditorial.push(it);
    } else {
      otherItems.push(it);
    }
  }

  // Pass 1B: ALL other verified direct non-Google-News RSS feeds teach live vocabulary at 0.65 weight
  for (let i = 0; i < directEditorial.length; i++) {
    const it = directEditorial[i];
    const title = it.title.trim();
    const summary = (it.summary || '').trim();
    const source = (it.source || '').trim();
    const combinedRaw = `${source} ${title} ${summary}`;
    const hasIndiaMarketAuthority =
      INDIA_PUBLISHER_REGEX.test(source) ||
      INDIA_BUSINESS_PUBLISHER_REGEX.test(source) ||
      INDIA_CUE_REGEX.test(combinedRaw) ||
      RUPEE_SYMBOL_REGEX.test(combinedRaw);
    const { baseline } = normalizeLegacyBaseline(it.category, hasIndiaMarketAuthority);
    if (baseline) {
      const cleanTitle = sanitizeClassifierText(title);
      const cleanSummary = sanitizeClassifierText(summary);
      trainOnlineNbExample(title, extractNbFeatures(cleanTitle, cleanSummary), baseline, 0.65);
    }
  }

  // Pass 1C: any remaining items (e.g., Google News or uncategorized) evaluate via Brain-First & Online EM
  for (let i = 0; i < otherItems.length; i++) {
    const it = otherItems[i];
    classifyStoryCategory({
      title: it.title,
      summary: it.summary,
      defaultCat: it.category,
      source: it.source,
      feedId: it.feedId,
      isLockedFeed: it.isGoogleNews !== true,
    });
  }
}

export function detectStoryCategory(
  title: string,
  summary = '',
  defaultCat?: NewsCategory,
  source?: string,
  feedId?: string
): PrimaryDeskCategory {
  return classifyStoryCategory({
    title,
    summary,
    defaultCat,
    source,
    feedId,
  }).category;
}
