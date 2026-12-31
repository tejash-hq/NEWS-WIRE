import React, { useMemo, useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { NewsItem, NewsCategory } from '../types';
import { buildWireDigest, formatCategoryLabel, getPublisherMeta } from '../lib/storyIntelligence';
import { formatISTTime } from '../lib/timeUtils';
import { sanitizeNewsText } from '../lib/stringUtils';
import { speechController } from '../lib/speechController';
import {
  X,
  Activity,
  Volume2,
  Square,
  Flame,
  Layers,
  Clock,
  Radio,
  ArrowUpRight,
  BarChart3,
  Zap,
} from 'lucide-react';

interface WireDigestModalProps {
  items: NewsItem[];
  activeCategory: NewsCategory;
  onClose: () => void;
  onOpenStory: (item: NewsItem) => void;
}

export const WireDigestModal: React.FC<WireDigestModalProps> = ({
  items,
  activeCategory,
  onClose,
  onOpenStory,
}) => {
  const [isSpeaking, setIsSpeaking] = useState(false);

  const digest = useMemo(
    () => buildWireDigest(items, activeCategory),
    [items, activeCategory]
  );

  useEffect(() => {
    const unsubscribe = speechController.subscribe((snap) => {
      setIsSpeaking(snap.owner === 'briefing' && snap.status === 'playing');
    });
    return () => {
      unsubscribe();
      speechController.stop('briefing');
    };
  }, []);

  const handleToggleAudio = () => {
    if (isSpeaking) {
      speechController.stop('briefing');
    } else {
      speechController.speak({
        owner: 'briefing',
        itemId: 'wire-digest',
        text: digest.audioScript,
        rate: 1.05,
      });
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 overflow-y-auto overscroll-y-contain"
      role="dialog"
      aria-modal="true"
      aria-label="1-Hour Wire Digest"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{
          opacity: 0,
          scale: 0.97,
          y: 4,
          transition: { duration: 0.12, ease: [0.32, 0, 0.67, 0] },
        }}
        transition={{ type: 'spring', stiffness: 500, damping: 36, mass: 0.8 }}
        className="relative w-full max-w-4xl bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl overflow-hidden flex flex-col max-h-[90dvh] theme-surface"
        style={{ boxShadow: 'var(--shadow-elevated)', willChange: 'transform, opacity' }}
      >
        {/* Top Accent Rail */}
        <div className="h-[2px] w-full bg-[var(--accent-primary)]" />

        {/* Modal Header */}
        <div className="bg-[var(--bg-elevated)] px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg wire-accent-btn flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display font-extrabold text-sm sm:text-base uppercase tracking-tight text-[var(--text-primary)]">
                  1-HOUR WIRE DIGEST
                </h2>
                <span className="font-display font-bold text-[10px] uppercase tracking-wider px-2 py-0.5 rounded border border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
                  {digest.windowLabel}
                </span>
                {activeCategory !== 'all' && (
                  <span className="font-display font-bold text-[10px] uppercase tracking-wider px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                    {formatCategoryLabel(activeCategory)}
                  </span>
                )}
              </div>
              <p className="font-body text-[11px] font-medium text-[var(--text-muted)] tabular-nums mt-0.5">
                Instant deterministic desk synthesis · Computed at {digest.generatedAtLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleToggleAudio}
              className={`font-display inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                isSpeaking
                  ? 'border-[var(--accent-urgent-border)] bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)]'
                  : 'wire-accent-btn border-transparent'
              }`}
            >
              {isSpeaking ? (
                <>
                  <Square className="w-3.5 h-3.5" />
                  <span>STOP AUDIO</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>PLAY AUDIO DIGEST</span>
                </>
              )}
            </button>

            <button
              onClick={() => {
                speechController.stop('briefing');
                onClose();
              }}
              className="p-2 rounded-lg bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
              aria-label="Close Wire Digest"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto overscroll-y-contain space-y-6 flex-1">
          {/* Desk Pulse Overview */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <h3 className="font-display font-extrabold text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  DESK PULSE OVERVIEW
                </h3>
              </div>
              {digest.regimePulse && (
                <span
                  title={digest.regimePulse.summary}
                  className="font-display inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[9px] font-extrabold uppercase tracking-wider tabular-nums whitespace-nowrap"
                  style={
                    digest.regimePulse.tone === 'positive'
                      ? {
                          color: 'var(--accent-positive)',
                          backgroundColor: 'var(--accent-positive-soft)',
                          borderColor: 'var(--accent-positive-border)',
                        }
                      : digest.regimePulse.tone === 'urgent'
                      ? {
                          color: 'var(--accent-urgent)',
                          backgroundColor: 'var(--accent-urgent-soft)',
                          borderColor: 'var(--accent-urgent-border)',
                        }
                      : digest.regimePulse.tone === 'warning'
                      ? {
                          color: 'var(--accent-warning)',
                          backgroundColor: 'var(--accent-warning-soft)',
                          borderColor: 'var(--accent-warning-border)',
                        }
                      : {
                          color: 'var(--text-secondary)',
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }
                  }
                >
                  <span>{digest.regimePulse.label}</span>
                  <span className="font-body font-bold opacity-85">
                    ▲ {digest.regimePulse.bullishCount} / ▼ {digest.regimePulse.bearishCount}
                  </span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-lg p-3.5 border-t-2 border-t-[var(--accent-primary)]">
                <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                  LAST 60 MIN
                </div>
                <div className="font-display text-2xl font-extrabold tabular-nums text-[var(--text-primary)] mt-1">
                  {digest.activeLastHour}
                </div>
                <div className="font-body text-[11px] text-[var(--text-muted)] tabular-nums">
                  {digest.activeLast3Hours} in last 3h
                </div>
              </div>

              <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-lg p-3.5 border-t-2 border-t-[var(--accent-urgent)]">
                <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                  FLASH ALERTS
                </div>
                <div className="font-display text-2xl font-extrabold tabular-nums text-[var(--accent-urgent)] mt-1">
                  {digest.flashCount}
                </div>
                <div className="font-body text-[11px] text-[var(--text-muted)] tabular-nums">
                  {digest.developingCount} developing
                </div>
              </div>

              <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-lg p-3.5 border-t-2 border-t-[var(--accent-positive)]">
                <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                  DOMINANT DESK
                </div>
                <div className="font-display text-sm font-extrabold uppercase text-[var(--text-primary)] mt-1.5 truncate">
                  {digest.dominantCategoryLabel}
                </div>
                <div className="font-body text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                  {digest.dominantCategoryCount} active dispatches
                </div>
              </div>

              <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-lg p-3.5 border-t-2 border-t-[var(--accent-warning)]">
                <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                  LEAD WIRE
                </div>
                <div className="font-display text-sm font-extrabold uppercase text-[var(--text-primary)] mt-1.5 truncate">
                  {digest.topPublishers[0]?.name || 'LIVE WIRE'}
                </div>
                <div className="font-body text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                  {digest.topPublishers[0]?.count || 0} dispatches in window
                </div>
              </div>
            </div>

            {digest.topPublishers.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="font-display text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mr-1">
                  TOP ACTIVE WIRES:
                </span>
                {digest.topPublishers.map((pub) => {
                  const meta = getPublisherMeta(pub.name);
                  return (
                    <span
                      key={pub.name}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-[11px] font-semibold text-[var(--text-secondary)]"
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: meta.dotColor }}
                      />
                      <span>{pub.name}</span>
                      <span className="tabular-nums text-[var(--text-muted)]">{pub.count}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </section>

          {/* Top 5 Multi-Source Corroborated Stories */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <h3 className="font-display font-extrabold text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  TOP 5 MULTI-SOURCE &amp; HIGH-PRIORITY DISPATCHES
                </h3>
              </div>
              <span className="font-body text-[11px] text-[var(--text-muted)]">
                Ranked by wire corroboration &amp; urgency
              </span>
            </div>

            {digest.topMultiSourceStories.length === 0 ? (
              <div className="p-6 text-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-xs text-[var(--text-muted)]">
                Awaiting live RSS dispatches to compile the wire digest.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-elevated)]">
                {digest.topMultiSourceStories.map((story, idx) => {
                  const pubMeta = getPublisherMeta(story.source);
                  return (
                    <button
                      key={story.id}
                      onClick={() => {
                        speechController.stop('briefing');
                        onOpenStory(story);
                        onClose();
                      }}
                      className="w-full text-left px-4 py-3.5 hover:bg-[var(--bg-hover)] transition-colors flex items-start gap-3.5 cursor-pointer"
                    >
                      <span className="font-display font-extrabold text-sm tabular-nums text-[var(--accent-primary)] pt-0.5 shrink-0 w-6">
                        0{idx + 1}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="font-body font-semibold tabular-nums text-[var(--text-muted)] inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatISTTime(story.publishedAt, story.timestamp)}
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-body font-semibold text-[var(--text-secondary)]">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: pubMeta.dotColor }}
                            />
                            {story.source}
                          </span>
                          {story.sourceCount > 1 && (
                            <span className="font-display font-bold text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] tabular-nums">
                              {story.sourceCount} WIRES
                            </span>
                          )}
                          {story.urgency === 'flash' && (
                            <span className="inline-flex items-center gap-0.5 font-display font-extrabold text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border border-[var(--accent-urgent-border)]">
                              <Flame className="w-2.5 h-2.5" />
                              FLASH
                            </span>
                          )}
                          {story.isSurge && (
                            <span className="inline-flex items-center gap-0.5 font-display font-extrabold text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border border-[var(--accent-warning-border)]">
                              <Zap className="w-2.5 h-2.5" />
                              SURGE · {story.velocityWiresCount || story.sourceCount}W/{story.surgeWindowMinutes || 1}m
                            </span>
                          )}
                          <span className="font-display font-bold text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                            [{formatCategoryLabel(story.category)}]
                          </span>
                        </div>

                        <h4 className="font-display font-bold text-sm text-[var(--text-primary)] leading-snug">
                          {sanitizeNewsText(story.title)}
                        </h4>

                        {story.summary && (
                          <p className="font-body text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                            {sanitizeNewsText(story.summary)}
                          </p>
                        )}
                      </div>
                      <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-1" />
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Category Breakdown */}
          {digest.categoryBreakdown.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Radio className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <h3 className="font-display font-extrabold text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  DESK BREAKDOWN BY SECTOR
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {digest.categoryBreakdown.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-hidden flex flex-col"
                  >
                    <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2">
                      <span className="font-display font-extrabold text-[11px] uppercase tracking-wider text-[var(--text-primary)]">
                        {group.label}
                      </span>
                      <div className="flex items-center gap-2 text-[10px] font-display font-bold tabular-nums">
                        {group.flashCount > 0 && (
                          <span className="text-[var(--accent-urgent)]">
                            {group.flashCount} FLASH
                          </span>
                        )}
                        <span className="text-[var(--text-muted)]">{group.count} TOTAL</span>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--border-subtle)]">
                      {group.stories.map((story) => (
                        <button
                          key={story.id}
                          onClick={() => {
                            speechController.stop('briefing');
                            onOpenStory(story);
                            onClose();
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--bg-hover)] transition-colors space-y-0.5 cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 font-body text-[10px] text-[var(--text-muted)]">
                            <span className="font-semibold tabular-nums text-[var(--text-secondary)]">
                              {formatISTTime(story.publishedAt, story.timestamp)}
                            </span>
                            <span>·</span>
                            <span className="truncate">{story.source}</span>
                          </div>
                          <div className="font-display font-bold text-xs text-[var(--text-primary)] line-clamp-2 leading-snug">
                            {sanitizeNewsText(story.title)}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
