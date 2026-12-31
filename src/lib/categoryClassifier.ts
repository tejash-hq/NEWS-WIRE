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
  { pattern: /\b(variety|hollywood reporter|bollywood hungama|pinkvilla)\b/i, category: 'entertainment' },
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
  /\b(bollywood|hollywood|tollywood|kollywood|mollywood|box office|filmfare|oscars?|cannes|imdb|pinkvilla|showbiz|ott release|theatrical release|movie review|film festival|web series|netflix|prime video|jiohotstar|jiocinema|architecture biennale|art exhibition|literature festival|museum exhibition|golden lion|soundtrack|music video)\b/i;

const ENTERTAINMENT_CONTEXT_REGEX =
  /\b(cinema|trailer|teaser|actor|actress|celebrity|blockbuster|premiere|movies?|films?|soundtrack|starring|biopic)\b/i;

const CULTURE_CUE_REGEX =
  /\b(architecture biennale|architecture|art exhibition|contemporary art|literature|literary festival|booker|pulitzer|museum|heritage|gallery|biennale|sculpture|classical music|theatre festival)\b/i;

const SPORTS_STRONG_REGEX =
  /\b(cricket|ipl|bcci|t20|t20i|odi|wickets?|kohli|rohit sharma|bumrah|shubman gill|dhoni|suryakumar|premier league|champions league|europa league|fifa|la liga|bundesliga|serie a|messi|ronaldo|mbappe|haaland|formula 1|grand prix|verstappen|hamilton|wimbledon|grand slam|french open|us open|australian open|atp|wta|djokovic|alcaraz|sinner|nadal|nba|nfl|nhl|mlb|ncaa|cfp|cotton bowl|super bowl|touchdown|quarterfinal|semifinal|wtl|pkl|isl|steelers|ravens|blackhawks|lakers|celtics|warriors|yankees|dodgers|olympics|paralympics|badminton|bwf|pv sindhu|lakshya sen|chess|fide|gukesh|praggnanandhaa|carlsen|indian super league|pro kabaddi|test cricket|test match|test series|cricket match|odi match|t20 match|world cup|strike rate|hockey india)\b/i;

const INDIA_MARKETS_STRONG_REGEX =
  /\b(sensex|nifty|bank nifty|bse|nse|sebi|rbi|repo rate|mpc|dalal street|gift nifty|fii|fiis|dii|diis|rupee|inr|lakh crore|crore|irdai|nclt|nclat|ibbi|gst collection|ipo allotment|grey market|gmp|f&o|upper circuit|lower circuit|midcap|smallcap|mutual fund|amfi|sip inflows?)\b/i;

const GLOBAL_BUSINESS_STRONG_REGEX =
  /\b(wall street|s&p\s*500|nasdaq|dow jones|federal reserve|fomc|fed rate|treasury yields?|ecb|european central bank|bank of japan|boj|bank of england|boe|brent crude|wti crude|opec|imf|world bank|ftse|nikkei|hang seng|dax|cac 40|eurozone)\b/i;

const SHARED_FINANCE_REGEX =
  /\b(quarterly results|net profit|ebitda|dividend|buyback|ipo|qip|fpo|inflation|cpi|wpi|gdp|central bank|tariffs?|bonds?|stock market|stocks?|equities|shares?|blue[-\s]+chip|chip stocks?|earnings|guidance|revenue|mergers?|acquisitions?|block deal|interest rates?|bond yields?)\b/i;

const POLITICS_STRONG_REGEX =
  /\b(lok sabha|rajya sabha|parliament|election commission|supreme court|high court|constitution bench|union cabinet|prime minister|chief minister|governor|assembly polls?|by-election|pib|bill passed|ordinance|bjp|congress party|indian national congress|dmk|aiadmk|aap|tmc|cpi\(m\)|nda|india bloc|opposition|mp|mla|parliamentary|poll campaign|voter turnout)\b/i;

const WORLD_STRONG_REGEX =
  /\b(ukraine|russia|kremlin|gaza|israel|idf|hamas|hezbollah|iran|tehran|pentagon|white house|state department|european union|nato|un security council|unsc|united nations|beijing|taiwan|tokyo|london|berlin|paris|moscow|kyiv|ceasefire|airstrike|airstrikes|embassy|foreigners|donald trump|joe biden|zelensky|vladimir putin|xi jinping|netanyahu|geopolitical)\b/i;

const FOREIGN_NEIGHBOR_DOMESTIC_REGEX =
  /\b(nepal|kathmandu|pokhara|sri lanka|colombo|kandy|bangladesh|dhaka|chittagong|maldives|male|bhutan|thimphu|islamabad|lahore|karachi|kabul|afghanistan|myanmar|yangon)\b/i;

const TECH_STRONG_REGEX =
  /\b(artificial intelligence|generative ai|llm|llms|openai|anthropic|chatgpt|gemini ai|claude ai|nvidia|semiconductors?|tsmc|qualcomm|intel|amd|foundry|apple|iphone|ios|android|microsoft|google|meta ai|cybersecurity|cyberattack|ransomware|zero-day|data breach|open source|saas|startup funding|unicorn|fintech|quantum computing|data center|gpu|microchip)\b/i;

const TECH_STAND_ALONE_AI_REGEX = /\bai\b/i;

const SCIENCE_STRONG_REGEX =
  /\b(isro|nasa|spacex|jwst|james webb|exoplanet|astrophysics|spacecraft|lunar|mars rover|chandrayaan|gaganyaan|aditya-l1|clinical trial|mrna|genome|crispr|vaccine|oncology|particle physics|cern|paleontology|climate model|asteroid|solar flare|supernova|black hole|quantum physics)\b/i;

function sanitizeClassifierText(text: string): string {
  return text
    .replace(NON_CINEMA_FILM_REGEX, ' ')
    .replace(NON_TECH_CHIP_REGEX, ' bluechipmarket ')
    .replace(CORP_DIRECTOR_REGEX, ' corporate_executive ');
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

  // 1. Hard-Locked Dedicated Single-Industry Feeds & Sources ONLY (bypassed on failover/Google News)
  if (allowHardLock) {
    if (feedId && HARD_LOCKED_FEED_IDS.has(feedId)) {
      const lockedCat = HARD_LOCKED_FEED_IDS.get(feedId)!;
      const subCategory =
        feedId === 'gnews-culture' || input.subCategory === 'culture'
          ? 'culture'
          : input.subCategory;
      return { category: lockedCat, subCategory };
    }

    for (const rule of HARD_LOCKED_SOURCE_MAP) {
      if (rule.pattern.test(source)) {
        const subCategory =
          rule.subCategory || (input.subCategory === 'culture' ? 'culture' : input.subCategory);
        return { category: rule.category, subCategory };
      }
    }
  }

  const hasIndiaContext =
    INDIA_PUBLISHER_REGEX.test(source) ||
    INDIA_CUE_REGEX.test(combinedRaw) ||
    RUPEE_SYMBOL_REGEX.test(combinedRaw);

  const hasIndiaMarketAuthority =
    hasIndiaContext || INDIA_BUSINESS_PUBLISHER_REGEX.test(source);

  const { baseline, cultureHint } = normalizeLegacyBaseline(input.defaultCat, hasIndiaMarketAuthority);

  // Initialize scores simultaneously across all 9 active desks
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

  const cleanTitle = sanitizeClassifierText(title);
  const cleanSummary = sanitizeClassifierText(summary);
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
  applyWeightedRegex('entertainment', ENTERTAINMENT_STRONG_REGEX, 6.0, 3.0);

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
  applyWeightedRegex('world', FOREIGN_NEIGHBOR_DOMESTIC_REGEX, 6.0, 3.0);
  if (
    FOREIGN_NEIGHBOR_DOMESTIC_REGEX.test(cleanTitle) &&
    !(INDIA_CUE_REGEX.test(cleanTitle) || RUPEE_SYMBOL_REGEX.test(cleanTitle))
  ) {
    scores.india -= 4.0;
  }

  // Tech & AI Strong
  const hasTechTitle =
    TECH_STRONG_REGEX.test(cleanTitle) || TECH_STAND_ALONE_AI_REGEX.test(cleanTitle);
  const hasTechSummary =
    Boolean(cleanSummary) &&
    (TECH_STRONG_REGEX.test(cleanSummary) || TECH_STAND_ALONE_AI_REGEX.test(cleanSummary));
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
  // (Except explicit biopics / documentaries / OTT series based on true events)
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

  // Domestic Civic/Crime/Weather Anchor (helps non-entertainment stories from portal feeds exit ENT)
  const domesticTarget: PrimaryDeskCategory = hasIndiaContext ? 'india' : 'world';
  if (DOMESTIC_CIVIC_SIGNAL_REGEX.test(cleanTitle)) {
    scores[domesticTarget] += 3.0;
  } else if (cleanSummary && DOMESTIC_CIVIC_SIGNAL_REGEX.test(cleanSummary)) {
    scores[domesticTarget] += 1.5;
  }

  // Indian National Anchor (prevents domestic civic/crime/metro/court items from leaking to World)
  if (hasIndiaContext && !WORLD_STRONG_REGEX.test(cleanTitle)) {
    scores.india += 1.8;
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

  const isCultureSub =
    finalCat === 'entertainment' &&
    (cultureHint ||
      input.subCategory === 'culture' ||
      CULTURE_CUE_REGEX.test(`${cleanTitle} ${cleanSummary}`));

  return {
    category: finalCat,
    subCategory: isCultureSub ? 'culture' : input.subCategory,
  };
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
