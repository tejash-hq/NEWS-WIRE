import { NewsItem } from '../types.js';

const DB_NAME = 'live_wire_brain_idb_v1';
const STORE_NAME = 'brain_state';
const STATE_KEY = 'v1';
const SAVE_DEBOUNCE_MS = 2500;

const FEATURE_DIM = 10;
const INTERACTION_DIM = 6;
const COV_SIZE = FEATURE_DIM * FEATURE_DIM;
const PRIOR_WEIGHTS: readonly number[] = [1.0, 0.85, 0.75, 0.65, 0.9, 0.7, 0.8, 0.6, 0.55, 0.5];
const INITIAL_COUNT = 4;
const INITIAL_COV_DIAG = 1 / INITIAL_COUNT;
const FORGETTING_GAMMA = 0.996;
const MAX_COV_DIAG = 1.0;
const EXPLORE_ALPHA = 0.22;
const L2_REG = 0.015;
const INTERACTION_L2 = 0.02;

const MAX_SEEN_SIGNATURES = 250;
const MAX_SESSION_CAT_KEYS = 80;
const MAX_SCOOP_PUBLISHERS = 180;
const MAX_SEEN_CLUSTER_IDS = 1500;
const SCOOP_BATCH_DECAY = 0.995;

const PPMI_MAX_DOCS = 1500;
const PPMI_MAX_VOCAB = 600;
const PPMI_MAX_NEIGHBORS = 14;
const PPMI_MIN_SCORE = 1.25;
const PPMI_MAX_DOC_TOKENS = 18;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const ORIGIN_WINDOW_MS = 90 * 1000;
const FOLLOW_UP_MIN_DELAY_MS = 10 * 60 * 1000;

export interface PublisherScoopStat {
  scoops: number;
  followUps: number;
  clusterAppearances: number;
}

export interface PersistedLivingBrainState {
  weights: number[];
  counts: number[];
  covInv?: number[];
  interactionWeights?: number[];
  step: number;
  sessionCategoryMatrix: Record<string, number>;
  seenStorySignatures: string[];
  publisherScoopStats: Record<string, PublisherScoopStat>;
  seenClusterIds: string[];
  updatedAt: number;
}

export interface PpmiNeighbor {
  token: string;
  ppmi: number;
}

export interface PpmiGraph {
  docCount: number;
  neighbors: Map<string, PpmiNeighbor[]>;
  builtAtMs: number;
}

export interface BanditContext {
  tokenAffinityNorm: number;
  scoopScore: number;
  semanticQuerySim: number;
  sessionBucket: 0 | 1 | 2 | 3;
  nowMs?: number;
}

export interface LinUcbScore {
  exploit: number;
  exploreUcb: number;
  total: number;
}

const URGENCY_FEATURE_VALUE: Record<NewsItem['urgency'], number> = {
  flash: 1.0,
  developing: 0.6,
  bulletin: 0.3,
  standard: 0.1,
};

const SIGNATURE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after',
  'amid', 'about', 'under', 'above', 'more', 'than', 'will', 'have', 'has', 'had',
  'been', 'were', 'was', 'are', 'not', 'but', 'all', 'its', 'their', 'says', 'said',
  'live', 'news', 'latest', 'breaking', 'update', 'updates', 'report', 'reports',
  'today', 'now', 'new', 'india', 'indian', 'global', 'world', 'market', 'markets',
  'ahead', 'amid', 'during', 'between', 'against', 'before', 'since', 'until',
]);

function createDefaultCovInv(): number[] {
  const mat = new Array<number>(COV_SIZE).fill(0);
  for (let i = 0; i < FEATURE_DIM; i++) {
    mat[i * FEATURE_DIM + i] = INITIAL_COV_DIAG;
  }
  return mat;
}

function createDefaultInteractionWeights(): number[] {
  return new Array<number>(INTERACTION_DIM).fill(0);
}

function createDefaultState(): PersistedLivingBrainState {
  return {
    weights: [...PRIOR_WEIGHTS],
    counts: Array.from({ length: FEATURE_DIM }, () => INITIAL_COUNT),
    covInv: createDefaultCovInv(),
    interactionWeights: createDefaultInteractionWeights(),
    step: 0,
    sessionCategoryMatrix: {},
    seenStorySignatures: [],
    publisherScoopStats: {},
    seenClusterIds: [],
    updatedAt: Date.now(),
  };
}

let brainState: PersistedLivingBrainState = createDefaultState();
let seenSignatureTokenSets: Set<string>[] = [];
let seenClusterIdSet: Set<string> = new Set();
let latestPpmiGraph: PpmiGraph | null = null;
let hydratePromise: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let isDirty = false;

let registeredCanonicalKeyFn: ((source: string) => string) | null = null;

/**
 * Registers the shared canonical publisher key resolver without introducing circular imports.
 */
export function registerBrainCanonicalKeyFn(fn: (source: string) => string): void {
  registeredCanonicalKeyFn = fn;
}

function defaultCanonicalKey(source: string): string {
  const cleaned = (source || '').trim().toLowerCase();
  if (!cleaned) return 'unknown';
  return cleaned
    .replace(/\b(the|online|digital|news|india|live)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '') || cleaned.replace(/[^a-z0-9]+/g, '');
}

function resolveCanonicalKey(
  source: string,
  canonicalKeyFn?: (source: string) => string
): string {
  if (canonicalKeyFn) return canonicalKeyFn(source);
  if (registeredCanonicalKeyFn) return registeredCanonicalKeyFn(source);
  return defaultCanonicalKey(source);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function sigmoid(x: number): number {
  if (x >= 12) return 1;
  if (x <= -12) return 0;
  return 1 / (1 + Math.exp(-x));
}

function extractEntitySignatureTokens(title: string): string[] {
  if (!title) return [];
  const raw = title.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const tok = raw[i];
    if (tok.length < 3 || SIGNATURE_STOPWORDS.has(tok) || seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
    if (out.length >= 6) break;
  }
  out.sort();
  return out;
}

function buildStorySignature(title: string): string {
  return extractEntitySignatureTokens(title).join('|');
}

function rebuildSignatureTokenSets(): void {
  const list = brainState.seenStorySignatures;
  seenSignatureTokenSets = new Array(list.length);
  for (let i = 0; i < list.length; i++) {
    seenSignatureTokenSets[i] = new Set(list[i] ? list[i].split('|') : []);
  }
}

function computeStoryNovelty(title: string): number {
  const tokens = extractEntitySignatureTokens(title);
  if (tokens.length === 0 || seenSignatureTokenSets.length === 0) return 1.0;

  let strongMatches = 0;
  let partialOverlap = 0;
  const startIdx = Math.max(0, seenSignatureTokenSets.length - MAX_SEEN_SIGNATURES);

  for (let i = startIdx; i < seenSignatureTokenSets.length; i++) {
    const sigSet = seenSignatureTokenSets[i];
    if (sigSet.size === 0) continue;
    let shared = 0;
    for (let t = 0; t < tokens.length; t++) {
      if (sigSet.has(tokens[t])) shared++;
    }
    if (shared === 0) continue;
    const ratio = shared / Math.min(tokens.length, sigSet.size);
    if (ratio >= 0.6) {
      strongMatches++;
      if (strongMatches >= 2) return 0.15;
    } else if (ratio >= 0.4 && ratio > partialOverlap) {
      partialOverlap = ratio;
    }
  }

  if (strongMatches === 1) return 0.45;
  if (partialOverlap >= 0.4) return 0.72;
  return 1.0;
}

function pushSeenSignature(title: string): void {
  const sig = buildStorySignature(title);
  if (!sig) return;

  const existingIdx = brainState.seenStorySignatures.indexOf(sig);
  if (existingIdx !== -1) {
    brainState.seenStorySignatures.splice(existingIdx, 1);
    seenSignatureTokenSets.splice(existingIdx, 1);
  }
  brainState.seenStorySignatures.push(sig);
  seenSignatureTokenSets.push(new Set(sig.split('|')));

  if (brainState.seenStorySignatures.length > MAX_SEEN_SIGNATURES) {
    const excess = brainState.seenStorySignatures.length - MAX_SEEN_SIGNATURES;
    brainState.seenStorySignatures.splice(0, excess);
    seenSignatureTokenSets.splice(0, excess);
  }
}

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function openBrainDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Brain IDB open failed'));
    } catch (err) {
      reject(err);
    }
  });
}

function sanitizePersistedState(raw: unknown): PersistedLivingBrainState {
  const defaults = createDefaultState();
  if (!raw || typeof raw !== 'object') return defaults;
  const parsed = raw as Partial<PersistedLivingBrainState>;

  const weights =
    Array.isArray(parsed.weights) && parsed.weights.length === FEATURE_DIM
      ? parsed.weights.map((w, i) =>
          typeof w === 'number' && Number.isFinite(w) ? clamp(w, -1.5, 2.5) : PRIOR_WEIGHTS[i]
        )
      : defaults.weights;

  const counts =
    Array.isArray(parsed.counts) && parsed.counts.length === FEATURE_DIM
      ? parsed.counts.map((c) =>
          typeof c === 'number' && Number.isFinite(c) && c >= 1 ? c : INITIAL_COUNT
        )
      : defaults.counts;

  let covInv = createDefaultCovInv();
  if (Array.isArray(parsed.covInv) && parsed.covInv.length === COV_SIZE) {
    let allFinite = true;
    const candidate = new Array<number>(COV_SIZE);
    for (let i = 0; i < COV_SIZE; i++) {
      const v = parsed.covInv[i];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        allFinite = false;
        break;
      }
      candidate[i] = v;
    }
    if (allFinite) {
      for (let i = 0; i < FEATURE_DIM; i++) {
        const diagIdx = i * FEATURE_DIM + i;
        candidate[diagIdx] = clamp(candidate[diagIdx], 1e-4, MAX_COV_DIAG);
        for (let j = i + 1; j < FEATURE_DIM; j++) {
          const avg = 0.5 * (candidate[i * FEATURE_DIM + j] + candidate[j * FEATURE_DIM + i]);
          candidate[i * FEATURE_DIM + j] = avg;
          candidate[j * FEATURE_DIM + i] = avg;
        }
      }
      covInv = candidate;
    }
  }

  const interactionWeights =
    Array.isArray(parsed.interactionWeights) &&
    parsed.interactionWeights.length === INTERACTION_DIM
      ? parsed.interactionWeights.map((w) =>
          typeof w === 'number' && Number.isFinite(w) ? clamp(w, -1.2, 1.8) : 0
        )
      : createDefaultInteractionWeights();

  const step =
    typeof parsed.step === 'number' && Number.isFinite(parsed.step) && parsed.step >= 0
      ? Math.floor(parsed.step)
      : 0;

  const sessionCategoryMatrix: Record<string, number> = {};
  if (parsed.sessionCategoryMatrix && typeof parsed.sessionCategoryMatrix === 'object') {
    for (const [k, v] of Object.entries(parsed.sessionCategoryMatrix)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        sessionCategoryMatrix[k] = clamp(v, -4, 4);
      }
    }
  }

  const seenStorySignatures = Array.isArray(parsed.seenStorySignatures)
    ? parsed.seenStorySignatures
        .filter((s): s is string => typeof s === 'string' && s.length > 0)
        .slice(-MAX_SEEN_SIGNATURES)
    : [];

  const publisherScoopStats: Record<string, PublisherScoopStat> = {};
  if (parsed.publisherScoopStats && typeof parsed.publisherScoopStats === 'object') {
    for (const [k, v] of Object.entries(parsed.publisherScoopStats)) {
      if (
        v &&
        typeof v === 'object' &&
        typeof v.scoops === 'number' &&
        typeof v.followUps === 'number' &&
        typeof v.clusterAppearances === 'number'
      ) {
        publisherScoopStats[k] = {
          scoops: Math.max(0, v.scoops),
          followUps: Math.max(0, v.followUps),
          clusterAppearances: Math.max(0, v.clusterAppearances),
        };
      }
    }
  }

  const seenClusterIds = Array.isArray(parsed.seenClusterIds)
    ? parsed.seenClusterIds
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
        .slice(-MAX_SEEN_CLUSTER_IDS)
    : [];

  return {
    weights,
    counts,
    covInv,
    interactionWeights,
    step,
    sessionCategoryMatrix,
    seenStorySignatures,
    publisherScoopStats,
    seenClusterIds,
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
  };
}

function mergeHydratedState(loaded: PersistedLivingBrainState): void {
  // If no local mutations occurred before hydration finished, adopt loaded directly
  if (!isDirty && brainState.step === 0 && Object.keys(brainState.publisherScoopStats).length === 0) {
    brainState = loaded;
  } else {
    // Merge publisher stats & signatures so early worker/main events are preserved
    for (const [pubKey, stat] of Object.entries(loaded.publisherScoopStats)) {
      const existing = brainState.publisherScoopStats[pubKey];
      if (!existing) {
        brainState.publisherScoopStats[pubKey] = { ...stat };
      } else {
        existing.scoops = Math.max(existing.scoops, stat.scoops);
        existing.followUps = Math.max(existing.followUps, stat.followUps);
        existing.clusterAppearances = Math.max(existing.clusterAppearances, stat.clusterAppearances);
      }
    }
    if (loaded.step > brainState.step) {
      brainState.weights = [...loaded.weights];
      brainState.counts = [...loaded.counts];
      brainState.covInv =
        Array.isArray(loaded.covInv) && loaded.covInv.length === COV_SIZE
          ? [...loaded.covInv]
          : createDefaultCovInv();
      brainState.interactionWeights =
        Array.isArray(loaded.interactionWeights) &&
        loaded.interactionWeights.length === INTERACTION_DIM
          ? [...loaded.interactionWeights]
          : createDefaultInteractionWeights();
      brainState.step = loaded.step;
    }
    for (const [k, v] of Object.entries(loaded.sessionCategoryMatrix)) {
      if (!(k in brainState.sessionCategoryMatrix)) {
        brainState.sessionCategoryMatrix[k] = v;
      }
    }
    const sigUnion = new Set<string>([...loaded.seenStorySignatures, ...brainState.seenStorySignatures]);
    brainState.seenStorySignatures = Array.from(sigUnion).slice(-MAX_SEEN_SIGNATURES);

    const clusterUnion = new Set<string>([...loaded.seenClusterIds, ...brainState.seenClusterIds]);
    brainState.seenClusterIds = Array.from(clusterUnion).slice(-MAX_SEEN_CLUSTER_IDS);
  }

  seenClusterIdSet = new Set(brainState.seenClusterIds);
  rebuildSignatureTokenSets();
}

/**
 * Asynchronously hydrates the Living Brain state from IndexedDB.
 * Safe in both Window and Web Worker contexts with graceful in-memory fallback.
 */
export function initLivingBrainFromIdb(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  if (!hasIndexedDb()) {
    hydratePromise = Promise.resolve();
    return hydratePromise;
  }

  hydratePromise = (async () => {
    let db: IDBDatabase | null = null;
    try {
      db = await openBrainDatabase();
      const loaded = await new Promise<unknown>((resolve, reject) => {
        const tx = db!.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(STATE_KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Brain IDB read failed'));
      });
      if (loaded) {
        mergeHydratedState(sanitizePersistedState(loaded));
      }
    } catch {
      // Graceful in-memory fallback when IndexedDB is unavailable or blocked
    } finally {
      try {
        db?.close();
      } catch {
        // ignore close errors
      }
    }
  })();

  return hydratePromise;
}

async function flushBrainStateToIdb(): Promise<void> {
  if (!hasIndexedDb()) return;
  let db: IDBDatabase | null = null;
  try {
    brainState.updatedAt = Date.now();
    const snapshot: PersistedLivingBrainState = {
      weights: [...brainState.weights],
      counts: [...brainState.counts],
      covInv:
        Array.isArray(brainState.covInv) && brainState.covInv.length === COV_SIZE
          ? [...brainState.covInv]
          : createDefaultCovInv(),
      interactionWeights:
        Array.isArray(brainState.interactionWeights) &&
        brainState.interactionWeights.length === INTERACTION_DIM
          ? [...brainState.interactionWeights]
          : createDefaultInteractionWeights(),
      step: brainState.step,
      sessionCategoryMatrix: { ...brainState.sessionCategoryMatrix },
      seenStorySignatures: [...brainState.seenStorySignatures],
      publisherScoopStats: { ...brainState.publisherScoopStats },
      seenClusterIds: [...brainState.seenClusterIds],
      updatedAt: brainState.updatedAt,
    };
    db = await openBrainDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(snapshot, STATE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Brain IDB write failed'));
    });
    isDirty = false;
  } catch {
    // Graceful in-memory fallback
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

function scheduleBrainSave(): void {
  isDirty = true;
  // Main window thread is the sole IndexedDB writer to prevent worker/main split-brain overwrites
  if (typeof window === 'undefined' || !hasIndexedDb()) return;
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void flushBrainStateToIdb();
  }, SAVE_DEBOUNCE_MS);
}

// --- a) IST Session Regime Helper ---

/**
 * Returns the IST (UTC + 5.5h) trading/news session bucket:
 * 0 = Morning Market (06:00–11:59 IST)
 * 1 = Midday/Close (12:00–16:59 IST)
 * 2 = Evening Global/US (17:00–22:59 IST)
 * 3 = Night Desk (23:00–05:59 IST)
 */
export function getIstSessionBucket(nowMs = Date.now()): 0 | 1 | 2 | 3 {
  const istHour = new Date(nowMs + IST_OFFSET_MS).getUTCHours();
  if (istHour >= 6 && istHour < 12) return 0;
  if (istHour >= 12 && istHour < 17) return 1;
  if (istHour >= 17 && istHour < 23) return 2;
  return 3;
}

// --- b) Engine 1: Diagonal LinUCB Contextual Bandit & Online SGD Learner ---

/**
 * Extracts 10 normalized contextual features in [0, 1] for the LinUCB bandit.
 */
export function extractBanditFeatures(item: NewsItem, context: BanditContext): Float64Array {
  const features = new Float64Array(FEATURE_DIM);
  const nowMs = context.nowMs ?? Date.now();
  const pubMs = Date.parse(item.publishedAt || '');
  const ageMin = Number.isFinite(pubMs) && pubMs > 0 ? Math.max(0, (nowMs - pubMs) / 60000) : 720;
  const wireCount = item.velocityWiresCount || 1 + (item.clusteredSources?.length || 0);
  const signalCount = item.signalTags?.length || 0;
  const figureCount = Math.min(3, item.extractedFigures?.length || 0);
  const sessionKey = `${context.sessionBucket}::${item.category}`;
  const sessionWeight = brainState.sessionCategoryMatrix[sessionKey] || 0;

  features[0] = Math.exp(-ageMin / 120);
  features[1] = Math.min(1, Math.log2(1 + wireCount) / 3.2);
  features[2] = item.isSurge ? 1 : 0;
  features[3] = URGENCY_FEATURE_VALUE[item.urgency] ?? 0.1;
  features[4] = clamp((context.tokenAffinityNorm + 1) / 2, 0, 1);
  features[5] = Math.min(1, signalCount * 0.4 + figureCount * 0.25);
  features[6] = clamp(
    Number.isFinite(context.scoopScore) ? context.scoopScore : 0.35,
    0,
    1
  );
  features[7] = sigmoid(sessionWeight);
  features[8] = computeStoryNovelty(item.title);
  features[9] = clamp(context.semanticQuerySim, 0, 1);

  return features;
}

// --- b) Engine 1: Discounted Sherman-Morrison Full-Covariance LinUCB & Interaction Learner ---

/**
 * Computes 6 bounded cross-feature interaction terms in [0, 1] for non-linear synergies.
 */
export function computeInteractionFeatures(f: Float64Array): Float64Array {
  const ix = new Float64Array(INTERACTION_DIM);
  ix[0] = clamp((f[0] || 0) * (f[2] || 0), 0, 1); // Freshness × Velocity Surge
  ix[1] = clamp((f[3] || 0) * (f[5] || 0), 0, 1); // Urgency × Macro/Signal Figure Density
  ix[2] = clamp((f[6] || 0) * (f[1] || 0), 0, 1); // First-Mover Scoop × Multi-Wire Corroboration
  ix[3] = clamp((f[4] || 0) * (f[7] || 0), 0, 1); // Personal Token Affinity × IST Session Regime
  ix[4] = clamp((f[8] || 0) * (f[3] || 0), 0, 1); // Story Novelty × Urgency
  ix[5] = clamp((f[9] || 0) * (f[4] || 0), 0, 1); // PPMI Semantic Query Sim × Personal Affinity
  return ix;
}

function ensureCovInv(): number[] {
  if (!Array.isArray(brainState.covInv) || brainState.covInv.length !== COV_SIZE) {
    brainState.covInv = createDefaultCovInv();
  }
  return brainState.covInv;
}

function ensureInteractionWeights(): number[] {
  if (
    !Array.isArray(brainState.interactionWeights) ||
    brainState.interactionWeights.length !== INTERACTION_DIM
  ) {
    brainState.interactionWeights = createDefaultInteractionWeights();
  }
  return brainState.interactionWeights;
}

/**
 * Scores a 10-D feature vector with Full-Covariance LinUCB + 6 cross-feature interactions.
 */
export function scoreStoryWithLinUCB(features: Float64Array): LinUcbScore {
  const weights = brainState.weights;
  const covInv = ensureCovInv();
  const ixWeights = ensureInteractionWeights();
  const ix = computeInteractionFeatures(features);
  let exploit = 0;

  for (let i = 0; i < FEATURE_DIM; i++) {
    const f = features[i] || 0;
    exploit += (weights[i] ?? PRIOR_WEIGHTS[i]) * f;
  }
  for (let k = 0; k < INTERACTION_DIM; k++) {
    exploit += (ixWeights[k] ?? 0) * ix[k];
  }

  let quadUncertainty = 0;
  for (let i = 0; i < FEATURE_DIM; i++) {
    const fi = features[i] || 0;
    if (fi === 0) continue;
    const rowOff = i * FEATURE_DIM;
    let rowDot = 0;
    for (let j = 0; j < FEATURE_DIM; j++) {
      rowDot += covInv[rowOff + j] * (features[j] || 0);
    }
    quadUncertainty += fi * rowDot;
  }

  const exploreUcb = EXPLORE_ALPHA * Math.sqrt(Math.max(0, quadUncertainty));
  return {
    exploit,
    exploreUcb,
    total: exploit + exploreUcb,
  };
}

/**
 * Trains the Full-Covariance LinUCB bandit online using discounted Sherman-Morrison
 * rank-1 covariance updates and residual-error regularized SGD on base + interaction weights.
 */
export function trainBanditOnline(
  item: NewsItem,
  rewardSignal: number,
  contextOverride?: Partial<BanditContext>
): void {
  if (!item?.title || !Number.isFinite(rewardSignal) || rewardSignal === 0) return;

  const reward = clamp(rewardSignal, -1.5, 2.0);
  const nowMs = contextOverride?.nowMs ?? Date.now();
  const sessionBucket = contextOverride?.sessionBucket ?? getIstSessionBucket(nowMs);
  const scoopScore =
    contextOverride?.scoopScore ?? getPublisherBayesianScoopScore(item.source).score;
  const features = extractBanditFeatures(item, {
    tokenAffinityNorm: contextOverride?.tokenAffinityNorm ?? (reward > 0 ? 0.5 : -0.35),
    scoopScore,
    semanticQuerySim: contextOverride?.semanticQuerySim ?? 0,
    sessionBucket,
    nowMs,
  });

  const ix = computeInteractionFeatures(features);
  const predictedExploit = scoreStoryWithLinUCB(features).exploit;
  const err = clamp(reward - predictedExploit, -2.0, 2.0);

  // Discounted covariance inflation with symmetric diagonal capping
  const covInv = ensureCovInv();
  const invGamma = 1 / FORGETTING_GAMMA;
  for (let i = 0; i < COV_SIZE; i++) {
    covInv[i] *= invGamma;
  }
  for (let i = 0; i < FEATURE_DIM; i++) {
    const diagIdx = i * FEATURE_DIM + i;
    const diag = covInv[diagIdx];
    if (diag > MAX_COV_DIAG) {
      const scale = Math.sqrt(MAX_COV_DIAG / diag);
      const rowOff = i * FEATURE_DIM;
      for (let j = 0; j < FEATURE_DIM; j++) {
        covInv[rowOff + j] *= scale;
        covInv[j * FEATURE_DIM + i] *= scale;
      }
      covInv[diagIdx] = MAX_COV_DIAG;
    }
  }

  // Exact Sherman-Morrison rank-1 update: A^-1 <- A^-1 - (v v^T) / (1 + f^T v)
  const v = new Float64Array(FEATURE_DIM);
  let denom = 1;
  for (let i = 0; i < FEATURE_DIM; i++) {
    const rowOff = i * FEATURE_DIM;
    let sum = 0;
    for (let j = 0; j < FEATURE_DIM; j++) {
      sum += covInv[rowOff + j] * features[j];
    }
    v[i] = sum;
    denom += features[i] * sum;
  }
  if (denom > 1e-9) {
    const invDenom = 1 / denom;
    for (let i = 0; i < FEATURE_DIM; i++) {
      const rowOff = i * FEATURE_DIM;
      const vi = v[i] * invDenom;
      for (let j = i; j < FEATURE_DIM; j++) {
        const nextVal = covInv[rowOff + j] - vi * v[j];
        if (i === j) {
          covInv[rowOff + j] = clamp(nextVal, 1e-4, MAX_COV_DIAG);
        } else {
          const symVal = 0.5 * (nextVal + (covInv[j * FEATURE_DIM + i] - v[j] * invDenom * v[i]));
          covInv[rowOff + j] = symVal;
          covInv[j * FEATURE_DIM + i] = symVal;
        }
      }
    }
  }

  const lr = 0.045 / Math.sqrt(1 + brainState.step * 0.01);
  for (let i = 0; i < FEATURE_DIM; i++) {
    const f = features[i];
    const prior = PRIOR_WEIGHTS[i];
    const w = brainState.weights[i] ?? prior;
    const grad = err * f - L2_REG * (w - prior);
    brainState.weights[i] = clamp(w + lr * grad, -1.5, 2.5);
    brainState.counts[i] = Math.max(
      1,
      (brainState.counts[i] ?? INITIAL_COUNT) * FORGETTING_GAMMA + f * f
    );
  }

  const ixWeights = ensureInteractionWeights();
  for (let k = 0; k < INTERACTION_DIM; k++) {
    const wIx = ixWeights[k] ?? 0;
    const gradIx = err * ix[k] - INTERACTION_L2 * wIx;
    ixWeights[k] = clamp(wIx + lr * 0.7 * gradIx, -1.2, 1.8);
  }

  if (item.category && item.category !== 'all') {
    const key = `${sessionBucket}::${item.category}`;
    const prev = brainState.sessionCategoryMatrix[key] || 0;
    brainState.sessionCategoryMatrix[key] = clamp(prev + reward * 0.22, -4, 4);

    const keys = Object.keys(brainState.sessionCategoryMatrix);
    if (keys.length > MAX_SESSION_CAT_KEYS) {
      keys.sort(
        (a, b) =>
          Math.abs(brainState.sessionCategoryMatrix[b]) -
          Math.abs(brainState.sessionCategoryMatrix[a])
      );
      const nextMatrix: Record<string, number> = {};
      for (let i = 0; i < MAX_SESSION_CAT_KEYS; i++) {
        nextMatrix[keys[i]] = brainState.sessionCategoryMatrix[keys[i]];
      }
      brainState.sessionCategoryMatrix = nextMatrix;
    }
  }

  if (reward > 0) {
    pushSeenSignature(item.title);
  }

  brainState.step += 1;
  scheduleBrainSave();
}

// --- c) Engine 2: Sliding-Window PPMI Semantic Co-Occurrence Graph ---

/**
 * Builds a sliding-window Positive Pointwise Mutual Information (PPMI) co-occurrence
 * graph across the newest 1,500 dispatches and caches it as the active brain graph.
 */
export function buildPpmiSemanticGraph(
  items: NewsItem[],
  tokenizeFn: (text: string) => string[]
): PpmiGraph {
  const docCount = Math.min(items.length, PPMI_MAX_DOCS);
  if (docCount < 4) {
    const empty: PpmiGraph = { docCount, neighbors: new Map(), builtAtMs: Date.now() };
    latestPpmiGraph = empty;
    return empty;
  }

  // Pass 1: document frequency + cached token lists per document
  const dfMap = new Map<string, number>();
  const docTokenLists: string[][] = new Array(docCount);

  for (let i = 0; i < docCount; i++) {
    const item = items[i];
    const lead = item.summary ? item.summary.slice(0, 160) : '';
    const text = lead ? `${item.title} ${lead}` : item.title;
    const rawTokens = tokenizeFn(text);
    const seen = new Set<string>();
    const uniqueDocTokens: string[] = [];

    for (let t = 0; t < rawTokens.length; t++) {
      const tok = rawTokens[t];
      if (!tok || tok.length < 2 || seen.has(tok)) continue;
      seen.add(tok);
      uniqueDocTokens.push(tok);
      dfMap.set(tok, (dfMap.get(tok) || 0) + 1);
      if (uniqueDocTokens.length >= PPMI_MAX_DOC_TOKENS) break;
    }
    docTokenLists[i] = uniqueDocTokens;
  }

  // Keep top 600 informative tokens with 2 <= df <= 0.35 * N
  const maxDf = Math.floor(docCount * 0.35);
  const vocabCandidates: [string, number][] = [];
  for (const [tok, df] of dfMap.entries()) {
    if (df >= 2 && df <= maxDf) {
      vocabCandidates.push([tok, df]);
    }
  }
  vocabCandidates.sort((a, b) => b[1] - a[1]);
  if (vocabCandidates.length > PPMI_MAX_VOCAB) {
    vocabCandidates.length = PPMI_MAX_VOCAB;
  }

  const vocabSize = vocabCandidates.length;
  if (vocabSize < 2) {
    const empty: PpmiGraph = { docCount, neighbors: new Map(), builtAtMs: Date.now() };
    latestPpmiGraph = empty;
    return empty;
  }

  const vocabIndex = new Map<string, number>();
  const vocabTokens: string[] = new Array(vocabSize);
  const vocabDf = new Uint32Array(vocabSize);
  for (let i = 0; i < vocabSize; i++) {
    vocabTokens[i] = vocabCandidates[i][0];
    vocabDf[i] = vocabCandidates[i][1];
    vocabIndex.set(vocabCandidates[i][0], i);
  }

  // Pass 2: symmetric pair co-occurrence counting using integer-packed keys
  const pairCounts = new Map<number, number>();
  const indices: number[] = [];

  for (let i = 0; i < docCount; i++) {
    const toks = docTokenLists[i];
    indices.length = 0;
    for (let t = 0; t < toks.length; t++) {
      const idx = vocabIndex.get(toks[t]);
      if (idx !== undefined) indices.push(idx);
    }
    const len = indices.length;
    if (len < 2) continue;
    for (let a = 0; a < len; a++) {
      const u = indices[a];
      for (let b = a + 1; b < len; b++) {
        const v = indices[b];
        const key = u < v ? u * PPMI_MAX_VOCAB + v : v * PPMI_MAX_VOCAB + u;
        pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
      }
    }
  }

  // Pass 3: compute PPMI & keep top 14 neighbors (>= 1.25) per token
  const adjLists: PpmiNeighbor[][] = new Array(vocabSize);
  for (let i = 0; i < vocabSize; i++) {
    adjLists[i] = [];
  }

  for (const [packedKey, co] of pairCounts.entries()) {
    if (co < 2) continue;
    const u = Math.floor(packedKey / PPMI_MAX_VOCAB);
    const v = packedKey - u * PPMI_MAX_VOCAB;
    const ratio = (co * docCount) / (vocabDf[u] * vocabDf[v]);
    if (ratio <= 1) continue;
    const ppmi = Math.log2(ratio);
    if (ppmi < PPMI_MIN_SCORE) continue;
    const rounded = Math.round(ppmi * 100) / 100;
    adjLists[u].push({ token: vocabTokens[v], ppmi: rounded });
    adjLists[v].push({ token: vocabTokens[u], ppmi: rounded });
  }

  const neighbors = new Map<string, PpmiNeighbor[]>();
  for (let i = 0; i < vocabSize; i++) {
    const list = adjLists[i];
    if (list.length === 0) continue;
    list.sort((a, b) => b.ppmi - a.ppmi);
    if (list.length > PPMI_MAX_NEIGHBORS) {
      list.length = PPMI_MAX_NEIGHBORS;
    }
    neighbors.set(vocabTokens[i], list);
  }

  const graph: PpmiGraph = { docCount, neighbors, builtAtMs: Date.now() };
  latestPpmiGraph = graph;
  return graph;
}

export interface SerializedPpmiGraph {
  docCount: number;
  entries: [string, PpmiNeighbor[]][];
  builtAtMs: number;
}

export function serializePpmiGraph(graph: PpmiGraph | null): SerializedPpmiGraph | undefined {
  if (!graph) return undefined;
  return {
    docCount: graph.docCount,
    entries: Array.from(graph.neighbors.entries()),
    builtAtMs: graph.builtAtMs,
  };
}

export function hydratePpmiGraphOnMain(raw?: SerializedPpmiGraph | null): void {
  if (!raw || !Array.isArray(raw.entries)) return;
  latestPpmiGraph = {
    docCount: raw.docCount,
    neighbors: new Map(raw.entries),
    builtAtMs: raw.builtAtMs,
  };
}

export function getLatestPpmiGraph(): PpmiGraph | null {
  return latestPpmiGraph;
}

/**
 * Expands seed tokens using high-PPMI semantic neighbors calibrated to weights in [0.35, 0.65].
 */
export function expandTokensViaPpmi(
  seedTokens: string[],
  graph?: PpmiGraph | null,
  maxExpansions = 6
): { token: string; weight: number }[] {
  const activeGraph = graph ?? latestPpmiGraph;
  if (!activeGraph || seedTokens.length === 0 || activeGraph.neighbors.size === 0) {
    return [];
  }

  const seedSet = new Set(seedTokens);
  const candidateScores = new Map<string, number>();

  for (let i = 0; i < seedTokens.length; i++) {
    const list = activeGraph.neighbors.get(seedTokens[i]);
    if (!list) continue;
    for (let j = 0; j < list.length; j++) {
      const nb = list[j];
      if (seedSet.has(nb.token)) continue;
      const prev = candidateScores.get(nb.token) || 0;
      if (nb.ppmi > prev) {
        candidateScores.set(nb.token, nb.ppmi);
      }
    }
  }

  if (candidateScores.size === 0) return [];

  const ranked = Array.from(candidateScores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxExpansions);

  return ranked.map(([token, ppmi]) => {
    const norm = clamp((ppmi - PPMI_MIN_SCORE) / 3.75, 0, 1);
    return {
      token,
      weight: Math.round((0.35 + 0.3 * norm) * 1000) / 1000,
    };
  });
}

// --- d) Engine 3: Bayesian Beta-Binomial Publisher First-Mover ("Scoop") Ledger ---

function prunePublisherScoopStats(): void {
  const entries = Object.entries(brainState.publisherScoopStats);
  if (entries.length <= MAX_SCOOP_PUBLISHERS) return;
  entries.sort((a, b) => b[1].clusterAppearances - a[1].clusterAppearances);
  const nextStats: Record<string, PublisherScoopStat> = {};
  for (let i = 0; i < MAX_SCOOP_PUBLISHERS; i++) {
    nextStats[entries[i][0]] = entries[i][1];
  }
  brainState.publisherScoopStats = nextStats;
}

/**
 * Observes corroborated multi-wire clusters (>= 3 distinct canonical publishers)
 * to credit T+0m first-movers with scoops and >10m laggards with follow-ups.
 */
export function observeClustersForScoopLedger(
  clusteredItems: NewsItem[],
  canonicalKeyFn?: (source: string) => string
): void {
  if (!clusteredItems || clusteredItems.length === 0) return;

  let mutated = false;
  const newlyScored: NewsItem[] = [];

  for (let i = 0; i < clusteredItems.length; i++) {
    const master = clusteredItems[i];
    const altSources = master.clusteredSources;
    if (!altSources || altSources.length < 2) continue;
    if (seenClusterIdSet.has(master.id)) continue;

    // Collect earliest timestamp per distinct canonical publisher
    const earliestByPub = new Map<string, number>();
    const masterPub = resolveCanonicalKey(master.source, canonicalKeyFn);
    const masterTs = Date.parse(master.publishedAt || '');
    if (Number.isFinite(masterTs) && masterTs > 0) {
      earliestByPub.set(masterPub, masterTs);
    }

    for (let j = 0; j < altSources.length; j++) {
      const alt = altSources[j];
      const pubKey = resolveCanonicalKey(alt.source, canonicalKeyFn);
      const ts = Date.parse(alt.publishedAt || '');
      if (!Number.isFinite(ts) || ts <= 0) continue;
      const prev = earliestByPub.get(pubKey);
      if (prev === undefined || ts < prev) {
        earliestByPub.set(pubKey, ts);
      }
    }

    if (earliestByPub.size >= 3) {
      newlyScored.push(master);
    }
  }

  if (newlyScored.length === 0) return;

  // Gently decay existing ledger counts once per newly observed batch
  for (const stat of Object.values(brainState.publisherScoopStats)) {
    stat.scoops *= SCOOP_BATCH_DECAY;
    stat.followUps *= SCOOP_BATCH_DECAY;
    stat.clusterAppearances *= SCOOP_BATCH_DECAY;
  }

  for (let i = 0; i < newlyScored.length; i++) {
    const master = newlyScored[i];
    const altSources = master.clusteredSources || [];
    const earliestByPub = new Map<string, number>();

    const masterPub = resolveCanonicalKey(master.source, canonicalKeyFn);
    const masterTs = Date.parse(master.publishedAt || '');
    if (Number.isFinite(masterTs) && masterTs > 0) {
      earliestByPub.set(masterPub, masterTs);
    }
    for (let j = 0; j < altSources.length; j++) {
      const alt = altSources[j];
      const pubKey = resolveCanonicalKey(alt.source, canonicalKeyFn);
      const ts = Date.parse(alt.publishedAt || '');
      if (!Number.isFinite(ts) || ts <= 0) continue;
      const prev = earliestByPub.get(pubKey);
      if (prev === undefined || ts < prev) {
        earliestByPub.set(pubKey, ts);
      }
    }

    const sorted = Array.from(earliestByPub.entries()).sort((a, b) => a[1] - b[1]);
    if (sorted.length < 3) continue;

    const originTs = sorted[0][1];
    for (let p = 0; p < sorted.length; p++) {
      const [pubKey, pubTs] = sorted[p];
      let stat = brainState.publisherScoopStats[pubKey];
      if (!stat) {
        stat = { scoops: 0, followUps: 0, clusterAppearances: 0 };
        brainState.publisherScoopStats[pubKey] = stat;
      }
      stat.clusterAppearances += 1;
      const delayMs = pubTs - originTs;
      if (delayMs <= ORIGIN_WINDOW_MS) {
        stat.scoops += 1.0;
      } else if (delayMs > FOLLOW_UP_MIN_DELAY_MS) {
        stat.followUps += 1.0;
      }
    }

    seenClusterIdSet.add(master.id);
    brainState.seenClusterIds.push(master.id);
    if (brainState.seenClusterIds.length > MAX_SEEN_CLUSTER_IDS) {
      const removed = brainState.seenClusterIds.shift();
      if (removed) seenClusterIdSet.delete(removed);
    }
    mutated = true;
  }

  if (mutated) {
    prunePublisherScoopStats();
    scheduleBrainSave();
  }
}

export function extractScoopStatsSnapshot(): {
  publisherScoopStats: Record<string, PublisherScoopStat>;
  seenClusterIds: string[];
} {
  const publisherScoopStats: Record<string, PublisherScoopStat> = {};
  for (const [pubKey, stat] of Object.entries(brainState.publisherScoopStats)) {
    publisherScoopStats[pubKey] = {
      scoops: stat.scoops,
      followUps: stat.followUps,
      clusterAppearances: stat.clusterAppearances,
    };
  }
  return {
    publisherScoopStats,
    seenClusterIds: [...brainState.seenClusterIds],
  };
}

export function mergeWorkerScoopStatsOnMain(snapshot?: {
  publisherScoopStats: Record<string, PublisherScoopStat>;
  seenClusterIds: string[];
}): void {
  if (!snapshot) return;

  let statsChanged = false;
  if (snapshot.publisherScoopStats && typeof snapshot.publisherScoopStats === 'object') {
    for (const [pubKey, incoming] of Object.entries(snapshot.publisherScoopStats)) {
      if (
        !incoming ||
        typeof incoming.scoops !== 'number' ||
        typeof incoming.followUps !== 'number' ||
        typeof incoming.clusterAppearances !== 'number'
      ) {
        continue;
      }
      const existing = brainState.publisherScoopStats[pubKey];
      if (!existing) {
        brainState.publisherScoopStats[pubKey] = {
          scoops: Math.max(0, incoming.scoops),
          followUps: Math.max(0, incoming.followUps),
          clusterAppearances: Math.max(0, incoming.clusterAppearances),
        };
        statsChanged = true;
      } else {
        const nextScoops = Math.max(existing.scoops, incoming.scoops);
        const nextFollowUps = Math.max(existing.followUps, incoming.followUps);
        const nextAppearances = Math.max(existing.clusterAppearances, incoming.clusterAppearances);
        if (
          nextScoops !== existing.scoops ||
          nextFollowUps !== existing.followUps ||
          nextAppearances !== existing.clusterAppearances
        ) {
          existing.scoops = nextScoops;
          existing.followUps = nextFollowUps;
          existing.clusterAppearances = nextAppearances;
          statsChanged = true;
        }
      }
    }
    if (statsChanged) {
      prunePublisherScoopStats();
    }
  }

  let addedNewCluster = false;
  if (Array.isArray(snapshot.seenClusterIds) && snapshot.seenClusterIds.length > 0) {
    for (let i = 0; i < snapshot.seenClusterIds.length; i++) {
      const id = snapshot.seenClusterIds[i];
      if (typeof id !== 'string' || !id || seenClusterIdSet.has(id)) continue;
      seenClusterIdSet.add(id);
      brainState.seenClusterIds.push(id);
      addedNewCluster = true;
    }
    if (brainState.seenClusterIds.length > MAX_SEEN_CLUSTER_IDS) {
      const excess = brainState.seenClusterIds.length - MAX_SEEN_CLUSTER_IDS;
      const removed = brainState.seenClusterIds.splice(0, excess);
      for (let i = 0; i < removed.length; i++) {
        seenClusterIdSet.delete(removed[i]);
      }
    }
  }

  if (addedNewCluster) {
    scheduleBrainSave();
  }
}

/**
 * Returns the Beta-Binomial posterior first-mover scoop score for a publisher.
 * Prior mean is 2.0 / 6.0 = 0.333. Proven first-movers require scoops >= 3 and score >= 0.48.
 */
export function getPublisherBayesianScoopScore(
  sourceName: string,
  canonicalKeyFn?: (source: string) => string
): { score: number; isProvenFirstMover: boolean } {
  const pubKey = resolveCanonicalKey(sourceName, canonicalKeyFn);
  const stat = brainState.publisherScoopStats[pubKey];
  if (!stat) {
    return { score: 2.0 / 6.0, isProvenFirstMover: false };
  }
  const score = (stat.scoops + 2.0) / (stat.scoops + stat.followUps + 6.0);
  return {
    score,
    isProvenFirstMover: stat.scoops >= 3 && score >= 0.48,
  };
}

// --- Phase 9B: Information-Gain Delta Analyzer, Negation-Aware Regime Sensor & PPMI Spike Context ---

export interface TimelineDeltaInsight {
  kind: 'origin' | 'reversal' | 'new_data' | 'new_angle' | 'corroboration';
  newFigures: string[];
  novelTerms: string[];
  noveltyRatio: number;
  badgeLabel: string;
}

export interface DeskRegimePulse {
  code:
    | 'risk_on'
    | 'risk_off'
    | 'hawkish'
    | 'dovish'
    | 'regulatory_tight'
    | 'geopolitical_stress'
    | 'balanced';
  label: string;
  tone: 'positive' | 'urgent' | 'warning' | 'neutral';
  summary: string;
  bullishCount: number;
  bearishCount: number;
}

const KNOWN_DELTA_ACRONYMS = new Set([
  'rbi', 'sebi', 'fed', 'nclt', 'gdp', 'cpi', 'wpi', 'pmi', 'ipo', 'ecb', 'boj',
  'boe', 'imf', 'wto', 'nse', 'bse', 'fii', 'dii', 'gst', 'upi', 'sec', 'cci',
  'ed', 'cbi', 'sc', 'hc', 'opec', 'nato', 'un', 'eu', 'us', 'uk', 'isro', 'ai',
  'ev', 'lng', 'brent', 'fomc', 'irdai', 'bcci', 'ipl',
]);

const DELTA_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after',
  'amid', 'about', 'under', 'above', 'more', 'than', 'will', 'have', 'has', 'had',
  'been', 'being', 'were', 'was', 'are', 'not', 'but', 'all', 'its', 'their',
  'says', 'said', 'say', 'tells', 'told', 'reports', 'report', 'reported',
  'news', 'live', 'updates', 'update', 'latest', 'breaking', 'today', 'just',
  'now', 'new', 'first', 'next', 'here', 'know', 'check', 'also', 'very',
  'much', 'most', 'some', 'such', 'only', 'then', 'them', 'they', 'there',
  'these', 'those', 'while', 'during', 'between', 'through', 'against',
  'before', 'since', 'until', 'without', 'within', 'ahead', 'likely', 'could',
  'would', 'should', 'may', 'can', 'calls', 'call', 'plan', 'plans', 'says',
  'move', 'moves', 'make', 'makes', 'made', 'take', 'takes', 'took', 'seen',
  'sees', 'gets', 'got', 'give', 'gives', 'shows', 'show', 'finds', 'find',
  'amidst', 'says', 'flags', 'notes', 'adds', 'added', 'says', 'claims',
  'according', 'sources', 'official', 'officials', 'india', 'indian', 'global',
  'world', 'market', 'markets', 'year', 'years', 'week', 'weeks', 'month',
  'months', 'days', 'time', 'story', 'full', 'details', 'reuters', 'bloomberg',
  'cnbc', 'mint', 'livemint', 'ndtv', 'hindu', 'times', 'express', 'pti', 'ani',
  'what', 'when', 'where', 'which', 'who', 'why', 'how', 'your', 'our', 'his',
  'her', 'back', 'down', 'still', 'even', 'many', 'into', 'onto', 'upon',
  'percent', 'crore', 'lakh', 'billion', 'million', 'trillion', 'rs', 'inr',
  'usd', 'basis', 'points', 'quarter', 'says',
]);

function normalizeDeltaToken(raw: string): string {
  const lower = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!lower) return '';
  if (KNOWN_DELTA_ACRONYMS.has(lower)) return lower;
  if (lower.length > 5 && lower.endsWith('ing')) return lower.slice(0, -3);
  if (lower.length > 4 && lower.endsWith('ies')) return `${lower.slice(0, -3)}y`;
  if (lower.length > 4 && lower.endsWith('es') && !lower.endsWith('ses')) return lower.slice(0, -2);
  if (lower.length > 4 && lower.endsWith('s') && !lower.endsWith('ss')) return lower.slice(0, -1);
  return lower;
}

function extractHeadlineDeltaTokens(text: string): { norm: string; display: string }[] {
  const out: { norm: string; display: string }[] = [];
  if (!text) return out;
  const words = text.split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const cleaned = words[i].replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase();
    const isAcronym = KNOWN_DELTA_ACRONYMS.has(lower);
    if (!isAcronym && cleaned.length < 4) continue;
    if (DELTA_STOPWORDS.has(lower)) continue;
    // Skip pure numbers (handled by extractFiguresFn)
    if (/^\d+$/.test(cleaned)) continue;
    const norm = normalizeDeltaToken(cleaned);
    if (!norm || DELTA_STOPWORDS.has(norm)) continue;
    if (!isAcronym && norm.length < 3) continue;
    const display = isAcronym
      ? cleaned.toUpperCase()
      : cleaned.length <= 5 && cleaned === cleaned.toUpperCase()
      ? cleaned
      : lower;
    out.push({ norm, display });
  }
  return out;
}

const TIMELINE_REVERSAL_CUE_REGEX =
  /\b(denies?|denied|reverses?|reversed|reversal|walks?\s+back|walked\s+back|retracts?|retracted|refutes?|refuted|clarifies?|clarification|debunks?|debunked|false\s+reports?|untrue|dismisses?|dismissed|rules?\s+out|ruled\s+out|calls?\s+off|called\s+off|scraps?|scrapped|suspends?|suspended|halts?|halted|u-?turn|backtracks?|backtracked|withdraws?|withdrawn|contradicts?|no\s+truth|no\s+plans?\s+to|not\s+true|fake\s+news|rubbishes?)\b/i;

const TIMELINE_BULLISH_CUE_REGEX =
  /\b(rally|rallies|rallied|surges?|surged|soars?|soared|hikes?|hiked|approves?|approved|allows?|allowed|clears?|cleared|raises?|raised|boosts?|boosted|upgrades?|upgraded|expands?|expanded|jumps?|jumped|beats?|rebounds?|gains?)\b/gi;

const TIMELINE_BEARISH_CUE_REGEX =
  /\b(crash(?:es|ed)?|plunges?|plunged|slumps?|slumped|tumbles?|tumbled|cuts?|bans?|banned|blocks?|blocked|penalizes?|penalized|fines?|fined|slashes?|slashed|downgrades?|downgraded|halts?|halted|misses?|missed|drops?|dropped|falls?|fell|sinks?|sank|slides?|slid)\b/gi;

function detectTimelinePolarity(text: string): 'bullish' | 'bearish' | 'neutral' {
  if (!text) return 'neutral';
  const bullishMatches = text.match(TIMELINE_BULLISH_CUE_REGEX)?.length ?? 0;
  const bearishMatches = text.match(TIMELINE_BEARISH_CUE_REGEX)?.length ?? 0;
  if (bullishMatches > 0 && bullishMatches > bearishMatches) return 'bullish';
  if (bearishMatches > 0 && bearishMatches > bullishMatches) return 'bearish';
  return 'neutral';
}

/**
 * Computes incremental information-gain deltas across an oldest-to-newest
 * corroboration timeline so readers can spot reversals, new figures, and angles immediately.
 */
export function computeTimelineInformationGain(
  orderedEntries: Array<{ id: string; title: string; summary?: string; source: string }>,
  extractFiguresFn: (title: string, summary?: string) => string[]
): Map<string, TimelineDeltaInsight> {
  const results = new Map<string, TimelineDeltaInsight>();
  if (!orderedEntries || orderedEntries.length === 0) return results;

  const seenTokens = new Set<string>();
  const seenTokenCounts = new Map<string, number>();
  let priorTotalTokens = 0;
  const seenFiguresNorm = new Set<string>();
  let originHasReversalCue = false;
  let originPolarity: 'bullish' | 'bearish' | 'neutral' = 'neutral';

  for (let idx = 0; idx < orderedEntries.length; idx++) {
    const entry = orderedEntries[idx];
    const title = entry.title || '';
    const summary = entry.summary || '';
    const figures = extractFiguresFn(title, summary) || [];

    if (idx === 0) {
      originHasReversalCue = TIMELINE_REVERSAL_CUE_REGEX.test(title);
      originPolarity = detectTimelinePolarity(title);
      const originTitleToks = extractHeadlineDeltaTokens(title);
      const originSummaryToks = extractHeadlineDeltaTokens(summary);
      for (let t = 0; t < originTitleToks.length; t++) {
        const norm = originTitleToks[t].norm;
        seenTokens.add(norm);
        seenTokenCounts.set(norm, (seenTokenCounts.get(norm) || 0) + 1);
        priorTotalTokens++;
      }
      for (let t = 0; t < originSummaryToks.length; t++) {
        const norm = originSummaryToks[t].norm;
        seenTokens.add(norm);
        seenTokenCounts.set(norm, (seenTokenCounts.get(norm) || 0) + 1);
        priorTotalTokens++;
      }
      for (let f = 0; f < figures.length; f++) {
        const key = figures[f].toLowerCase().replace(/\s+/g, '');
        if (key) seenFiguresNorm.add(key);
      }
      results.set(entry.id, {
        kind: 'origin',
        newFigures: [],
        novelTerms: [],
        noveltyRatio: 1,
        badgeLabel: 'ORIGIN SCOOP',
      });
      continue;
    }

    const newFigures: string[] = [];
    for (let f = 0; f < figures.length; f++) {
      const rawFig = figures[f];
      const key = rawFig.toLowerCase().replace(/\s+/g, '');
      if (!key || seenFiguresNorm.has(key)) continue;
      seenFiguresNorm.add(key);
      newFigures.push(rawFig);
    }

    const headlineTokens = extractHeadlineDeltaTokens(title);
    const summaryTokens = summary ? extractHeadlineDeltaTokens(summary) : [];
    const entryTokenCounts = new Map<string, number>();
    let entryTotalTokens = 0;

    const uniqueNormsThisEntry = new Set<string>();
    const novelTerms: string[] = [];
    const novelNormsSeen = new Set<string>();
    let totalUniqueHeadlineTokens = 0;
    let novelUniqueCount = 0;

    for (let t = 0; t < headlineTokens.length; t++) {
      const { norm, display } = headlineTokens[t];
      entryTokenCounts.set(norm, (entryTokenCounts.get(norm) || 0) + 1);
      entryTotalTokens++;
      if (uniqueNormsThisEntry.has(norm)) continue;
      uniqueNormsThisEntry.add(norm);
      totalUniqueHeadlineTokens++;
      if (!seenTokens.has(norm)) {
        novelUniqueCount++;
        if (!novelNormsSeen.has(norm)) {
          novelNormsSeen.add(norm);
          novelTerms.push(display);
        }
      }
    }
    for (let t = 0; t < summaryTokens.length; t++) {
      const norm = summaryTokens[t].norm;
      entryTokenCounts.set(norm, (entryTokenCounts.get(norm) || 0) + 1);
      entryTotalTokens++;
    }

    // Exact bounded Jensen-Shannon Divergence D_JS(P_entry || P_prior) in [0, 1] using base-2 log
    let jsd = 0;
    if (entryTotalTokens > 0 && priorTotalTokens > 0) {
      let coveredPriorMass = 0;
      let jsdSum = 0;
      for (const [tok, countP] of entryTokenCounts.entries()) {
        const p = countP / entryTotalTokens;
        const countQ = seenTokenCounts.get(tok) || 0;
        const q = countQ / priorTotalTokens;
        const m = 0.5 * (p + q);
        jsdSum += p * Math.log2(p / m);
        if (q > 0) {
          coveredPriorMass += q;
          jsdSum += q * Math.log2(q / m);
        }
      }
      const unseenPriorMass = Math.max(0, 1 - coveredPriorMass);
      jsd = clamp(0.5 * (jsdSum + unseenPriorMass), 0, 1);
    }

    // Update cumulative seen sets & token frequencies after scoring
    for (const norm of uniqueNormsThisEntry) {
      seenTokens.add(norm);
    }
    for (let t = 0; t < summaryTokens.length; t++) {
      seenTokens.add(summaryTokens[t].norm);
    }
    for (const [tok, cnt] of entryTokenCounts.entries()) {
      seenTokenCounts.set(tok, (seenTokenCounts.get(tok) || 0) + cnt);
      priorTotalTokens += cnt;
    }

    const rawNoveltyRatio =
      totalUniqueHeadlineTokens > 0 ? novelUniqueCount / totalUniqueHeadlineTokens : 0;
    const noveltyRatio = Math.max(rawNoveltyRatio, Math.round(jsd * 100) / 100);

    const entryHasReversalCue = TIMELINE_REVERSAL_CUE_REGEX.test(title);
    const entryPolarity = detectTimelinePolarity(title);
    const isReversal =
      (entryHasReversalCue && !originHasReversalCue) ||
      (originPolarity !== 'neutral' &&
        entryPolarity !== 'neutral' &&
        entryPolarity !== originPolarity);

    if (isReversal) {
      results.set(entry.id, {
        kind: 'reversal',
        newFigures,
        novelTerms,
        noveltyRatio,
        badgeLabel: 'REVERSAL / CLARIFICATION',
      });
    } else if (newFigures.length > 0) {
      results.set(entry.id, {
        kind: 'new_data',
        newFigures,
        novelTerms,
        noveltyRatio,
        badgeLabel: `+NEW DATA: ${newFigures.slice(0, 2).join(' · ')}`,
      });
    } else if ((rawNoveltyRatio >= 0.28 || jsd >= 0.42) && novelTerms.length >= 1) {
      results.set(entry.id, {
        kind: 'new_angle',
        newFigures: [],
        novelTerms,
        noveltyRatio,
        badgeLabel: `+NEW ANGLE: ${novelTerms.slice(0, 2).join(', ')}`,
      });
    } else {
      results.set(entry.id, {
        kind: 'corroboration',
        newFigures: [],
        novelTerms,
        noveltyRatio,
        badgeLabel: 'CORROBORATION',
      });
    }
  }

  return results;
}

const REGIME_NEGATION_WORDS = new Set([
  'not', 'no', 'never', 'unlikely', 'denies', 'denied', 'halts', 'eases',
  'averts', 'without', 'pause', 'pauses',
]);

type RegimePole = 'riskOn' | 'riskOff' | 'hawkish' | 'dovish' | 'regTight' | 'geoStress';

const REGIME_PHRASE_TRIGGERS: { words: string[]; pole: RegimePole }[] = [
  { words: ['record', 'high'], pole: 'riskOn' },
  { words: ['rate', 'hike'], pole: 'hawkish' },
  { words: ['inflation', 'rises'], pole: 'hawkish' },
  { words: ['liquidity', 'drain'], pole: 'hawkish' },
  { words: ['higher', 'for', 'longer'], pole: 'hawkish' },
  { words: ['rate', 'cut'], pole: 'dovish' },
  { words: ['inflation', 'cools'], pole: 'dovish' },
  { words: ['inflation', 'eases'], pole: 'dovish' },
  { words: ['liquidity', 'boost'], pole: 'dovish' },
  { words: ['sebi', 'order'], pole: 'regTight' },
];

const REGIME_WORD_TRIGGERS: Record<string, RegimePole> = {
  // riskOn
  rally: 'riskOn',
  rallies: 'riskOn',
  surges: 'riskOn',
  gains: 'riskOn',
  rebounds: 'riskOn',
  inflows: 'riskOn',
  upgrade: 'riskOn',
  beats: 'riskOn',
  oversubscribed: 'riskOn',
  boom: 'riskOn',
  // riskOff
  plunges: 'riskOff',
  slumps: 'riskOff',
  tumbles: 'riskOff',
  crashes: 'riskOff',
  selloff: 'riskOff',
  outflows: 'riskOff',
  downgrade: 'riskOff',
  misses: 'riskOff',
  default: 'riskOff',
  bloodbath: 'riskOff',
  deficit: 'riskOff',
  // hawkish
  hikes: 'hawkish',
  hawkish: 'hawkish',
  tightens: 'hawkish',
  // dovish
  cuts: 'dovish',
  dovish: 'dovish',
  stimulus: 'dovish',
  relief: 'dovish',
  // regTight
  penalty: 'regTight',
  ban: 'regTight',
  bans: 'regTight',
  crackdown: 'regTight',
  probe: 'regTight',
  raid: 'regTight',
  'show-cause': 'regTight',
  showcause: 'regTight',
  directive: 'regTight',
  compliance: 'regTight',
  // geoStress
  airstrike: 'geoStress',
  missile: 'geoStress',
  sanctions: 'geoStress',
  escalation: 'geoStress',
  troops: 'geoStress',
  retaliation: 'geoStress',
  tariff: 'geoStress',
  embargo: 'geoStress',
  conflict: 'geoStress',
};

function hasNegationInLookbehind(words: string[], startIndex: number): boolean {
  const from = Math.max(0, startIndex - 3);
  for (let k = from; k < startIndex; k++) {
    if (REGIME_NEGATION_WORDS.has(words[k])) return true;
  }
  return false;
}

const REGIME_SEED_ANCHORS: Record<string, RegimePole> = {
  // riskOn
  rally: 'riskOn',
  surge: 'riskOn',
  inflow: 'riskOn',
  upgrade: 'riskOn',
  rebound: 'riskOn',
  boom: 'riskOn',
  oversubscribed: 'riskOn',
  // riskOff
  plunge: 'riskOff',
  slump: 'riskOff',
  selloff: 'riskOff',
  outflow: 'riskOff',
  crash: 'riskOff',
  tumble: 'riskOff',
  downgrade: 'riskOff',
  bloodbath: 'riskOff',
  // hawkish
  hike: 'hawkish',
  hawkish: 'hawkish',
  tighten: 'hawkish',
  // dovish
  cut: 'dovish',
  dovish: 'dovish',
  stimulus: 'dovish',
  ease: 'dovish',
  relief: 'dovish',
  // regTight
  penalty: 'regTight',
  crackdown: 'regTight',
  probe: 'regTight',
  ban: 'regTight',
  raid: 'regTight',
  compliance: 'regTight',
  // geoStress
  airstrike: 'geoStress',
  missile: 'geoStress',
  sanction: 'geoStress',
  tariff: 'geoStress',
  embargo: 'geoStress',
  escalation: 'geoStress',
  retaliation: 'geoStress',
  conflict: 'geoStress',
};

const REGIME_PROPAGATION_MIN_PPMI = 1.8;

function buildPropagatedPolarityLexicon(
  graph: PpmiGraph | null
): Map<string, { axis: RegimePole; weight: number }> {
  const propagatedWeights = new Map<string, { axis: RegimePole; weight: number }>();
  if (!graph || graph.neighbors.size === 0) return propagatedWeights;

  const candidateAxisScores = new Map<string, Partial<Record<RegimePole, number>>>();
  const seedEntries = Object.entries(REGIME_SEED_ANCHORS);

  for (let s = 0; s < seedEntries.length; s++) {
    const [seedToken, axis] = seedEntries[s];
    const neighbors = graph.neighbors.get(seedToken);
    if (!neighbors || neighbors.length === 0) continue;

    for (let j = 0; j < neighbors.length; j++) {
      const nb = neighbors[j];
      if (nb.ppmi < REGIME_PROPAGATION_MIN_PPMI) break;
      const tok = nb.token;
      if (
        !tok ||
        tok.length < 3 ||
        tok in REGIME_SEED_ANCHORS ||
        tok in REGIME_WORD_TRIGGERS ||
        REGIME_NEGATION_WORDS.has(tok)
      ) {
        continue;
      }
      const w = Math.min(0.48, Math.tanh(nb.ppmi / 3.5) * 0.45);
      let axisMap = candidateAxisScores.get(tok);
      if (!axisMap) {
        axisMap = {};
        candidateAxisScores.set(tok, axisMap);
      }
      axisMap[axis] = (axisMap[axis] || 0) + w;
    }
  }

  for (const [token, axisMap] of candidateAxisScores.entries()) {
    let topAxis: RegimePole | null = null;
    let topScore = 0;
    let runnerUpScore = 0;

    for (const [axisKey, score] of Object.entries(axisMap)) {
      if (score === undefined || score <= 0) continue;
      if (score > topScore) {
        runnerUpScore = topScore;
        topScore = score;
        topAxis = axisKey as RegimePole;
      } else if (score > runnerUpScore) {
        runnerUpScore = score;
      }
    }

    if (topAxis && (runnerUpScore === 0 || topScore >= runnerUpScore * 1.5)) {
      propagatedWeights.set(token, {
        axis: topAxis,
        weight: Math.min(0.48, topScore),
      });
    }
  }

  return propagatedWeights;
}

function applyRegimeHit(
  counts: Record<RegimePole, number>,
  pole: RegimePole,
  negated: boolean,
  weight = 1.0
): void {
  if (!negated) {
    counts[pole] += weight;
    return;
  }
  // Invert polar opposites under negation; neutralize regulatory/geopolitical stress
  if (pole === 'riskOn') counts.riskOff += 0.7 * weight;
  else if (pole === 'riskOff') counts.riskOn += 0.5 * weight;
  else if (pole === 'hawkish') counts.dovish += 0.7 * weight;
  else if (pole === 'dovish') counts.hawkish += 0.7 * weight;
}

/**
 * Negation-aware desk regime and polarity sensor over the latest 120 dispatches.
 * Uses a 3-word lookbehind negation window and 1-hop PPMI graph label propagation
 * to detect regime shifts without flipping negated headlines like "RBI unlikely to hike rates".
 */
export function computeDeskRegimePulse(
  items: Pick<NewsItem, 'title' | 'summary' | 'category' | 'urgency'>[]
): DeskRegimePulse {
  const counts: Record<RegimePole, number> = {
    riskOn: 0,
    riskOff: 0,
    hawkish: 0,
    dovish: 0,
    regTight: 0,
    geoStress: 0,
  };

  const propagatedWeights = buildPropagatedPolarityLexicon(getLatestPpmiGraph());
  const hasPropagated = propagatedWeights.size > 0;

  const limit = Math.min(items.length, 120);
  for (let i = 0; i < limit; i++) {
    const title = (items[i]?.title || '').toLowerCase();
    if (!title) continue;
    const rawWords = title
      .replace(/[^a-z0-9\-\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    if (rawWords.length === 0) continue;

    // Also handle trailing easing cues like "fears ease" / "tensions ease"
    const consumed = new Uint8Array(rawWords.length);

    for (let p = 0; p < REGIME_PHRASE_TRIGGERS.length; p++) {
      const phrase = REGIME_PHRASE_TRIGGERS[p];
      const plen = phrase.words.length;
      if (rawWords.length < plen) continue;
      for (let idx = 0; idx <= rawWords.length - plen; idx++) {
        let matched = true;
        for (let offset = 0; offset < plen; offset++) {
          if (rawWords[idx + offset] !== phrase.words[offset] || consumed[idx + offset]) {
            matched = false;
            break;
          }
        }
        if (!matched) continue;
        for (let offset = 0; offset < plen; offset++) consumed[idx + offset] = 1;
        const negated = hasNegationInLookbehind(rawWords, idx);
        applyRegimeHit(counts, phrase.pole, negated, 1.0);
      }
    }

    for (let idx = 0; idx < rawWords.length; idx++) {
      if (consumed[idx]) continue;
      const w = rawWords[idx];
      const nextWord = rawWords[idx + 1] || '';
      const trailingEase =
        nextWord === 'ease' || nextWord === 'eases' || nextWord === 'averted' || nextWord === 'halted';

      const directPole = REGIME_WORD_TRIGGERS[w];
      if (directPole) {
        const negated = hasNegationInLookbehind(rawWords, idx) || trailingEase;
        applyRegimeHit(counts, directPole, negated, 1.0);
        continue;
      }

      if (hasPropagated && !REGIME_NEGATION_WORDS.has(w)) {
        const prop =
          propagatedWeights.get(w) ?? propagatedWeights.get(normalizeDeltaToken(w));
        if (prop) {
          const negated = hasNegationInLookbehind(rawWords, idx) || trailingEase;
          applyRegimeHit(counts, prop.axis, negated, prop.weight);
        }
      }
    }
  }

  const riskOn = Math.round(counts.riskOn);
  const riskOff = Math.round(counts.riskOff);
  const hawkish = Math.round(counts.hawkish);
  const dovish = Math.round(counts.dovish);
  const regTight = Math.round(counts.regTight);
  const geoStress = Math.round(counts.geoStress);

  const bullishCount = riskOn + dovish;
  const bearishCount = riskOff + hawkish + geoStress;

  const candidates: {
    code: DeskRegimePulse['code'];
    label: string;
    tone: DeskRegimePulse['tone'];
    summary: string;
    score: number;
    ratioOk: boolean;
  }[] = [
    {
      code: 'risk_on',
      label: 'RISK-ON MOMENTUM',
      tone: 'positive',
      summary: `Rally, inflow, and beat signals (${riskOn}) outpace risk-off signals (${riskOff}) across the active window.`,
      score: riskOn,
      ratioOk: riskOn >= 3 && (riskOff === 0 || riskOn / riskOff >= 1.35),
    },
    {
      code: 'risk_off',
      label: 'RISK-OFF PRESSURE',
      tone: 'urgent',
      summary: `Selloff, outflow, and downgrade signals (${riskOff}) dominate risk-on cues (${riskOn}) across the active window.`,
      score: riskOff,
      ratioOk: riskOff >= 3 && (riskOn === 0 || riskOff / riskOn >= 1.35),
    },
    {
      code: 'hawkish',
      label: 'HAWKISH BIAS',
      tone: 'warning',
      summary: `Tightening and rate-hike signals (${hawkish}) outweigh dovish cues (${dovish}) after negation filtering.`,
      score: hawkish,
      ratioOk: hawkish >= 3 && (dovish === 0 || hawkish / dovish >= 1.35),
    },
    {
      code: 'dovish',
      label: 'DOVISH EASING',
      tone: 'positive',
      summary: `Rate-cut, stimulus, and cooling-inflation signals (${dovish}) lead hawkish cues (${hawkish}) after negation filtering.`,
      score: dovish,
      ratioOk: dovish >= 3 && (hawkish === 0 || dovish / hawkish >= 1.35),
    },
    {
      code: 'regulatory_tight',
      label: 'REGULATORY WATCH',
      tone: 'warning',
      summary: `Elevated regulatory enforcement, ban, probe, or compliance activity (${regTight} signals) in the current window.`,
      score: regTight,
      ratioOk: regTight >= 3,
    },
    {
      code: 'geopolitical_stress',
      label: 'GEOPOLITICAL STRESS',
      tone: 'urgent',
      summary: `Heightened conflict, tariff, sanctions, or escalation headlines (${geoStress} signals) across the active window.`,
      score: geoStress,
      ratioOk: geoStress >= 3,
    },
  ];

  const qualified = candidates
    .filter((c) => c.ratioOk)
    .sort((a, b) => b.score - a.score);

  if (qualified.length > 0) {
    const top = qualified[0];
    return {
      code: top.code,
      label: top.label,
      tone: top.tone,
      summary: top.summary,
      bullishCount,
      bearishCount,
    };
  }

  return {
    code: 'balanced',
    label: 'BALANCED WIRE FLOW',
    tone: 'neutral',
    summary: 'No single directional shock dominating the current window.',
    bullishCount,
    bearishCount,
  };
}

/**
 * Returns up to `limit` clean display terms co-occurring with `rawTerm`
 * in the active PPMI semantic co-occurrence graph.
 */
export function getTopPpmiNeighborsForTerm(rawTerm: string, limit = 3): string[] {
  const graph = getLatestPpmiGraph();
  if (!graph || !rawTerm || graph.neighbors.size === 0) return [];
  const key = rawTerm.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!key) return [];

  let list = graph.neighbors.get(key);
  if (!list && key.length > 4 && key.endsWith('s') && !key.endsWith('ss')) {
    list = graph.neighbors.get(key.slice(0, -1));
  }
  if (!list && key.length > 4) {
    list = graph.neighbors.get(normalizeDeltaToken(key));
  }
  if (!list || list.length === 0) return [];

  const out: string[] = [];
  for (let i = 0; i < list.length && out.length < limit; i++) {
    const tok = list[i].token;
    if (!tok) continue;
    const display = KNOWN_DELTA_ACRONYMS.has(tok)
      ? tok.toUpperCase()
      : tok.charAt(0).toUpperCase() + tok.slice(1);
    out.push(display);
  }
  return out;
}

