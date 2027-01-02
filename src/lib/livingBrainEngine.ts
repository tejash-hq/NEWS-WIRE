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

export type SaoActionClass =
  | 'tighten_sanction'
  | 'approve_ease'
  | 'judicial_relief'
  | 'acquire_invest'
  | 'appoint_lead'
  | 'surge_beat'
  | 'slump_miss'
  | 'denial_reversal'
  | 'neutral_report';

export interface SaoEventTuple {
  actor: string;
  actionVerb: string;
  actionClass: SaoActionClass;
  polarity: -1 | 0 | 1;
  target: string;
  isPassive: boolean;
}

export type NarrativeArcPhase =
  | 'EMERGING'
  | 'ESCALATING'
  | 'CONTESTED'
  | 'OFFICIAL_ACTION'
  | 'RESOLVED';

export interface NarrativeArcNode {
  arcId: string;
  simHashHi: number; // uint32
  simHashLo: number; // uint32
  coreAnchors: string[]; // top 5 canonical anchors
  headlineLabel: string;
  category: string;
  phase: NarrativeArcPhase;
  firstSeenMs: number;
  lastUpdatedMs: number;
  daySpanCount: number; // distinct IST calendar days observed
  totalClustersLinked: number;
  peakWireVelocity: number;
  lastPolarity: -1 | 0 | 1;
  seenClusterIds: string[]; // capped to last 12 cluster IDs
}

export interface LivingBrainDriftState {
  ewmaResidual: number;
  phCumSum: number;
  phMinSum: number;
  plasticityMultiplier: number;
  prevDeskDist?: number[];
}

export interface CausalEdgeStat {
  forwardHits: number;
  reverseHits: number;
  lastObservedMs: number;
}

export interface CausalRipplePrediction {
  targetTerm: string;
  directionScore: number;
  lagLeadRatio: number;
}

export interface ClusterConsensusReport {
  consensusFigures: string[];
  outlierDispatches: { source: string; figure: string; consensusFigure: string }[];
  stanceAgreement: 'unanimous' | 'majority' | 'contested';
  summaryNote: string;
}

export interface PublisherScoopStat {
  scoops: number;
  followUps: number;
  clusterAppearances: number;
  soloUnverifiedCount?: number;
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
  narrativeArcs?: NarrativeArcNode[];
  driftState?: LivingBrainDriftState;
  causalEdges?: Record<string, CausalEdgeStat>;
  observedCausalPairKeys?: string[];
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

const MAX_NARRATIVE_ARCS = 300;
const ARC_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ARC_CLUSTER_IDS = 12;
const ARC_DESK_ORDER = [
  'india_markets',
  'global_business',
  'india',
  'world',
  'tech',
  'politics',
  'science',
  'sports',
  'entertainment',
] as const;

function createDefaultDriftState(): LivingBrainDriftState {
  return {
    ewmaResidual: 0.3,
    phCumSum: 0,
    phMinSum: 0,
    plasticityMultiplier: 1.0,
  };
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
    narrativeArcs: [],
    driftState: createDefaultDriftState(),
    causalEdges: {},
    observedCausalPairKeys: [],
    updatedAt: Date.now(),
  };
}

let brainState: PersistedLivingBrainState = createDefaultState();
let seenSignatureTokenSets: Set<string>[] = [];
let seenClusterIdSet: Set<string> = new Set();
let observedCausalPairSet: Set<string> = new Set();
const seenSoloItemIdSet: Set<string> = new Set();
const MAX_SEEN_SOLO_IDS = 1200;
const MAX_CAUSAL_EDGES = 320;
const MAX_OBSERVED_CAUSAL_PAIRS = 600;
const CAUSAL_MIN_LAG_MS = 15 * 60_000;
const CAUSAL_MAX_LAG_MS = 180 * 60_000;
const CAUSAL_LOOKBACK_MS = 12 * 60 * 60_000;
const CAUSAL_HALF_SCALE_MS = 90 * 60_000;
const CAUSAL_PAIR_DECAY = 0.994;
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
          soloUnverifiedCount:
            typeof v.soloUnverifiedCount === 'number' && Number.isFinite(v.soloUnverifiedCount)
              ? Math.max(0, v.soloUnverifiedCount)
              : 0,
        };
      }
    }
  }

  const seenClusterIds = Array.isArray(parsed.seenClusterIds)
    ? parsed.seenClusterIds
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
        .slice(-MAX_SEEN_CLUSTER_IDS)
    : [];

  const nowMs = Date.now();
  const narrativeArcs: NarrativeArcNode[] = [];
  if (Array.isArray(parsed.narrativeArcs)) {
    for (let i = 0; i < parsed.narrativeArcs.length; i++) {
      const node = parsed.narrativeArcs[i];
      if (!node || typeof node !== 'object' || typeof node.arcId !== 'string' || !node.arcId) {
        continue;
      }
      const lastUpdatedMs =
        typeof node.lastUpdatedMs === 'number' && Number.isFinite(node.lastUpdatedMs)
          ? node.lastUpdatedMs
          : nowMs;
      if (nowMs - lastUpdatedMs > ARC_RETENTION_MS) continue;
      const validPhase: NarrativeArcPhase =
        node.phase === 'ESCALATING' ||
        node.phase === 'CONTESTED' ||
        node.phase === 'OFFICIAL_ACTION' ||
        node.phase === 'RESOLVED'
          ? node.phase
          : 'EMERGING';
      const lastPolarity: -1 | 0 | 1 =
        node.lastPolarity === -1 || node.lastPolarity === 1 ? node.lastPolarity : 0;
      narrativeArcs.push({
        arcId: node.arcId,
        simHashHi: typeof node.simHashHi === 'number' ? node.simHashHi >>> 0 : 0,
        simHashLo: typeof node.simHashLo === 'number' ? node.simHashLo >>> 0 : 0,
        coreAnchors: Array.isArray(node.coreAnchors)
          ? node.coreAnchors.filter((a): a is string => typeof a === 'string' && a.length > 0).slice(0, 5)
          : [],
        headlineLabel: typeof node.headlineLabel === 'string' ? node.headlineLabel : '',
        category: typeof node.category === 'string' ? node.category : 'india',
        phase: validPhase,
        firstSeenMs:
          typeof node.firstSeenMs === 'number' && Number.isFinite(node.firstSeenMs)
            ? node.firstSeenMs
            : lastUpdatedMs,
        lastUpdatedMs,
        daySpanCount:
          typeof node.daySpanCount === 'number' && Number.isFinite(node.daySpanCount)
            ? Math.max(1, Math.floor(node.daySpanCount))
            : 1,
        totalClustersLinked:
          typeof node.totalClustersLinked === 'number' && Number.isFinite(node.totalClustersLinked)
            ? Math.max(1, Math.floor(node.totalClustersLinked))
            : 1,
        peakWireVelocity:
          typeof node.peakWireVelocity === 'number' && Number.isFinite(node.peakWireVelocity)
            ? Math.max(1, Math.floor(node.peakWireVelocity))
            : 1,
        lastPolarity,
        seenClusterIds: Array.isArray(node.seenClusterIds)
          ? node.seenClusterIds
              .filter((id): id is string => typeof id === 'string' && id.length > 0)
              .slice(-MAX_ARC_CLUSTER_IDS)
          : [],
      });
    }
    narrativeArcs.sort((a, b) => b.lastUpdatedMs - a.lastUpdatedMs);
    if (narrativeArcs.length > MAX_NARRATIVE_ARCS) {
      narrativeArcs.length = MAX_NARRATIVE_ARCS;
    }
  }

  let driftState = createDefaultDriftState();
  if (parsed.driftState && typeof parsed.driftState === 'object') {
    const d = parsed.driftState;
    driftState = {
      ewmaResidual:
        typeof d.ewmaResidual === 'number' && Number.isFinite(d.ewmaResidual)
          ? clamp(d.ewmaResidual, 0, 2.0)
          : 0.3,
      phCumSum:
        typeof d.phCumSum === 'number' && Number.isFinite(d.phCumSum) ? d.phCumSum : 0,
      phMinSum:
        typeof d.phMinSum === 'number' && Number.isFinite(d.phMinSum) ? d.phMinSum : 0,
      plasticityMultiplier:
        typeof d.plasticityMultiplier === 'number' && Number.isFinite(d.plasticityMultiplier)
          ? clamp(d.plasticityMultiplier, 1.0, 3.0)
          : 1.0,
      prevDeskDist:
        Array.isArray(d.prevDeskDist) && d.prevDeskDist.length === ARC_DESK_ORDER.length
          ? d.prevDeskDist.map((v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 1e-4))
          : undefined,
    };
  }

  const causalEdges: Record<string, CausalEdgeStat> = {};
  if (parsed.causalEdges && typeof parsed.causalEdges === 'object') {
    for (const [k, v] of Object.entries(parsed.causalEdges)) {
      if (!k || !k.includes('>') || !v || typeof v !== 'object') continue;
      const fwd =
        typeof v.forwardHits === 'number' && Number.isFinite(v.forwardHits)
          ? Math.max(0, v.forwardHits)
          : 0;
      const rev =
        typeof v.reverseHits === 'number' && Number.isFinite(v.reverseHits)
          ? Math.max(0, v.reverseHits)
          : 0;
      if (fwd <= 0 && rev <= 0) continue;
      causalEdges[k] = {
        forwardHits: fwd,
        reverseHits: rev,
        lastObservedMs:
          typeof v.lastObservedMs === 'number' && Number.isFinite(v.lastObservedMs)
            ? v.lastObservedMs
            : nowMs,
      };
    }
    pruneCausalEdgesInPlace(causalEdges);
  }

  const observedCausalPairKeys = Array.isArray(parsed.observedCausalPairKeys)
    ? parsed.observedCausalPairKeys
        .filter((k): k is string => typeof k === 'string' && k.length > 0)
        .slice(-MAX_OBSERVED_CAUSAL_PAIRS)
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
    narrativeArcs,
    driftState,
    causalEdges,
    observedCausalPairKeys,
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : nowMs,
  };
}

function mergeArcNodeLists(
  existingList: NarrativeArcNode[],
  incomingList: NarrativeArcNode[],
  nowMs = Date.now()
): { merged: NarrativeArcNode[]; mutated: boolean } {
  let mutated = false;
  const byId = new Map<string, NarrativeArcNode>();

  for (let i = 0; i < existingList.length; i++) {
    const node = existingList[i];
    if (!node || nowMs - node.lastUpdatedMs > ARC_RETENTION_MS) {
      mutated = true;
      continue;
    }
    byId.set(node.arcId, {
      ...node,
      coreAnchors: [...node.coreAnchors],
      seenClusterIds: [...node.seenClusterIds],
    });
  }

  for (let i = 0; i < incomingList.length; i++) {
    const inc = incomingList[i];
    if (!inc || !inc.arcId || nowMs - inc.lastUpdatedMs > ARC_RETENTION_MS) continue;
    const prev = byId.get(inc.arcId);
    if (!prev) {
      byId.set(inc.arcId, {
        ...inc,
        coreAnchors: inc.coreAnchors.slice(0, 5),
        seenClusterIds: inc.seenClusterIds.slice(-MAX_ARC_CLUSTER_IDS),
      });
      mutated = true;
      continue;
    }

    const clusterUnion = new Set<string>([...prev.seenClusterIds, ...inc.seenClusterIds]);
    const nextSeenClusters = Array.from(clusterUnion).slice(-MAX_ARC_CLUSTER_IDS);
    const newer = inc.lastUpdatedMs >= prev.lastUpdatedMs ? inc : prev;
    const older = inc.lastUpdatedMs >= prev.lastUpdatedMs ? prev : inc;
    const nextDaySpan = Math.max(prev.daySpanCount, inc.daySpanCount);
    const nextTotalLinked = Math.max(prev.totalClustersLinked, inc.totalClustersLinked);
    const nextPeakVel = Math.max(prev.peakWireVelocity, inc.peakWireVelocity);
    const nextFirstSeen = Math.min(prev.firstSeenMs, inc.firstSeenMs);

    if (
      inc.lastUpdatedMs > prev.lastUpdatedMs ||
      nextSeenClusters.length !== prev.seenClusterIds.length ||
      nextDaySpan !== prev.daySpanCount ||
      nextTotalLinked !== prev.totalClustersLinked ||
      nextPeakVel !== prev.peakWireVelocity ||
      newer.phase !== prev.phase
    ) {
      byId.set(inc.arcId, {
        arcId: prev.arcId,
        simHashHi: newer.simHashHi,
        simHashLo: newer.simHashLo,
        coreAnchors: newer.coreAnchors.length > 0 ? newer.coreAnchors.slice(0, 5) : older.coreAnchors.slice(0, 5),
        headlineLabel: newer.headlineLabel || older.headlineLabel,
        category: newer.category || older.category,
        phase: newer.phase,
        firstSeenMs: nextFirstSeen,
        lastUpdatedMs: newer.lastUpdatedMs,
        daySpanCount: nextDaySpan,
        totalClustersLinked: nextTotalLinked,
        peakWireVelocity: nextPeakVel,
        lastPolarity: newer.lastPolarity,
        seenClusterIds: nextSeenClusters,
      });
      mutated = true;
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) => b.lastUpdatedMs - a.lastUpdatedMs);
  if (merged.length > MAX_NARRATIVE_ARCS) {
    merged.length = MAX_NARRATIVE_ARCS;
    mutated = true;
  }
  return { merged, mutated };
}

function mergeHydratedState(loaded: PersistedLivingBrainState): void {
  // If no local mutations occurred before hydration finished, adopt loaded directly
  if (
    !isDirty &&
    brainState.step === 0 &&
    Object.keys(brainState.publisherScoopStats).length === 0 &&
    (!brainState.narrativeArcs || brainState.narrativeArcs.length === 0) &&
    (!brainState.causalEdges || Object.keys(brainState.causalEdges).length === 0)
  ) {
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
        existing.soloUnverifiedCount = Math.max(
          existing.soloUnverifiedCount || 0,
          stat.soloUnverifiedCount || 0
        );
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
      if (loaded.driftState) {
        brainState.driftState = {
          ...loaded.driftState,
          prevDeskDist: loaded.driftState.prevDeskDist
            ? [...loaded.driftState.prevDeskDist]
            : undefined,
        };
      }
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

    const { merged } = mergeArcNodeLists(
      brainState.narrativeArcs || [],
      loaded.narrativeArcs || []
    );
    brainState.narrativeArcs = merged;

    const currentEdges = ensureCausalEdges();
    if (loaded.causalEdges) {
      mergeCausalEdgeRecords(currentEdges, loaded.causalEdges);
      pruneCausalEdgesInPlace(currentEdges);
    }
    const pairUnion = new Set<string>([
      ...(loaded.observedCausalPairKeys || []),
      ...(brainState.observedCausalPairKeys || []),
    ]);
    brainState.observedCausalPairKeys = Array.from(pairUnion).slice(-MAX_OBSERVED_CAUSAL_PAIRS);
  }

  seenClusterIdSet = new Set(brainState.seenClusterIds);
  observedCausalPairSet = new Set(brainState.observedCausalPairKeys || []);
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
      narrativeArcs: extractNarrativeArcsSnapshot(),
      driftState: ensureDriftStateCopy(),
      causalEdges: extractCausalGraphSnapshot().causalEdges,
      observedCausalPairKeys: extractCausalGraphSnapshot().observedCausalPairKeys,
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

  // Page-Hinkley concept-drift & self-calibrating plasticity update
  const drift = ensureDriftState();
  const absErr = Math.abs(reward - predictedExploit);
  drift.ewmaResidual = 0.94 * drift.ewmaResidual + 0.06 * absErr;
  drift.phCumSum += absErr - drift.ewmaResidual - 0.035;
  drift.phMinSum = Math.min(drift.phMinSum, drift.phCumSum);
  if (drift.phCumSum - drift.phMinSum > 0.85) {
    drift.plasticityMultiplier = Math.min(3.0, drift.plasticityMultiplier + 0.85);
    drift.phCumSum = 0;
    drift.phMinSum = 0;
  } else {
    drift.plasticityMultiplier = Math.max(1.0, drift.plasticityMultiplier * 0.94);
  }

  const m = clamp(drift.plasticityMultiplier, 1.0, 3.0);
  const effectiveGamma = clamp(1 - (1 - FORGETTING_GAMMA) * m, 0.978, 0.996);

  // Discounted covariance inflation with symmetric diagonal capping
  const covInv = ensureCovInv();
  const invGamma = 1 / effectiveGamma;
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

  const effectiveLr =
    (0.045 / Math.sqrt(1 + brainState.step * 0.008)) * Math.min(2.4, m);
  for (let i = 0; i < FEATURE_DIM; i++) {
    const f = features[i];
    const prior = PRIOR_WEIGHTS[i];
    const w = brainState.weights[i] ?? prior;
    const grad = err * f - L2_REG * (w - prior);
    brainState.weights[i] = clamp(w + effectiveLr * grad, -1.5, 2.5);
    brainState.counts[i] = Math.max(
      1,
      (brainState.counts[i] ?? INITIAL_COUNT) * effectiveGamma + f * f
    );
  }

  const ixWeights = ensureInteractionWeights();
  for (let k = 0; k < INTERACTION_DIM; k++) {
    const wIx = ixWeights[k] ?? 0;
    const gradIx = err * ix[k] - INTERACTION_L2 * wIx;
    ixWeights[k] = clamp(wIx + effectiveLr * 0.7 * gradIx, -1.2, 1.8);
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

const SOLO_UNVERIFIED_AGE_MS = 45 * 60 * 1000;
const SOLO_UNVERIFIED_WEIGHT = 0.15;

/**
 * Observes corroborated multi-wire clusters (>= 3 distinct canonical publishers)
 * to credit T+0m first-movers with scoops and >10m laggards with follow-ups,
 * while gently tracking aged (>45m) uncorroborated single-source dispatches.
 */
export function observeClustersForScoopLedger(
  clusteredItems: NewsItem[],
  canonicalKeyFn?: (source: string) => string
): void {
  if (!clusteredItems || clusteredItems.length === 0) return;

  const nowMs = Date.now();
  let mutated = false;
  const newlyScored: NewsItem[] = [];
  const newlySoloAged: NewsItem[] = [];

  for (let i = 0; i < clusteredItems.length; i++) {
    const master = clusteredItems[i];
    const altSources = master.clusteredSources;
    if (seenClusterIdSet.has(master.id)) continue;

    if (!altSources || altSources.length === 0) {
      if (seenSoloItemIdSet.has(master.id)) continue;
      const masterTs = Date.parse(master.publishedAt || '');
      if (Number.isFinite(masterTs) && masterTs > 0 && nowMs - masterTs > SOLO_UNVERIFIED_AGE_MS) {
        newlySoloAged.push(master);
      }
      continue;
    }

    if (altSources.length < 2) continue;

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

  if (newlyScored.length === 0 && newlySoloAged.length === 0) return;

  // Gently decay corroborated ledger counts only when new corroborated clusters arrive
  if (newlyScored.length > 0) {
    for (const stat of Object.values(brainState.publisherScoopStats)) {
      stat.scoops *= SCOOP_BATCH_DECAY;
      stat.followUps *= SCOOP_BATCH_DECAY;
      stat.clusterAppearances *= SCOOP_BATCH_DECAY;
    }
  }

  if (newlySoloAged.length > 0) {
    for (const stat of Object.values(brainState.publisherScoopStats)) {
      if (stat.soloUnverifiedCount) {
        stat.soloUnverifiedCount *= SCOOP_BATCH_DECAY;
      }
    }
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
        stat = { scoops: 0, followUps: 0, clusterAppearances: 0, soloUnverifiedCount: 0 };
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

  for (let i = 0; i < newlySoloAged.length; i++) {
    const master = newlySoloAged[i];
    const pubKey = resolveCanonicalKey(master.source, canonicalKeyFn);
    let stat = brainState.publisherScoopStats[pubKey];
    if (!stat) {
      stat = { scoops: 0, followUps: 0, clusterAppearances: 0, soloUnverifiedCount: 0 };
      brainState.publisherScoopStats[pubKey] = stat;
    }
    stat.soloUnverifiedCount = (stat.soloUnverifiedCount || 0) + SOLO_UNVERIFIED_WEIGHT;

    seenSoloItemIdSet.add(master.id);
    if (seenSoloItemIdSet.size > MAX_SEEN_SOLO_IDS) {
      const oldest = seenSoloItemIdSet.values().next().value;
      if (oldest !== undefined) seenSoloItemIdSet.delete(oldest);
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
      soloUnverifiedCount: stat.soloUnverifiedCount || 0,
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
      const incomingSolo =
        typeof incoming.soloUnverifiedCount === 'number' && Number.isFinite(incoming.soloUnverifiedCount)
          ? Math.max(0, incoming.soloUnverifiedCount)
          : 0;
      const existing = brainState.publisherScoopStats[pubKey];
      if (!existing) {
        brainState.publisherScoopStats[pubKey] = {
          scoops: Math.max(0, incoming.scoops),
          followUps: Math.max(0, incoming.followUps),
          clusterAppearances: Math.max(0, incoming.clusterAppearances),
          soloUnverifiedCount: incomingSolo,
        };
        statsChanged = true;
      } else {
        const nextScoops = Math.max(existing.scoops, incoming.scoops);
        const nextFollowUps = Math.max(existing.followUps, incoming.followUps);
        const nextAppearances = Math.max(existing.clusterAppearances, incoming.clusterAppearances);
        const nextSolo = Math.max(existing.soloUnverifiedCount || 0, incomingSolo);
        if (
          nextScoops !== existing.scoops ||
          nextFollowUps !== existing.followUps ||
          nextAppearances !== existing.clusterAppearances ||
          nextSolo !== (existing.soloUnverifiedCount || 0)
        ) {
          existing.scoops = nextScoops;
          existing.followUps = nextFollowUps;
          existing.clusterAppearances = nextAppearances;
          existing.soloUnverifiedCount = nextSolo;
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

/**
 * Returns the cumulative number of multi-source story clusters this publisher
 * has appeared in, used for autonomous corroboration-based source trust.
 */
export function getPublisherClusterAppearances(
  sourceName: string,
  canonicalKeyFn?: (source: string) => string
): number {
  const pubKey = resolveCanonicalKey(sourceName, canonicalKeyFn);
  const stat = brainState.publisherScoopStats[pubKey];
  return stat ? Math.max(0, stat.clusterAppearances) : 0;
}

/**
 * Returns a bounded autonomous credibility multiplier in [0.25, 1.0] combining
 * Bayesian corroboration rate with first-mover scoop precision.
 */
export function getPublisherAutonomousTrustScore(
  sourceName: string,
  canonicalKeyFn?: (source: string) => string
): number {
  const pubKey = resolveCanonicalKey(sourceName, canonicalKeyFn);
  const stat = brainState.publisherScoopStats[pubKey];
  const clusterAppearances = stat ? Math.max(0, stat.clusterAppearances) : 0;
  const soloUnverifiedCount = stat ? Math.max(0, stat.soloUnverifiedCount || 0) : 0;
  const corroborationRate =
    (clusterAppearances + 3) / (clusterAppearances + soloUnverifiedCount * 0.35 + 5);
  const scoopScore = stat
    ? (stat.scoops + 2.0) / (stat.scoops + stat.followUps + 6.0)
    : 2.0 / 6.0;
  return clamp(corroborationRate * (0.9 + 0.25 * scoopScore), 0.25, 1.0);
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
  let originSao: SaoEventTuple | null = null;

  for (let idx = 0; idx < orderedEntries.length; idx++) {
    const entry = orderedEntries[idx];
    const title = entry.title || '';
    const summary = entry.summary || '';
    const figures = extractFiguresFn(title, summary) || [];

    if (idx === 0) {
      originHasReversalCue = TIMELINE_REVERSAL_CUE_REGEX.test(title);
      originPolarity = detectTimelinePolarity(title);
      originSao = extractSaoEventTuple(title);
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
    const entrySao = extractSaoEventTuple(title);
    const isRoleOrderReversal = isSaoRoleOrderReversal(originSao, entrySao);
    const isReversal =
      isRoleOrderReversal ||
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
        badgeLabel: isRoleOrderReversal ? 'ROLE / ORDER REVERSAL' : 'REVERSAL / CLARIFICATION',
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

// ============================================================================
// Phase 10A: SAO Event-Tuple Parser, 7-Day SimHash Narrative Arcs & Drift Sensor
// ============================================================================

function ensureDriftState(): LivingBrainDriftState {
  if (!brainState.driftState || typeof brainState.driftState !== 'object') {
    brainState.driftState = createDefaultDriftState();
  }
  return brainState.driftState;
}

function ensureDriftStateCopy(): LivingBrainDriftState {
  const d = ensureDriftState();
  return {
    ewmaResidual: d.ewmaResidual,
    phCumSum: d.phCumSum,
    phMinSum: d.phMinSum,
    plasticityMultiplier: d.plasticityMultiplier,
    prevDeskDist: d.prevDeskDist ? [...d.prevDeskDist] : undefined,
  };
}

export function getLivingBrainDriftState(): Readonly<LivingBrainDriftState> {
  return ensureDriftStateCopy();
}

const SAO_PREFIX_STRIP_REGEX =
  /^(?:breaking|update|updates|exclusive|just in|flash|alert|watch|live|report|reports|analysis|explainer)\s*[:\-–—]\s*/i;

const SAO_VERB_LOOKUP = new Map<string, { actionClass: SaoActionClass; polarity: -1 | 0 | 1 }>([
  // tighten_sanction (-1)
  ...['bar', 'bars', 'barred', 'barring', 'ban', 'bans', 'banned', 'banning', 'fine', 'fines', 'fined', 'penalize', 'penalizes', 'penalized', 'penalise', 'penalises', 'penalised', 'slap', 'slaps', 'slapped', 'probe', 'probes', 'probed', 'raid', 'raids', 'raided', 'attach', 'attaches', 'attached', 'freeze', 'freezes', 'froze', 'frozen', 'hike', 'hikes', 'hiked', 'tighten', 'tightens', 'tightened', 'block', 'blocks', 'blocked', 'reject', 'rejects', 'rejected', 'dismiss', 'dismisses', 'dismissed', 'arrest', 'arrests', 'arrested', 'indict', 'indicts', 'indicted', 'sanction', 'sanctions', 'sanctioned'].map(
    (v): [string, { actionClass: SaoActionClass; polarity: -1 | 0 | 1 }] => [v, { actionClass: 'tighten_sanction', polarity: -1 }]
  ),
  // approve_ease (+1)
  ...['approve', 'approves', 'approved', 'clear', 'clears', 'cleared', 'nod', 'nods', 'nodded', 'cut', 'cuts', 'slash', 'slashes', 'slashed', 'ease', 'eases', 'eased', 'lift', 'lifts', 'lifted', 'grant', 'grants', 'granted', 'allow', 'allows', 'allowed', 'ratify', 'ratifies', 'ratified', 'pass', 'passes', 'passed', 'exempt', 'exempts', 'exempted', 'back', 'backs', 'backed'].map(
    (v): [string, { actionClass: SaoActionClass; polarity: -1 | 0 | 1 }] => [v, { actionClass: 'approve_ease', polarity: 1 }]
  ),
  // judicial_relief (+1)
  ...['stay', 'stays', 'stayed', 'quash', 'quashes', 'quashed', 'overturn', 'overturns', 'overturned', 'acquit', 'acquits', 'acquitted', 'bail', 'bails', 'bailed', 'uphold', 'upholds', 'upheld'].map(
    (v): [string, { actionClass: SaoActionClass; polarity: -1 | 0 | 1 }] => [v, { actionClass: 'judicial_relief', polarity: 1 }]
  ),
  // denial_reversal (-1)
  ...['deny', 'denies', 'denied', 'refute', 'refutes', 'refuted', 'withdraw', 'withdraws', 'withdrew', 'withdrawn', 'retract', 'retracts', 'retracted', 'clarify', 'clarifies', 'clarified'].map(
    (v): [string, { actionClass: SaoActionClass; polarity: -1 | 0 | 1 }] => [v, { actionClass: 'denial_reversal', polarity: -1 }]
  ),
  // acquire_invest (+1)
  ...['acquire', 'acquires', 'acquired', 'buy', 'buys', 'bought', 'invest', 'invests', 'invested', 'raise', 'raises', 'raised', 'bag', 'bags', 'bagged', 'win', 'wins', 'won', 'ink', 'inks', 'inked', 'sign', 'signs', 'signed', 'merge', 'merges', 'merged', 'launch', 'launches', 'launched'].map(
    (v): [string, { actionClass: SaoActionClass; polarity: -1 | 0 | 1 }] => [v, { actionClass: 'acquire_invest', polarity: 1 }]
  ),
  // appoint_lead (+1)
  ...['appoint', 'appoints', 'appointed', 'name', 'names', 'named', 'elect', 'elects', 'elected', 'assume', 'assumes', 'assumed', 'elevate', 'elevates', 'elevated', 'tap', 'taps', 'tapped'].map(
    (v): [string, { actionClass: SaoActionClass; polarity: -1 | 0 | 1 }] => [v, { actionClass: 'appoint_lead', polarity: 1 }]
  ),
  // surge_beat (+1)
  ...['surge', 'surges', 'surged', 'rally', 'rallies', 'rallied', 'jump', 'jumps', 'jumped', 'soar', 'soars', 'soared', 'beat', 'beats', 'top', 'tops', 'topped', 'rebound', 'rebounds', 'rebounded', 'cross', 'crosses', 'crossed'].map(
    (v): [string, { actionClass: SaoActionClass; polarity: -1 | 0 | 1 }] => [v, { actionClass: 'surge_beat', polarity: 1 }]
  ),
  // slump_miss (-1)
  ...['plunge', 'plunges', 'plunged', 'slump', 'slumps', 'slumped', 'tumble', 'tumbles', 'tumbled', 'crash', 'crashes', 'crashed', 'fall', 'falls', 'fell', 'miss', 'misses', 'missed', 'default', 'defaults', 'defaulted', 'widen', 'widens', 'widened'].map(
    (v): [string, { actionClass: SaoActionClass; polarity: -1 | 0 | 1 }] => [v, { actionClass: 'slump_miss', polarity: -1 }]
  ),
]);

const SAO_PHRASAL_VERBS: ReadonlyArray<{
  first: string;
  second: string;
  label: string;
  actionClass: SaoActionClass;
  polarity: -1 | 0 | 1;
}> = [
  { first: 'roll', second: 'back', label: 'rolls back', actionClass: 'denial_reversal', polarity: -1 },
  { first: 'rolls', second: 'back', label: 'rolls back', actionClass: 'denial_reversal', polarity: -1 },
  { first: 'rolled', second: 'back', label: 'rolled back', actionClass: 'denial_reversal', polarity: -1 },
  { first: 'rule', second: 'out', label: 'rules out', actionClass: 'denial_reversal', polarity: -1 },
  { first: 'rules', second: 'out', label: 'rules out', actionClass: 'denial_reversal', polarity: -1 },
  { first: 'ruled', second: 'out', label: 'ruled out', actionClass: 'denial_reversal', polarity: -1 },
];

const SAO_SPAN_STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'on', 'in', 'at', 'to', 'for', 'from', 'with', 'over',
  'after', 'before', 'amid', 'under', 'into', 'by', 'as', 'is', 'are', 'was',
  'were', 'be', 'been', 'being', 'has', 'have', 'had', 'will', 'may', 'can',
  'its', 'their', 'his', 'her', 'our', 'new', 'more', 'all', 'not', 'no',
  'against', 'between', 'about', 'that', 'this', 'order', 'orders', 'report',
]);

const PASSIVE_AUX_SET = new Set(['is', 'are', 'was', 'were', 'be', 'been', 'being', 'gets', 'got']);

function stripSaoTitleDecorations(rawTitle: string): string {
  let s = (rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = s.replace(SAO_PREFIX_STRIP_REGEX, '').trim();
  const dashIdx = s.lastIndexOf(' - ');
  const pipeIdx = s.lastIndexOf(' | ');
  const sepIdx = Math.max(dashIdx, pipeIdx);
  if (sepIdx > 0) {
    const suffix = s.slice(sepIdx + 3).trim();
    if (suffix.length >= 2 && suffix.length <= 45) {
      s = s.slice(0, sepIdx).trim();
    }
  }
  return s;
}

function cleanSaoToken(raw: string): string {
  return raw
    .replace(/^[^A-Za-z0-9]+|['’`][^A-Za-z0-9]*$/g, '')
    .replace(/[^A-Za-z0-9.&-]+$/g, '');
}

function extractKeyEntitySpan(rawTokens: string[], maxTokens = 4): string {
  const caps: string[] = [];
  const fallback: string[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const cleaned = cleanSaoToken(rawTokens[i]);
    if (!cleaned || cleaned.length < 2) continue;
    const lower = cleaned.toLowerCase();
    if (SAO_SPAN_STOPWORDS.has(lower)) continue;
    const isCapOrAcronym = /^[A-Z]/.test(cleaned) || /^[A-Z0-9]{2,}$/.test(cleaned);
    if (isCapOrAcronym && caps.length < maxTokens) {
      caps.push(cleaned);
    } else if (fallback.length < maxTokens) {
      fallback.push(cleaned);
    }
  }
  const picked = caps.length > 0 ? caps : fallback.slice(0, 3);
  return picked.join(' ');
}

function isOppositeSaoAction(a: SaoActionClass, b: SaoActionClass): boolean {
  if (a === b || a === 'neutral_report' || b === 'neutral_report') return false;
  return (
    (a === 'tighten_sanction' && (b === 'judicial_relief' || b === 'approve_ease' || b === 'denial_reversal')) ||
    (b === 'tighten_sanction' && (a === 'judicial_relief' || a === 'approve_ease' || a === 'denial_reversal')) ||
    (a === 'approve_ease' && b === 'denial_reversal') ||
    (b === 'approve_ease' && a === 'denial_reversal') ||
    (a === 'acquire_invest' && b === 'denial_reversal') ||
    (b === 'acquire_invest' && a === 'denial_reversal') ||
    (a === 'surge_beat' && b === 'slump_miss') ||
    (b === 'surge_beat' && a === 'slump_miss')
  );
}

function saoEntityOverlapTokens(phrase: string): Set<string> {
  const out = new Set<string>();
  if (!phrase) return out;
  const parts = phrase.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.length >= 2 && !SAO_SPAN_STOPWORDS.has(p)) {
      out.add(normalizeDeltaToken(p) || p);
    }
  }
  return out;
}

function shareSaoEntity(phraseA: string, phraseB: string): boolean {
  const setA = saoEntityOverlapTokens(phraseA);
  const setB = saoEntityOverlapTokens(phraseB);
  if (setA.size === 0 || setB.size === 0) return false;
  for (const tok of setA) {
    if (setB.has(tok)) return true;
  }
  return false;
}

function isSaoRoleOrderReversal(
  originSao: SaoEventTuple | null,
  entrySao: SaoEventTuple | null
): boolean {
  if (!originSao || !entrySao) return false;
  if (!isOppositeSaoAction(originSao.actionClass, entrySao.actionClass)) return false;

  const swappedActorTarget =
    (originSao.actor && entrySao.target && shareSaoEntity(originSao.actor, entrySao.target)) ||
    (originSao.target && entrySao.actor && shareSaoEntity(originSao.target, entrySao.actor));

  if (!swappedActorTarget) return false;
  const sameActor =
    originSao.actor && entrySao.actor && shareSaoEntity(originSao.actor, entrySao.actor);
  if (sameActor && !(originSao.target && entrySao.target && shareSaoEntity(originSao.target, entrySao.target))) {
    return false;
  }
  return true;
}

/**
 * Deterministic Subject-Action-Object (SAO) event-tuple extractor with
 * passive-voice role inversion ("barred by SEBI", "stayed by SAT").
 */
export function extractSaoEventTuple(rawTitle: string): SaoEventTuple | null {
  const stripped = stripSaoTitleDecorations(rawTitle);
  if (!stripped) return null;
  const rawTokens = stripped.split(/\s+/).filter(Boolean);
  if (rawTokens.length < 3) return null;

  let pivotStart = -1;
  let pivotEnd = -1;
  let actionVerb = '';
  let actionClass: SaoActionClass = 'neutral_report';
  let polarity: -1 | 0 | 1 = 0;

  for (let i = 1; i < rawTokens.length; i++) {
    const low = cleanSaoToken(rawTokens[i]).toLowerCase();
    if (!low) continue;

    // Check 2-word phrasal verbs first
    if (i + 1 < rawTokens.length) {
      const lowNext = cleanSaoToken(rawTokens[i + 1]).toLowerCase();
      let matchedPhrasal = false;
      for (let p = 0; p < SAO_PHRASAL_VERBS.length; p++) {
        const pv = SAO_PHRASAL_VERBS[p];
        if (pv.first === low && pv.second === lowNext) {
          pivotStart = i;
          pivotEnd = i + 1;
          actionVerb = pv.label;
          actionClass = pv.actionClass;
          polarity = pv.polarity;
          matchedPhrasal = true;
          break;
        }
      }
      if (matchedPhrasal) break;
    }

    const hit = SAO_VERB_LOOKUP.get(low);
    if (hit) {
      pivotStart = i;
      pivotEnd = i;
      actionVerb = low;
      actionClass = hit.actionClass;
      polarity = hit.polarity;
      break;
    }
  }

  if (pivotStart < 1) return null;

  let leftEnd = pivotStart;
  while (leftEnd > 1 && PASSIVE_AUX_SET.has(cleanSaoToken(rawTokens[leftEnd - 1]).toLowerCase())) {
    leftEnd--;
  }
  const leftSpan = extractKeyEntitySpan(rawTokens.slice(0, leftEnd), 4);
  const rightSlice = rawTokens.slice(pivotEnd + 1);

  const firstRightLower = rightSlice.length > 0 ? cleanSaoToken(rightSlice[0]).toLowerCase() : '';
  const isPassive = firstRightLower === 'by' && rightSlice.length >= 2;

  let actor: string;
  let target: string;
  if (isPassive) {
    actor = extractKeyEntitySpan(rightSlice.slice(1), 4);
    target = leftSpan;
  } else {
    actor = leftSpan;
    target = extractKeyEntitySpan(rightSlice, 4);
  }

  if (!actor && !target) return null;
  return {
    actor: actor || 'Unspecified',
    actionVerb,
    actionClass,
    polarity,
    target: target || 'Market',
    isPassive,
  };
}

// --- 64-bit Dual-Uint32 SimHash + SWAR Hamming Distance ---

function fnv1a32Seed(str: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function computeStorySimHash64(tokens: string[], anchors: string[]): [number, number] {
  const acc = new Float32Array(64);
  const anchorSet = new Set(anchors);

  const addFeature = (feat: string, weight: number) => {
    const hLo = fnv1a32Seed(feat, 2166136261);
    const hHi = fnv1a32Seed(feat, 0x9e3779b9);
    for (let b = 0; b < 32; b++) {
      acc[b] += (hLo & (1 << b)) !== 0 ? weight : -weight;
      acc[32 + b] += (hHi & (1 << b)) !== 0 ? weight : -weight;
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok) continue;
    addFeature(tok, anchorSet.has(tok) ? 2.5 : 1.0);
  }
  for (let i = 0; i < anchors.length; i++) {
    const anc = anchors[i];
    if (anc) addFeature(`#${anc}`, 2.5);
  }

  let lo = 0;
  let hi = 0;
  for (let b = 0; b < 32; b++) {
    if (acc[b] >= 0) lo |= 1 << b;
    if (acc[32 + b] >= 0) hi |= 1 << b;
  }
  return [hi >>> 0, lo >>> 0];
}

function popcount32(x: number): number {
  let v = x >>> 0;
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function hammingDistance64(hi1: number, lo1: number, hi2: number, lo2: number): number {
  return popcount32((hi1 ^ hi2) >>> 0) + popcount32((lo1 ^ lo2) >>> 0);
}

function getIstDateKey(ms: number): string {
  const d = new Date(ms + IST_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

function normalizeArcCategory(cat: string): string {
  if (cat === 'culture') return 'entertainment';
  if (cat === 'finance') return 'india_markets';
  return cat;
}

function areArcCategoriesCompatible(catA: string, catB: string): boolean {
  const a = normalizeArcCategory(catA);
  const b = normalizeArcCategory(catB);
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

const ARC_NON_ANCHOR_CAPS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after',
  'amid', 'about', 'under', 'above', 'more', 'than', 'will', 'have', 'has', 'had',
  'says', 'said', 'new', 'top', 'big', 'key', 'how', 'why', 'what', 'when',
  'where', 'who', 'all', 'india', 'indian', 'global', 'world', 'market', 'markets',
  'news', 'live', 'update', 'updates', 'breaking', 'watch', 'video', 'report',
  'today', 'govt', 'government', 'minister', 'chief', 'national', 'state', 'court',
]);

function extractArcTokensAndAnchors(rawTitle: string): { tokens: string[]; anchors: string[] } {
  const tokens: string[] = [];
  const anchors: string[] = [];
  const seenTok = new Set<string>();
  const seenAnc = new Set<string>();
  if (!rawTitle) return { tokens, anchors };

  const words = stripSaoTitleDecorations(rawTitle).split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const cleaned = cleanSaoToken(words[i]);
    if (!cleaned || cleaned.length < 2) continue;
    const lower = cleaned.toLowerCase();
    const isAcronym =
      KNOWN_DELTA_ACRONYMS.has(lower) ||
      (/^[A-Z0-9]{2,8}$/.test(cleaned) && /[A-Z]/.test(cleaned));
    const isCap = /^[A-Z][A-Za-z0-9.-]{2,}$/.test(cleaned);
    const norm = normalizeDeltaToken(lower) || lower;

    if (!DELTA_STOPWORDS.has(lower) && (isAcronym || norm.length >= 3) && !seenTok.has(norm)) {
      seenTok.add(norm);
      tokens.push(norm);
    }
    if (
      (isAcronym || isCap) &&
      !ARC_NON_ANCHOR_CAPS.has(lower) &&
      !ARC_NON_ANCHOR_CAPS.has(norm) &&
      !seenAnc.has(norm) &&
      norm.length >= 2
    ) {
      seenAnc.add(norm);
      anchors.push(norm);
    }
  }
  return { tokens, anchors };
}

const ARC_RESOLUTION_CUE_REGEX =
  /\b(verdict\s+delivered|deal\s+closes?|deal\s+closed|ceasefire\s+holds?|settles?|concludes?|acquitted|bill\s+signed|cleared\s+of\s+charges|case\s+closed)\b/i;

const ARC_OFFICIAL_ACTOR_REGEX =
  /\b(rbi|sebi|fed|federal\s+reserve|ecb|boj|boe|supremecourt|supreme\s+court|high\s+court|hc|sc|cabinet|ministry|cci|nclt|nclat|sat|irdai|court|bench|govt|government)\b/i;

function computeNextArcPhase(
  title: string,
  sao: SaoEventTuple | null,
  prevPolarity: -1 | 0 | 1,
  totalClustersLinked: number,
  peakWireVelocity: number,
  daySpanCount: number
): NarrativeArcPhase {
  if (ARC_RESOLUTION_CUE_REGEX.test(title)) {
    return 'RESOLVED';
  }
  if (
    sao &&
    (sao.actionClass === 'denial_reversal' ||
      sao.actionClass === 'judicial_relief' ||
      (sao.polarity !== 0 && prevPolarity !== 0 && sao.polarity !== prevPolarity))
  ) {
    return 'CONTESTED';
  }
  if (
    sao &&
    (sao.actionClass === 'tighten_sanction' || sao.actionClass === 'approve_ease') &&
    ARC_OFFICIAL_ACTOR_REGEX.test(sao.actor)
  ) {
    return 'OFFICIAL_ACTION';
  }
  if (totalClustersLinked >= 2 || peakWireVelocity >= 4 || daySpanCount >= 2) {
    return 'ESCALATING';
  }
  return 'EMERGING';
}

function ensureNarrativeArcs(): NarrativeArcNode[] {
  if (!Array.isArray(brainState.narrativeArcs)) {
    brainState.narrativeArcs = [];
  }
  return brainState.narrativeArcs;
}

/**
 * Corpus KL/Jeffreys divergence sensor across the 9 primary desks.
 * Temporarily boosts learning plasticity when a sudden desk regime shock hits (KL >= 0.12).
 */
export function observeCorpusRegimeDrift(
  categoryCounts: Record<string, number>,
  totalItems: number
): number {
  if (!totalItems || totalItems < 5) return 0;
  const k = ARC_DESK_ORDER.length;
  const eps = 1e-4;
  const curDist = new Array<number>(k);
  let sumCur = 0;

  for (let i = 0; i < k; i++) {
    const desk = ARC_DESK_ORDER[i];
    const v = Math.max(0, categoryCounts[desk] || 0) + eps * totalItems;
    curDist[i] = v;
    sumCur += v;
  }
  for (let i = 0; i < k; i++) {
    curDist[i] /= sumCur;
  }

  const drift = ensureDriftState();
  if (!drift.prevDeskDist || drift.prevDeskDist.length !== k) {
    drift.prevDeskDist = curDist;
    return 0;
  }

  let jeffreys = 0;
  for (let i = 0; i < k; i++) {
    const p = Math.max(eps, curDist[i]);
    const q = Math.max(eps, drift.prevDeskDist[i]);
    jeffreys += (p - q) * Math.log(p / q);
  }
  const symKl = Math.max(0, 0.5 * jeffreys);

  for (let i = 0; i < k; i++) {
    drift.prevDeskDist[i] = 0.85 * drift.prevDeskDist[i] + 0.15 * curDist[i];
  }

  if (symKl >= 0.12) {
    drift.plasticityMultiplier = Math.max(drift.plasticityMultiplier, 1.8);
    scheduleBrainSave();
  }
  return Math.round(symKl * 10000) / 10000;
}

/**
 * Observes developing/multi-wire clusters across a 7-day rolling SimHash episodic memory
 * and updates their narrative lifecycle phase deterministically.
 */
export function observeNarrativeArcs(
  clusteredItems: NewsItem[],
  nowMs = Date.now()
): Map<string, NarrativeArcNode> {
  const itemToArc = new Map<string, NarrativeArcNode>();
  if (!clusteredItems || clusteredItems.length === 0) return itemToArc;

  const arcs = ensureNarrativeArcs();
  let mutated = false;

  for (let i = arcs.length - 1; i >= 0; i--) {
    if (nowMs - arcs[i].lastUpdatedMs > ARC_RETENTION_MS) {
      arcs.splice(i, 1);
      mutated = true;
    }
  }

  const categoryCounts: Record<string, number> = {};

  for (let i = 0; i < clusteredItems.length; i++) {
    const item = clusteredItems[i];
    if (!item || !item.id || !item.title) continue;
    const normCat = normalizeArcCategory(item.category);
    categoryCounts[normCat] = (categoryCounts[normCat] || 0) + 1;

    const wireCount = item.velocityWiresCount || 1 + (item.clusteredSources?.length || 0);
    const isEligible =
      wireCount >= 2 || item.urgency === 'flash' || item.urgency === 'developing';
    if (!isEligible) continue;

    const { tokens, anchors } = extractArcTokensAndAnchors(item.title);
    if (anchors.length === 0) continue;

    const [simHi, simLo] = computeStorySimHash64(tokens, anchors);
    const itemTsRaw = Date.parse(item.publishedAt || '');
    const itemMs = Number.isFinite(itemTsRaw) && itemTsRaw > 0 ? itemTsRaw : nowMs;
    if (nowMs - itemMs > ARC_RETENTION_MS) continue;

    let bestArc: NarrativeArcNode | null = null;
    let bestMatchScore = 0;

    for (let a = 0; a < arcs.length; a++) {
      const candidate = arcs[a];
      if (nowMs - candidate.lastUpdatedMs > ARC_RETENTION_MS) continue;
      if (!areArcCategoriesCompatible(item.category, candidate.category)) continue;

      let sharedAnchors = 0;
      for (let x = 0; x < anchors.length; x++) {
        if (candidate.coreAnchors.includes(anchors[x])) {
          sharedAnchors++;
        }
      }
      if (sharedAnchors === 0) continue;

      const dist = hammingDistance64(simHi, simLo, candidate.simHashHi, candidate.simHashLo);
      const matches = sharedAnchors >= 2 || (sharedAnchors >= 1 && dist <= 12);
      if (!matches) continue;

      const matchScore = sharedAnchors * 10 - dist * 0.25;
      if (matchScore > bestMatchScore) {
        bestMatchScore = matchScore;
        bestArc = candidate;
      }
    }

    const sao = extractSaoEventTuple(item.title);
    const itemPol: -1 | 0 | 1 = sao ? sao.polarity : 0;

    if (!bestArc) {
      const coreAnchors = anchors.slice(0, 5);
      const arcId = `arc-${coreAnchors.slice(0, 2).join('-')}-${simHi.toString(16)}`;
      const initialPhase = computeNextArcPhase(item.title, sao, 0, 1, wireCount, 1);
      const newArc: NarrativeArcNode = {
        arcId,
        simHashHi: simHi,
        simHashLo: simLo,
        coreAnchors,
        headlineLabel: item.title.slice(0, 120),
        category: normCat,
        phase: initialPhase,
        firstSeenMs: itemMs,
        lastUpdatedMs: itemMs,
        daySpanCount: 1,
        totalClustersLinked: 1,
        peakWireVelocity: wireCount,
        lastPolarity: itemPol,
        seenClusterIds: [item.id],
      };
      arcs.push(newArc);
      itemToArc.set(item.id, newArc);
      mutated = true;
    } else {
      const alreadyLinked = bestArc.seenClusterIds.includes(item.id);
      if (!alreadyLinked) {
        const prevDateKey = getIstDateKey(bestArc.lastUpdatedMs);
        const itemDateKey = getIstDateKey(itemMs);
        if (itemDateKey !== prevDateKey) {
          bestArc.daySpanCount += 1;
        }
        bestArc.totalClustersLinked += 1;
        bestArc.seenClusterIds.push(item.id);
        if (bestArc.seenClusterIds.length > MAX_ARC_CLUSTER_IDS) {
          bestArc.seenClusterIds.shift();
        }
        mutated = true;
      }
      if (wireCount > bestArc.peakWireVelocity) {
        bestArc.peakWireVelocity = wireCount;
        mutated = true;
      }
      if (itemMs > bestArc.lastUpdatedMs) {
        bestArc.lastUpdatedMs = itemMs;
        bestArc.simHashHi = simHi;
        bestArc.simHashLo = simLo;
        bestArc.headlineLabel = item.title.slice(0, 120);
        mutated = true;
      }
      if (itemMs < bestArc.firstSeenMs) {
        bestArc.firstSeenMs = itemMs;
      }
      const nextPhase = computeNextArcPhase(
        item.title,
        sao,
        bestArc.lastPolarity,
        bestArc.totalClustersLinked,
        bestArc.peakWireVelocity,
        bestArc.daySpanCount
      );
      if (nextPhase !== bestArc.phase) {
        bestArc.phase = nextPhase;
        mutated = true;
      }
      if (itemPol !== 0) {
        bestArc.lastPolarity = itemPol;
      }
      for (let x = 0; x < anchors.length && bestArc.coreAnchors.length < 5; x++) {
        if (!bestArc.coreAnchors.includes(anchors[x])) {
          bestArc.coreAnchors.push(anchors[x]);
        }
      }
      itemToArc.set(item.id, bestArc);
    }
  }

  if (arcs.length > MAX_NARRATIVE_ARCS) {
    arcs.sort((a, b) => b.lastUpdatedMs - a.lastUpdatedMs);
    arcs.length = MAX_NARRATIVE_ARCS;
    mutated = true;
  }

  observeCorpusRegimeDrift(categoryCounts, clusteredItems.length);

  if (mutated) {
    scheduleBrainSave();
  }
  return itemToArc;
}

export function extractNarrativeArcsSnapshot(): NarrativeArcNode[] {
  const arcs = ensureNarrativeArcs();
  const out = new Array<NarrativeArcNode>(arcs.length);
  for (let i = 0; i < arcs.length; i++) {
    const a = arcs[i];
    out[i] = {
      ...a,
      coreAnchors: [...a.coreAnchors],
      seenClusterIds: [...a.seenClusterIds],
    };
  }
  return out;
}

export function mergeWorkerArcsOnMain(arcs?: NarrativeArcNode[]): void {
  if (!Array.isArray(arcs) || arcs.length === 0) return;
  const current = ensureNarrativeArcs();
  const { merged, mutated } = mergeArcNodeLists(current, arcs);
  if (mutated) {
    brainState.narrativeArcs = merged;
    scheduleBrainSave();
  }
}

export function findNarrativeArcForStory(
  item: Pick<NewsItem, 'id' | 'title' | 'category'>
): NarrativeArcNode | null {
  const arcs = brainState.narrativeArcs;
  if (!arcs || arcs.length === 0 || !item?.title) return null;

  if (item.id) {
    for (let i = 0; i < arcs.length; i++) {
      if (arcs[i].seenClusterIds.includes(item.id)) {
        return arcs[i];
      }
    }
  }

  const nowMs = Date.now();
  const { tokens, anchors } = extractArcTokensAndAnchors(item.title);
  if (anchors.length === 0) return null;
  const [simHi, simLo] = computeStorySimHash64(tokens, anchors);

  let bestArc: NarrativeArcNode | null = null;
  let bestScore = 0;

  for (let i = 0; i < arcs.length; i++) {
    const candidate = arcs[i];
    if (nowMs - candidate.lastUpdatedMs > ARC_RETENTION_MS) continue;
    if (!areArcCategoriesCompatible(item.category, candidate.category)) continue;

    let sharedAnchors = 0;
    for (let x = 0; x < anchors.length; x++) {
      if (candidate.coreAnchors.includes(anchors[x])) sharedAnchors++;
    }
    if (sharedAnchors === 0) continue;

    const dist = hammingDistance64(simHi, simLo, candidate.simHashHi, candidate.simHashLo);
    if (sharedAnchors >= 2 || (sharedAnchors >= 1 && dist <= 12)) {
      const score = sharedAnchors * 10 - dist * 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestArc = candidate;
      }
    }
  }

  return bestArc;
}

// ============================================================================
// Phase 10B: Asymmetric Causal Lead-Lag Graph & Cross-Wire Consensus Verifier
// ============================================================================

function ensureCausalEdges(): Record<string, CausalEdgeStat> {
  if (!brainState.causalEdges || typeof brainState.causalEdges !== 'object') {
    brainState.causalEdges = {};
  }
  return brainState.causalEdges;
}

function ensureObservedCausalPairKeys(): string[] {
  if (!Array.isArray(brainState.observedCausalPairKeys)) {
    brainState.observedCausalPairKeys = [];
  }
  return brainState.observedCausalPairKeys;
}

function pruneCausalEdgesInPlace(edges: Record<string, CausalEdgeStat>): boolean {
  const keys = Object.keys(edges);
  if (keys.length <= MAX_CAUSAL_EDGES) return false;
  keys.sort((ka, kb) => {
    const ea = edges[ka];
    const eb = edges[kb];
    const massA = ea.forwardHits + ea.reverseHits;
    const massB = eb.forwardHits + eb.reverseHits;
    if (massB !== massA) return massB - massA;
    return eb.lastObservedMs - ea.lastObservedMs;
  });
  for (let i = MAX_CAUSAL_EDGES; i < keys.length; i++) {
    delete edges[keys[i]];
  }
  return true;
}

function mergeCausalEdgeRecords(
  target: Record<string, CausalEdgeStat>,
  incoming: Record<string, CausalEdgeStat>
): boolean {
  let mutated = false;
  for (const [key, stat] of Object.entries(incoming)) {
    if (!key || !key.includes('>') || !stat || typeof stat !== 'object') continue;
    const fwd =
      typeof stat.forwardHits === 'number' && Number.isFinite(stat.forwardHits)
        ? Math.max(0, stat.forwardHits)
        : 0;
    const rev =
      typeof stat.reverseHits === 'number' && Number.isFinite(stat.reverseHits)
        ? Math.max(0, stat.reverseHits)
        : 0;
    if (fwd <= 0 && rev <= 0) continue;
    const ts =
      typeof stat.lastObservedMs === 'number' && Number.isFinite(stat.lastObservedMs)
        ? stat.lastObservedMs
        : Date.now();
    const prev = target[key];
    if (!prev) {
      target[key] = { forwardHits: fwd, reverseHits: rev, lastObservedMs: ts };
      mutated = true;
    } else {
      const nextFwd = Math.max(prev.forwardHits, fwd);
      const nextRev = Math.max(prev.reverseHits, rev);
      const nextTs = Math.max(prev.lastObservedMs, ts);
      if (
        nextFwd > prev.forwardHits ||
        nextRev > prev.reverseHits ||
        nextTs > prev.lastObservedMs
      ) {
        prev.forwardHits = nextFwd;
        prev.reverseHits = nextRev;
        prev.lastObservedMs = nextTs;
        mutated = true;
      }
    }
  }
  return mutated;
}

function formatCausalDisplayTerm(rawTerm: string): string {
  const lower = (rawTerm || '').toLowerCase();
  if (!lower) return '';
  if (KNOWN_DELTA_ACRONYMS.has(lower)) return lower.toUpperCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Observes directed time-lagged cross-entity transitions (15m <= dt <= 180m)
 * across significant news clusters to learn asymmetric market/policy ripple chains.
 */
export function observeCausalLeadLagGraph(
  clusteredItems: NewsItem[],
  extractAnchorsFn: (title: string) => Set<string>
): void {
  if (!clusteredItems || clusteredItems.length < 2) return;

  const nowMs = Date.now();
  const candidates: Array<{
    id: string;
    ts: number;
    anchors: string[];
    anchorSet: Set<string>;
    weightBoost: number;
  }> = [];

  for (let i = 0; i < clusteredItems.length; i++) {
    const item = clusteredItems[i];
    if (!item || !item.id || !item.title) continue;
    const wireCount = item.velocityWiresCount || 1 + (item.clusteredSources?.length || 0);
    const isSignificant =
      wireCount >= 2 || item.urgency === 'flash' || item.urgency === 'developing';
    if (!isSignificant) continue;

    const ts = Date.parse(item.publishedAt || '');
    if (!Number.isFinite(ts) || ts <= 0) continue;
    if (nowMs - ts > CAUSAL_LOOKBACK_MS || ts > nowMs + 10 * 60_000) continue;

    const rawAnchors = extractAnchorsFn(item.title);
    if (!rawAnchors || rawAnchors.size === 0) continue;
    const anchors: string[] = [];
    const anchorSet = new Set<string>();
    for (const a of rawAnchors) {
      const clean = (a || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (clean.length < 2 || anchorSet.has(clean)) continue;
      anchorSet.add(clean);
      anchors.push(clean);
      if (anchors.length >= 5) break;
    }
    if (anchors.length === 0) continue;

    candidates.push({
      id: item.id,
      ts,
      anchors,
      anchorSet,
      weightBoost: item.urgency === 'flash' || item.isSurge ? 1.35 : 1.0,
    });
  }

  if (candidates.length < 2) return;

  // Keep newest 180 significant clusters, then sort oldest-to-newest
  candidates.sort((a, b) => b.ts - a.ts);
  if (candidates.length > 180) {
    candidates.length = 180;
  }
  candidates.sort((a, b) => a.ts - b.ts);

  const edges = ensureCausalEdges();
  const pairKeys = ensureObservedCausalPairKeys();
  if (observedCausalPairSet.size !== pairKeys.length) {
    observedCausalPairSet = new Set(pairKeys);
  }

  let decayedOnce = false;
  let mutated = false;
  const MAX_PAIRS_PER_EARLIER = 3;

  for (let i = 0; i < candidates.length; i++) {
    const earlier = candidates[i];
    let pairsForEarlier = 0;
    for (let j = i + 1; j < candidates.length && pairsForEarlier < MAX_PAIRS_PER_EARLIER; j++) {
      const later = candidates[j];
      const dtMs = later.ts - earlier.ts;
      if (dtMs < CAUSAL_MIN_LAG_MS) continue;
      if (dtMs > CAUSAL_MAX_LAG_MS) break;
      if (earlier.id === later.id) continue;

      const pairKey = `${earlier.id}>${later.id}`;
      if (observedCausalPairSet.has(pairKey)) {
        pairsForEarlier++;
        continue;
      }

      // Require novel cross-entity anchors in `later` that were absent in `earlier`
      const novelLater: string[] = [];
      for (let b = 0; b < later.anchors.length; b++) {
        const cand = later.anchors[b];
        if (!earlier.anchorSet.has(cand)) {
          novelLater.push(cand);
          if (novelLater.length >= 3) break;
        }
      }
      if (novelLater.length === 0) continue;

      // Apply gentle decay once when at least one new cluster pair is actually observed
      if (!decayedOnce) {
        decayedOnce = true;
        for (const key of Object.keys(edges)) {
          edges[key].forwardHits *= CAUSAL_PAIR_DECAY;
          edges[key].reverseHits *= CAUSAL_PAIR_DECAY;
          if (edges[key].forwardHits + edges[key].reverseHits < 0.05) {
            delete edges[key];
          }
        }
      }

      const w = Math.exp(-dtMs / CAUSAL_HALF_SCALE_MS) * earlier.weightBoost;
      const srcLimit = Math.min(3, earlier.anchors.length);
      for (let aIdx = 0; aIdx < srcLimit; aIdx++) {
        const a = earlier.anchors[aIdx];
        for (let bIdx = 0; bIdx < novelLater.length; bIdx++) {
          const b = novelLater[bIdx];
          if (a === b) continue;
          const revKey = `${b}>${a}`;
          const existingRev = edges[revKey];
          if (existingRev) {
            existingRev.reverseHits += w;
            if (later.ts > existingRev.lastObservedMs) {
              existingRev.lastObservedMs = later.ts;
            }
          } else {
            const fwdKey = `${a}>${b}`;
            const existingFwd = edges[fwdKey];
            if (existingFwd) {
              existingFwd.forwardHits += w;
              if (later.ts > existingFwd.lastObservedMs) {
                existingFwd.lastObservedMs = later.ts;
              }
            } else {
              edges[fwdKey] = {
                forwardHits: w,
                reverseHits: 0,
                lastObservedMs: later.ts,
              };
            }
          }
        }
      }

      observedCausalPairSet.add(pairKey);
      pairKeys.push(pairKey);
      pairsForEarlier++;
      mutated = true;
    }
  }

  if (pairKeys.length > MAX_OBSERVED_CAUSAL_PAIRS) {
    const excess = pairKeys.length - MAX_OBSERVED_CAUSAL_PAIRS;
    pairKeys.splice(0, excess);
    observedCausalPairSet = new Set(pairKeys);
  }

  if (mutated) {
    pruneCausalEdgesInPlace(edges);
    scheduleBrainSave();
  }
}

/**
 * Predicts top downstream causal ripple targets for a seed term or anchor set
 * based on asymmetric directional lag-lead dominance (Transfer Entropy proxy).
 */
export function predictDownstreamRipples(
  seedTermOrAnchors: string | string[],
  limit = 3
): CausalRipplePrediction[] {
  const edges = brainState.causalEdges;
  if (!edges || limit <= 0) return [];

  const seeds = Array.isArray(seedTermOrAnchors) ? seedTermOrAnchors : [seedTermOrAnchors];
  const seedSet = new Set<string>();
  for (let i = 0; i < seeds.length; i++) {
    const clean = (seeds[i] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (clean.length >= 2) {
      seedSet.add(clean);
    }
  }
  if (seedSet.size === 0) return [];

  const agg = new Map<string, { fwd: number; rev: number }>();

  for (const [key, stat] of Object.entries(edges)) {
    const sep = key.indexOf('>');
    if (sep <= 0 || sep >= key.length - 1) continue;
    const a = key.slice(0, sep);
    const b = key.slice(sep + 1);
    const aMatch = seedSet.has(a);
    const bMatch = seedSet.has(b);
    if (aMatch === bMatch) continue; // neither matches, or both are inside seedSet

    const target = aMatch ? b : a;
    const fwdAdd = aMatch ? stat.forwardHits : stat.reverseHits;
    const revAdd = aMatch ? stat.reverseHits : stat.forwardHits;
    const cur = agg.get(target);
    if (cur) {
      cur.fwd += fwdAdd;
      cur.rev += revAdd;
    } else {
      agg.set(target, { fwd: fwdAdd, rev: revAdd });
    }
  }

  const predictions: CausalRipplePrediction[] = [];
  for (const [target, counts] of agg.entries()) {
    if (counts.fwd < 1.8) continue;
    const lagLeadRatio = (counts.fwd + 0.5) / (counts.rev + 0.5);
    if (lagLeadRatio < 1.65) continue;
    const directionScore = clamp(
      (1 - 1 / lagLeadRatio) * Math.tanh(counts.fwd / 3.5),
      0,
      1
    );
    predictions.push({
      targetTerm: formatCausalDisplayTerm(target),
      directionScore: Math.round(directionScore * 1000) / 1000,
      lagLeadRatio: Math.round(lagLeadRatio * 100) / 100,
    });
  }

  predictions.sort((a, b) => {
    if (b.directionScore !== a.directionScore) return b.directionScore - a.directionScore;
    return b.lagLeadRatio - a.lagLeadRatio;
  });

  return predictions.slice(0, limit);
}

export function extractCausalGraphSnapshot(): {
  causalEdges: Record<string, CausalEdgeStat>;
  observedCausalPairKeys: string[];
} {
  const edges = ensureCausalEdges();
  const copyEdges: Record<string, CausalEdgeStat> = {};
  for (const [k, v] of Object.entries(edges)) {
    copyEdges[k] = {
      forwardHits: v.forwardHits,
      reverseHits: v.reverseHits,
      lastObservedMs: v.lastObservedMs,
    };
  }
  const copyPairs = [...ensureObservedCausalPairKeys()].slice(-MAX_OBSERVED_CAUSAL_PAIRS);
  return { causalEdges: copyEdges, observedCausalPairKeys: copyPairs };
}

export function mergeWorkerCausalGraphOnMain(snapshot?: {
  causalEdges: Record<string, CausalEdgeStat>;
  observedCausalPairKeys: string[];
}): void {
  if (!snapshot || typeof snapshot !== 'object') return;
  const currentEdges = ensureCausalEdges();
  const currentPairs = ensureObservedCausalPairKeys();
  if (observedCausalPairSet.size !== currentPairs.length) {
    observedCausalPairSet = new Set(currentPairs);
  }

  let hasNewPairs = false;
  if (Array.isArray(snapshot.observedCausalPairKeys)) {
    for (let i = 0; i < snapshot.observedCausalPairKeys.length; i++) {
      const k = snapshot.observedCausalPairKeys[i];
      if (typeof k === 'string' && k.length > 0 && !observedCausalPairSet.has(k)) {
        observedCausalPairSet.add(k);
        currentPairs.push(k);
        hasNewPairs = true;
      }
    }
    if (currentPairs.length > MAX_OBSERVED_CAUSAL_PAIRS) {
      const excess = currentPairs.length - MAX_OBSERVED_CAUSAL_PAIRS;
      currentPairs.splice(0, excess);
      observedCausalPairSet = new Set(currentPairs);
    }
  }

  const edgesMutated = snapshot.causalEdges
    ? mergeCausalEdgeRecords(currentEdges, snapshot.causalEdges)
    : false;
  if (edgesMutated) {
    pruneCausalEdgesInPlace(currentEdges);
  }

  if (hasNewPairs) {
    scheduleBrainSave();
  }
}

type ConsensusUnitFamily = 'inr_cr' | 'usd_m' | 'bps' | 'pct';

interface ParsedConsensusFigure {
  family: ConsensusUnitFamily;
  value: number;
  raw: string;
}

function parseSingleConsensusFigure(rawFig: string): ParsedConsensusFigure | null {
  const raw = (rawFig || '').trim();
  if (!raw) return null;
  const upper = raw.toUpperCase().replace(/\s+/g, ' ');

  const bpsMatch = /^(\d+(?:\.\d+)?)\s*BPS$/.exec(upper);
  if (bpsMatch) {
    const val = parseFloat(bpsMatch[1]);
    return Number.isFinite(val) ? { family: 'bps', value: val, raw } : null;
  }

  const inrMatch = /^₹\s*([\d,]+(?:\.\d+)?)\s*(LAKH\s*CR|LAKH|CR)$/.exec(upper);
  if (inrMatch) {
    const num = parseFloat(inrMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(num)) return null;
    const unit = inrMatch[2].replace(/\s+/g, ' ');
    const mult = unit === 'LAKH CR' ? 100_000 : unit === 'LAKH' ? 0.01 : 1;
    return { family: 'inr_cr', value: num * mult, raw };
  }

  const usdMatch = /^\$\s*([\d,]+(?:\.\d+)?)\s*([KMBT])$/.exec(upper);
  if (usdMatch) {
    const num = parseFloat(usdMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(num)) return null;
    const unit = usdMatch[2];
    const mult =
      unit === 'T' ? 1_000_000 : unit === 'B' ? 1_000 : unit === 'M' ? 1 : 0.001;
    return { family: 'usd_m', value: num * mult, raw };
  }

  const pctMatch = /^([+-]?\d+(?:\.\d+)?)%$/.exec(upper);
  if (pctMatch) {
    const val = parseFloat(pctMatch[1]);
    return Number.isFinite(val) ? { family: 'pct', value: val, raw } : null;
  }

  return null;
}

function computeMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function formatCompactNumber(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1000) {
    return Math.round(val).toLocaleString('en-US');
  }
  const rounded = Math.round(val * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(abs < 10 ? 2 : 1).replace(/\.?0+$/, '');
}

function formatConsensusUnitValue(family: ConsensusUnitFamily, value: number): string {
  if (family === 'inr_cr') {
    if (value >= 100_000) return `₹${formatCompactNumber(value / 100_000)} Lakh Cr`;
    if (value >= 1) return `₹${formatCompactNumber(value)} Cr`;
    return `₹${formatCompactNumber(value * 100)} Lakh`;
  }
  if (family === 'usd_m') {
    if (value >= 1_000_000) return `$${formatCompactNumber(value / 1_000_000)}T`;
    if (value >= 1_000) return `$${formatCompactNumber(value / 1_000)}B`;
    if (value >= 1) return `$${formatCompactNumber(value)}M`;
    return `$${formatCompactNumber(value * 1_000)}K`;
  }
  if (family === 'bps') return `${formatCompactNumber(value)} bps`;
  return `${formatCompactNumber(value)}%`;
}

/**
 * Verifies numerical and SAO stance consensus across deduplicated canonical wires
 * covering the same cluster, flagging MAD-based numerical outliers and contested framing.
 */
export function verifyClusterConsensus(
  entries: Array<{ source: string; title: string; summary?: string }>,
  extractFiguresFn: (title: string, summary?: string) => string[],
  canonicalKeyFn?: (source: string) => string
): ClusterConsensusReport {
  const emptyReport: ClusterConsensusReport = {
    consensusFigures: [],
    outlierDispatches: [],
    stanceAgreement: 'majority',
    summaryNote: '',
  };
  if (!entries || entries.length < 2) return emptyReport;

  // Deduplicate by canonical publisher key so sub-feeds from one outlet count once
  const byPublisher = new Map<string, { source: string; title: string; summary?: string }>();
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry || !entry.title) continue;
    const key = resolveCanonicalKey(entry.source || '', canonicalKeyFn);
    const prev = byPublisher.get(key);
    const curLen = entry.title.length + (entry.summary?.length || 0);
    const prevLen = prev ? prev.title.length + (prev.summary?.length || 0) : -1;
    if (!prev || curLen > prevLen) {
      byPublisher.set(key, entry);
    }
  }

  const deduped = Array.from(byPublisher.values());
  if (deduped.length < 2) return emptyReport;

  const familyEntries: Record<
    ConsensusUnitFamily,
    Array<{ source: string; value: number; raw: string; isSingleValue: boolean }>
  > = {
    inr_cr: [],
    usd_m: [],
    bps: [],
    pct: [],
  };

  let posCount = 0;
  let negCount = 0;
  let denialReversalCount = 0;
  let affirmativeCount = 0;

  for (let i = 0; i < deduped.length; i++) {
    const entry = deduped[i];
    const figs = extractFiguresFn(entry.title, entry.summary) || [];
    const grouped: Record<ConsensusUnitFamily, ParsedConsensusFigure[]> = {
      inr_cr: [],
      usd_m: [],
      bps: [],
      pct: [],
    };
    for (let f = 0; f < figs.length; f++) {
      const parsed = parseSingleConsensusFigure(figs[f]);
      if (parsed) {
        grouped[parsed.family].push(parsed);
      }
    }
    const families: ConsensusUnitFamily[] = ['inr_cr', 'usd_m', 'bps', 'pct'];
    for (let fi = 0; fi < families.length; fi++) {
      const fam = families[fi];
      const list = grouped[fam];
      if (list.length > 0) {
        familyEntries[fam].push({
          source: entry.source,
          value: list[0].value,
          raw: list[0].raw,
          isSingleValue: list.length === 1,
        });
      }
    }

    const sao = extractSaoEventTuple(entry.title);
    if (sao) {
      if (sao.polarity === 1) posCount++;
      else if (sao.polarity === -1) negCount++;
      if (sao.actionClass === 'denial_reversal') {
        denialReversalCount++;
      } else if (sao.actionClass !== 'neutral_report') {
        affirmativeCount++;
      }
    }
  }

  const consensusFigures: string[] = [];
  const outlierDispatches: { source: string; figure: string; consensusFigure: string }[] = [];
  const families: ConsensusUnitFamily[] = ['inr_cr', 'usd_m', 'bps', 'pct'];

  for (let fi = 0; fi < families.length; fi++) {
    const fam = families[fi];
    const list = familyEntries[fam];
    if (list.length < 2) continue;

    const values = list.map((x) => x.value);
    const med = computeMedian(values);
    const medScale = Math.max(Math.abs(med), 1e-9);
    const agreedCount = list.filter((x) => Math.abs(x.value - med) <= 0.12 * medScale).length;
    const medDisplay = formatConsensusUnitValue(fam, med);

    if (agreedCount >= 2) {
      consensusFigures.push(medDisplay);
    }

    // MAD outlier check when >= 3 distinct publishers report a single value in this unit family
    const singleItems = list.filter((x) => x.isSingleValue);
    if (singleItems.length >= 3) {
      const singleVals = singleItems.map((x) => x.value);
      const singleMed = computeMedian(singleVals);
      const singleScale = Math.max(Math.abs(singleMed), 1e-9);
      const tightAgree = singleItems.filter(
        (x) => Math.abs(x.value - singleMed) <= 0.08 * singleScale
      ).length;
      if (tightAgree >= 2) {
        const absDevs = singleVals.map((v) => Math.abs(v - singleMed));
        const mad = computeMedian(absDevs);
        const madFloor = Math.max(mad, 0.02 * singleScale);
        const consensusDisplay = formatConsensusUnitValue(fam, singleMed);
        for (let s = 0; s < singleItems.length; s++) {
          const item = singleItems[s];
          const dev = Math.abs(item.value - singleMed);
          if (dev > 0.3 * singleScale && dev > 3 * madFloor) {
            outlierDispatches.push({
              source: item.source,
              figure: item.raw,
              consensusFigure: consensusDisplay,
            });
          }
        }
      }
    }
  }

  let stanceAgreement: 'unanimous' | 'majority' | 'contested' = 'majority';
  const polarizedTotal = posCount + negCount;
  if (
    (denialReversalCount >= 1 && affirmativeCount >= 1) ||
    (posCount >= 1 && negCount >= 1 && Math.min(posCount, negCount) / polarizedTotal >= 0.3)
  ) {
    stanceAgreement = 'contested';
  } else if (
    (posCount >= 3 && negCount === 0) ||
    (negCount >= 3 && posCount === 0)
  ) {
    stanceAgreement = 'unanimous';
  }

  const noteParts: string[] = [];
  if (outlierDispatches.length > 0) {
    const first = outlierDispatches[0];
    noteParts.push(
      `Numeric variance: ${outlierDispatches.length} wire${outlierDispatches.length === 1 ? '' : 's'} cites ${first.figure} vs multi-wire consensus ${first.consensusFigure}.`
    );
  } else if (consensusFigures.length > 0) {
    const stanceSuffix =
      stanceAgreement === 'unanimous'
        ? negCount >= 3
          ? ' · Unanimous tightening stance'
          : ' · Unanimous supportive stance'
        : '';
    noteParts.push(
      `Verified consensus across wires: ${consensusFigures.slice(0, 2).join(', ')}${stanceSuffix}.`
    );
  }

  if (stanceAgreement === 'contested') {
    noteParts.push('Contested framing detected across reporting wires.');
  } else if (stanceAgreement === 'unanimous' && noteParts.length === 0) {
    noteParts.push(
      negCount >= 3
        ? 'Unanimous adverse/tightening stance across reporting wires.'
        : 'Unanimous supportive/easing stance across reporting wires.'
    );
  }

  return {
    consensusFigures,
    outlierDispatches,
    stanceAgreement,
    summaryNote: noteParts.join(' '),
  };
}

