import { NewsCategory, NewsItem, SignalTag, UrgencyLevel } from '../types';
import { extractAnchorTokens, processNewsRiver } from '../lib/storyIntelligence';
import {
  computeTopicVelocitySpikes,
  tokenizeQuantText,
  TopicSpikeEntry,
} from '../lib/wireQuantEngine';
import {
  initLivingBrainFromIdb,
  buildPpmiSemanticGraph,
  serializePpmiGraph,
  extractScoopStatsSnapshot,
  observeNarrativeArcs,
  extractNarrativeArcsSnapshot,
  observeCausalLeadLagGraph,
  extractCausalGraphSnapshot,
  type SerializedPpmiGraph,
  type PublisherScoopStat,
  type NarrativeArcNode,
  type CausalEdgeStat,
} from '../lib/livingBrainEngine';
import {
  hydrateNbPriorsSnapshot,
  type SerializedNbPriorsSnapshot,
} from '../lib/categoryClassifier';

// Hydrate persisted Living Brain state inside the worker (zero window/localStorage access)
void initLivingBrainFromIdb();

export interface WorkerItemPatch {
  id: string;
  category: NewsCategory;
  subCategory?: string;
  urgency: UrgencyLevel;
  signalTags?: SignalTag[];
  extractedFigures?: string[];
  matchedWatchlist?: string[];
  isSurge?: boolean;
  surgeWindowMinutes?: number;
  velocityWiresCount?: number;
  clusteredSourceIds?: string[];
}

export interface WireIntelWorkerRequest {
  requestId: number;
  items: NewsItem[];
  watchlistKeywords: string[];
  mutedSources: string[];
  nowMs: number;
  nbPriors?: SerializedNbPriorsSnapshot | null;
}

export interface WireIntelWorkerResponse {
  requestId: number;
  rawPatches?: WorkerItemPatch[];
  clusterPatches?: WorkerItemPatch[];
  topicSpikes: TopicSpikeEntry[];
  ppmiGraph?: SerializedPpmiGraph;
  scoopSnapshot?: {
    publisherScoopStats: Record<string, PublisherScoopStat>;
    seenClusterIds: string[];
  };
  narrativeArcs?: NarrativeArcNode[];
  causalSnapshot?: {
    causalEdges: Record<string, CausalEdgeStat>;
    observedCausalPairKeys: string[];
  };
  fallbackToSync?: boolean;
}

function toItemPatch(item: NewsItem, includeClusterMeta: boolean): WorkerItemPatch {
  const patch: WorkerItemPatch = {
    id: item.id,
    category: item.category,
    urgency: item.urgency,
  };
  if (item.subCategory) patch.subCategory = item.subCategory;
  if (item.signalTags && item.signalTags.length > 0) {
    patch.signalTags = item.signalTags;
  }
  if (item.extractedFigures && item.extractedFigures.length > 0) {
    patch.extractedFigures = item.extractedFigures;
  }
  if (item.matchedWatchlist && item.matchedWatchlist.length > 0) {
    patch.matchedWatchlist = item.matchedWatchlist;
  }
  if (includeClusterMeta) {
    if (item.isSurge) patch.isSurge = true;
    if (item.surgeWindowMinutes !== undefined) {
      patch.surgeWindowMinutes = item.surgeWindowMinutes;
    }
    if (item.velocityWiresCount && item.velocityWiresCount > 1) {
      patch.velocityWiresCount = item.velocityWiresCount;
    }
    if (item.clusteredSources && item.clusteredSources.length > 0) {
      patch.clusteredSourceIds = item.clusteredSources.map((src) => src.id);
    }
  }
  return patch;
}

self.onmessage = (event: MessageEvent<WireIntelWorkerRequest>) => {
  const { requestId, items, watchlistKeywords, mutedSources, nowMs, nbPriors } = event.data;

  try {
    if (nbPriors) {
      hydrateNbPriorsSnapshot(nbPriors);
    }
    // Convert raw river to compact ID-keyed patches immediately so full objects aren't held
    // alongside the clustered pass or duplicated across the structured-clone boundary.
    const rawRiver = processNewsRiver(items, watchlistKeywords, mutedSources, {
      skipClustering: true,
    });
    const rawPatches = new Array<WorkerItemPatch>(rawRiver.length);
    for (let i = 0; i < rawRiver.length; i++) {
      rawPatches[i] = toItemPatch(rawRiver[i], false);
    }

    const clusteredRiver = processNewsRiver(items, watchlistKeywords, mutedSources);
    observeNarrativeArcs(clusteredRiver, nowMs);
    observeCausalLeadLagGraph(clusteredRiver, extractAnchorTokens);
    const graph = buildPpmiSemanticGraph(clusteredRiver, tokenizeQuantText);
    const topicSpikes = computeTopicVelocitySpikes(clusteredRiver, nowMs);

    const clusterPatches = new Array<WorkerItemPatch>(clusteredRiver.length);
    for (let i = 0; i < clusteredRiver.length; i++) {
      clusterPatches[i] = toItemPatch(clusteredRiver[i], true);
    }

    const response: WireIntelWorkerResponse = {
      requestId,
      rawPatches,
      clusterPatches,
      topicSpikes,
      ppmiGraph: serializePpmiGraph(graph),
      scoopSnapshot: extractScoopStatsSnapshot(),
      narrativeArcs: extractNarrativeArcsSnapshot(),
      causalSnapshot: extractCausalGraphSnapshot(),
    };
    self.postMessage(response);
  } catch {
    try {
      const fallback: WireIntelWorkerResponse = {
        requestId,
        topicSpikes: [],
        fallbackToSync: true,
      };
      self.postMessage(fallback);
    } catch {
      // Main thread handles worker failure via sync fallback
    }
  }
};
