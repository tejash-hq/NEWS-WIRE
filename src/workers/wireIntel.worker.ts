import { NewsItem } from '../types';
import { processNewsRiver } from '../lib/storyIntelligence';
import { computeTopicVelocitySpikes, TopicSpikeEntry } from '../lib/wireQuantEngine';

export interface WireIntelWorkerRequest {
  requestId: number;
  items: NewsItem[];
  watchlistKeywords: string[];
  mutedSources: string[];
  nowMs: number;
}

export interface WireIntelWorkerResponse {
  requestId: number;
  rawRiver: NewsItem[];
  clusteredRiver: NewsItem[];
  topicSpikes: TopicSpikeEntry[];
}

self.onmessage = (event: MessageEvent<WireIntelWorkerRequest>) => {
  const { requestId, items, watchlistKeywords, mutedSources, nowMs } = event.data;
  const rawRiver = processNewsRiver(items, watchlistKeywords, mutedSources, {
    skipClustering: true,
  });
  const clusteredRiver = processNewsRiver(items, watchlistKeywords, mutedSources);
  const topicSpikes = computeTopicVelocitySpikes(clusteredRiver, nowMs);

  const response: WireIntelWorkerResponse = {
    requestId,
    rawRiver,
    clusteredRiver,
    topicSpikes,
  };
  self.postMessage(response);
};
