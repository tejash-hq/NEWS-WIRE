import React from 'react';
import { Volume2, Pause, Play, Square } from 'lucide-react';
import { NewsItem } from '../types';
import { formatISTTime } from '../lib/timeUtils';

interface AudioPlayerGlobalProps {
  currentPlayingItem: NewsItem | null;
  isPlaying: boolean;
  onTogglePlayPause: () => void;
  onStop: () => void;
}

export const AudioPlayerGlobal: React.FC<AudioPlayerGlobalProps> = ({
  currentPlayingItem,
  isPlaying,
  onTogglePlayPause,
  onStop,
}) => {
  if (!currentPlayingItem) return null;

  return (
    <div
      className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] md:bottom-4 left-3 right-3 md:left-auto md:right-6 md:w-96 z-40 bg-[var(--bg-surface)] border border-[var(--accent-primary-border)] rounded-xl p-3 flex items-center justify-between gap-3 theme-surface"
      style={{ boxShadow: 'var(--shadow-elevated)' }}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg wire-accent-btn flex items-center justify-center shrink-0">
          <Volume2 className="w-4 h-4" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 text-[10px]">
            <span className="font-display font-extrabold uppercase tracking-wider text-[var(--accent-primary)]">
              AUDIO WIRE
            </span>
            <span className="text-[var(--border-strong)]">·</span>
            <span className="font-body font-semibold tabular-nums text-[var(--text-muted)]">
              {formatISTTime(currentPlayingItem.publishedAt, currentPlayingItem.timestamp)}
            </span>
          </div>
          <p className="font-display text-xs font-bold text-[var(--text-primary)] truncate leading-tight">
            {currentPlayingItem.title}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={onTogglePlayPause}
          className="p-2 rounded-lg wire-accent-btn transition-colors cursor-pointer"
          title={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>

        <button
          onClick={onStop}
          className="p-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
          title="Stop Audio"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
