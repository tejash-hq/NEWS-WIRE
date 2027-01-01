import React, { useMemo } from 'react';
import { TrendingUp, X } from 'lucide-react';
import { TopicSpikeEntry } from '../lib/wireQuantEngine';
import {
  getLatestPpmiGraph,
  getTopPpmiNeighborsForTerm,
  predictDownstreamRipples,
} from '../lib/livingBrainEngine';

interface TopicSpikeBarProps {
  spikes: TopicSpikeEntry[];
  activeSpikeTerm: string | null;
  isVisible?: boolean;
  onSelectTerm: (term: string) => void;
  onClearTerm: () => void;
  onDismiss: () => void;
}

const SparklineSvg: React.FC<{ buckets: number[] }> = React.memo(({ buckets }) => {
  const width = 28;
  const height = 10;
  let maxVal = 1;
  for (let i = 0; i < buckets.length; i++) {
    if (buckets[i] > maxVal) maxVal = buckets[i];
  }
  const stepX = buckets.length > 1 ? width / (buckets.length - 1) : width;
  const points = buckets
    .map((val, idx) => {
      const x = Math.round(idx * stepX * 10) / 10;
      const y = Math.round((height - 1.5 - (val / maxVal) * (height - 3)) * 10) / 10;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      className="shrink-0 opacity-85"
      aria-hidden="true"
    >
      <polyline
        points={points}
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
});

SparklineSvg.displayName = 'SparklineSvg';

export const TopicSpikeBar: React.FC<TopicSpikeBarProps> = ({
  spikes,
  activeSpikeTerm,
  isVisible = true,
  onSelectTerm,
  onClearTerm,
  onDismiss,
}) => {
  const graphBuiltAt = getLatestPpmiGraph()?.builtAtMs ?? 0;

  const enrichedSpikes = useMemo(() => {
    if (!spikes || spikes.length === 0) return [];
    return spikes.map((spike) => {
      const neighbors = getTopPpmiNeighborsForTerm(spike.term, 3);
      const momentumGlyph =
        spike.momentum === 'accelerating'
          ? '▲'
          : spike.momentum === 'cooling'
          ? '↘'
          : '';
      const hawkesTitlePart =
        typeof spike.hawkesIntensity === 'number'
          ? ` · Hawkes λ=${spike.hawkesIntensity.toFixed(1)} (${(spike.momentum || 'active').toUpperCase()})`
          : '';
      const ripples = predictDownstreamRipples(spike.normalizedKey, 2);
      const baseTitle = `${spike.term}: ${spike.activeMentions} dispatches across ${spike.distinctPublishers} wires (+${spike.zScore.toFixed(1)}σ vs 12h EWMA baseline, ${spike.multiplier.toFixed(1)}x velocity)${hawkesTitlePart}`;
      const withNeighbors =
        neighbors.length > 0
          ? `${baseTitle} · Co-moving on wire: ${neighbors.join(', ')}`
          : baseTitle;
      const tooltipTitle =
        ripples.length > 0
          ? `${withNeighbors} · Ripple watch: ${ripples.map((r) => r.targetTerm).join(', ')}`
          : withNeighbors;

      return {
        spike,
        termLower: spike.term.toLowerCase(),
        isExtreme: spike.zScore >= 3.0,
        momentumGlyph,
        tooltipTitle,
      };
    });
    // graphBuiltAt invalidates cached neighbor tooltips when a new PPMI graph hydrates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spikes, graphBuiltAt]);

  if (!spikes || spikes.length === 0) return null;

  const activeLower = (activeSpikeTerm || '').trim().toLowerCase();
  const isCollapsed = !isVisible;

  return (
    <div
      className="spike-bar-collapse"
      data-collapsed={isCollapsed ? 'true' : 'false'}
      aria-hidden={isCollapsed}
    >
      <div className="spike-bar-inner" inert={isCollapsed || undefined}>
        <div
          id="topic-spike-bar"
          className="h-[34px] bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] px-3 sm:px-4 flex items-center gap-2 select-none theme-surface"
        >
          <div className="flex items-center gap-1.5 pr-2.5 border-r border-[var(--border-subtle)] shrink-0">
            <TrendingUp className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span className="font-display font-extrabold text-[10px] uppercase tracking-wider text-[var(--text-primary)] whitespace-nowrap">
              SPIKING NOW
            </span>
          </div>

          <div className="flex-1 overflow-x-auto scrollbar-none flex items-center gap-1.5 min-w-0 py-1">
            {enrichedSpikes.map(({ spike, termLower, isExtreme, momentumGlyph, tooltipTitle }) => {
              const isActive = activeLower !== '' && activeLower === termLower;

              return (
                <button
                  key={spike.normalizedKey}
                  type="button"
                  onClick={() => onSelectTerm(spike.term)}
                  aria-pressed={isActive}
                  data-active={isActive ? 'true' : 'false'}
                  className={`spike-pill inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[var(--accent-primary-soft)]'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                  }`}
                  title={tooltipTitle}
                >
                  <span className="font-display font-bold text-[10px] tracking-tight text-[var(--text-primary)]">
                    {spike.term}
                  </span>
                  <span
                    className={`font-body font-bold tabular-nums text-[10px] leading-none ${
                      isExtreme ? 'text-[var(--accent-urgent)]' : 'text-[var(--accent-primary)]'
                    }`}
                  >
                    +{spike.zScore.toFixed(1)}σ{momentumGlyph ? ` ${momentumGlyph}` : ''}
                  </span>
                  <span className="font-body font-semibold tabular-nums text-[9px] text-[var(--text-muted)] leading-none">
                    {spike.distinctPublishers}w
                  </span>
                  <span
                    className={
                      isExtreme ? 'text-[var(--accent-urgent)]' : 'text-[var(--accent-primary)]'
                    }
                  >
                    <SparklineSvg buckets={spike.sparklineBuckets} />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 pl-2 border-l border-[var(--border-subtle)] shrink-0">
            {activeLower !== '' && (
              <button
                type="button"
                onClick={onClearTerm}
                className="font-display px-2 py-0.5 rounded-md text-[9px] font-extrabold uppercase tracking-wider bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border border-[var(--accent-urgent-border)] hover:bg-[var(--accent-urgent)] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                title={`Clear active spike filter (${activeSpikeTerm})`}
              >
                CLEAR
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              title="Hide Spiking Now bar"
              aria-label="Hide Spiking Now bar"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

