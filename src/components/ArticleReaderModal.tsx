import React, { useState, useEffect, useMemo } from 'react';
import { NewsItem } from '../types';
import { formatISTTime } from '../lib/timeUtils';
import { sanitizeNewsText, cleanFullContent } from '../lib/stringUtils';
import {
  getPublisherMeta,
  buildDeterministicBrief,
  formatCategoryLabel,
} from '../lib/storyIntelligence';
import { getSafeExternalUrl } from '../lib/urlUtils';
import { speechController } from '../lib/speechController';
import {
  X,
  ExternalLink,
  Play,
  Pause,
  Bookmark,
  BookmarkCheck,
  Share2,
  Check,
  Layers,
  FileText,
  Flame,
  ShieldCheck,
  Clock,
  Tag,
} from 'lucide-react';

interface ArticleReaderModalProps {
  item: NewsItem | null;
  onClose: () => void;
  onToggleBookmark: (id: string) => void;
  allRiverItems: NewsItem[];
  onSelectRelatedStory: (item: NewsItem) => void;
}

export const ArticleReaderModal: React.FC<ArticleReaderModalProps> = ({
  item,
  onClose,
  onToggleBookmark,
  allRiverItems,
  onSelectRelatedStory,
}) => {
  const [activeTab, setActiveTab] = useState<'brief' | 'sources'>('brief');
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const cleanTitle = item ? sanitizeNewsText(item.title) : '';
  const cleanSummary = item ? sanitizeNewsText(item.summary) : '';
  const cleanedFullText = item ? cleanFullContent(item.fullContent || item.summary) : '';

  const directWebpageUrl = item
    ? getSafeExternalUrl(item.url, cleanTitle, item.source)
    : '';

  const deterministicBrief = useMemo(() => {
    if (!item) return null;
    return buildDeterministicBrief(item, allRiverItems);
  }, [item, allRiverItems]);

  useEffect(() => {
    const unsubscribe = speechController.subscribe((snap) => {
      setIsPlayingAudio(
        Boolean(item) &&
          snap.owner === 'reader' &&
          snap.itemId === item?.id &&
          snap.status === 'playing'
      );
    });
    return () => {
      unsubscribe();
    };
  }, [item?.id]);

  useEffect(() => {
    return () => {
      speechController.stop('reader');
    };
  }, []);

  useEffect(() => {
    if (!item) return;
    setActiveTab('brief');
    speechController.stop('reader');
  }, [item?.id]);

  if (!item || !deterministicBrief) return null;

  const pubMeta = getPublisherMeta(item.source);
  const clusteredSources = item.clusteredSources || [];
  const totalSources = 1 + clusteredSources.length;

  const chronologicalMatrix = [
    {
      id: item.id,
      source: item.source,
      title: cleanTitle,
      url: directWebpageUrl,
      timestamp: item.timestamp,
      publishedAt: item.publishedAt,
      isGoogleNews: item.isGoogleNews,
      isPrimary: true,
    },
    ...clusteredSources.map((src) => ({
      id: src.id,
      source: src.source,
      title: sanitizeNewsText(src.title),
      url: getSafeExternalUrl(src.url, src.title, src.source),
      timestamp: src.timestamp,
      publishedAt: src.publishedAt,
      isGoogleNews: src.isGoogleNews,
      isPrimary: false,
    })),
  ].sort(
    (a, b) =>
      (new Date(b.publishedAt).getTime() || 0) -
      (new Date(a.publishedAt).getTime() || 0)
  );

  const getReaderSpeechText = () => {
    return `${cleanTitle}. From ${item.source}. ${deterministicBrief.leadDispatch} ${deterministicBrief.corroboration.summary}`;
  };

  const toggleSpeech = () => {
    if (isPlayingAudio) {
      speechController.stop('reader');
    } else {
      speechController.speak({
        owner: 'reader',
        itemId: item.id,
        text: getReaderSpeechText(),
        rate: playbackRate,
      });
    }
  };

  const handleRateChange = (newRate: number) => {
    setPlaybackRate(newRate);
    if (isPlayingAudio) {
      speechController.speak({
        owner: 'reader',
        itemId: item.id,
        text: getReaderSpeechText(),
        rate: newRate,
      });
    }
  };

  const handleShare = () => {
    navigator.clipboard?.writeText(directWebpageUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <>
      {/* Mobile backdrop only; desktop keeps left live river fully interactive */}
      <div
        onClick={() => {
          speechController.stop('reader');
          onClose();
        }}
        className="fixed inset-0 z-40 bg-black/70 lg:hidden"
        aria-hidden="true"
      />

      {/* Right-Side Slide-Over Split Reader Drawer (40% width on desktop) */}
      <aside
        role="complementary"
        aria-label="Dispatch Slide-Over Reader"
        className="fixed inset-y-0 right-0 z-50 h-[100dvh] w-full sm:w-[88%] md:w-[70%] lg:w-[40%] lg:min-w-[440px] bg-[var(--bg-surface)] border-l border-[var(--border-strong)] flex flex-col theme-surface"
        style={{ boxShadow: 'var(--shadow-elevated)' }}
      >
        {/* Top Drawer Bar */}
        <div className="bg-[var(--bg-elevated)] px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-body font-semibold tabular-nums text-xs text-[var(--text-primary)] whitespace-nowrap">
              {formatISTTime(item.publishedAt, item.timestamp)}
            </span>

            <span className="text-[var(--border-strong)]">|</span>

            <span
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-body text-[11px] font-semibold text-[var(--text-primary)] border"
              style={{
                borderColor: pubMeta.borderColor,
                backgroundColor: pubMeta.bgTint,
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: pubMeta.dotColor }}
              />
              <span className="truncate max-w-[140px]">{item.source}</span>
              {item.isGoogleNews && (
                <span
                  className="inline-flex items-center justify-center w-4 h-4 rounded font-display text-[9px] font-extrabold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] shrink-0"
                  title="Aggregated live via Google News RSS"
                >
                  G
                </span>
              )}
            </span>

            {item.urgency === 'flash' && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-urgent)] bg-[var(--accent-urgent-soft)] border border-[var(--accent-urgent-border)]">
                <Flame className="w-3 h-3" />
                FLASH
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => onToggleBookmark(item.id)}
              className={`p-1.5 rounded-md border text-xs flex items-center gap-1 transition-colors cursor-pointer ${
                item.bookmarked
                  ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
              }`}
              title="Toggle Save (S)"
            >
              {item.bookmarked ? (
                <BookmarkCheck className="w-4 h-4" />
              ) : (
                <Bookmark className="w-4 h-4" />
              )}
            </button>

            <button
              onClick={handleShare}
              className="p-1.5 rounded-md bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
              title="Copy original link"
            >
              {copiedLink ? (
                <Check className="w-4 h-4 text-[var(--accent-positive)]" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
            </button>

            <button
              onClick={() => {
                speechController.stop('reader');
                onClose();
              }}
              className="p-1.5 rounded-md bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--accent-urgent)] border border-[var(--border-subtle)] hover:border-[var(--accent-urgent)] transition-colors cursor-pointer"
              title="Close reader (Esc)"
              aria-label="Close reader"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-Bar: Instant Tabs + Audio Controls */}
        <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-4 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-5 font-display text-[11px] font-extrabold uppercase tracking-wider">
            <button
              onClick={() => setActiveTab('brief')}
              className={`py-2.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'brief'
                  ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              DISPATCH BRIEF
            </button>
            <button
              onClick={() => setActiveTab('sources')}
              className={`py-2.5 border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'sources'
                  ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>SOURCE MATRIX</span>
              <span className="tabular-nums px-1.5 py-0.2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10px]">
                {totalSources}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={toggleSpeech}
              className={`font-display flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer ${
                isPlayingAudio
                  ? 'wire-accent-btn border-transparent'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
              }`}
            >
              {isPlayingAudio ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{isPlayingAudio ? 'PAUSE' : 'LISTEN'}</span>
            </button>

            <div className="hidden sm:flex items-center gap-0.5 bg-[var(--bg-elevated)] p-0.5 rounded border border-[var(--border-subtle)]">
              {[1.0, 1.25, 1.5].map((rate) => (
                <button
                  key={rate}
                  onClick={() => handleRateChange(rate)}
                  className={`px-1.5 py-0.5 rounded font-body text-[10px] font-semibold tabular-nums cursor-pointer ${
                    playbackRate === rate
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {activeTab === 'brief' ? (
            <>
              {/* Headline */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 font-display text-[10px] font-extrabold text-[var(--text-muted)] uppercase tracking-wider">
                  <span>[{formatCategoryLabel(item.category)}]</span>
                  {item.location && (
                    <>
                      <span>·</span>
                      <span>{item.location}</span>
                    </>
                  )}
                  {item.matchedWatchlist && item.matchedWatchlist.length > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-[var(--accent-urgent)]">
                        WATCHLIST: {item.matchedWatchlist.join(', ')}
                      </span>
                    </>
                  )}
                </div>

                <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-snug break-words">
                  {cleanTitle}
                </h2>

                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                  <a
                    href={directWebpageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-display inline-flex items-center gap-2 px-4 py-2 rounded-lg wire-accent-btn text-[11px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    <span>OPEN ORIGINAL DISPATCH</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <span className="font-body text-[11px] font-medium text-[var(--text-muted)]">
                    via {item.source}
                  </span>
                </div>
              </div>

              {/* 3-Point Deterministic Wire Intelligence Card (Instant <1ms) */}
              <section className="rounded-xl overflow-hidden border border-[var(--accent-primary-border)] bg-[var(--bg-elevated)]">
                <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 bg-[var(--bg-surface)]">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-md wire-accent-btn flex items-center justify-center">
                      <ShieldCheck className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h3 className="font-display text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-primary)]">
                        DETERMINISTIC WIRE INTELLIGENCE
                      </h3>
                      <p className="font-body text-[10px] font-medium text-[var(--text-muted)]">
                        Instant 3-Point Desk Verification · Zero Latency
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  {/* 01 Lead Dispatch */}
                  <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--accent-primary-border)] space-y-1">
                    <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-primary)]">
                      01 · LEAD DISPATCH
                    </div>
                    <p className="font-body text-xs sm:text-[13px] font-semibold text-[var(--text-primary)] leading-relaxed">
                      {deterministicBrief.leadDispatch}
                    </p>
                  </div>

                  {/* 02 Corroboration & Coverage */}
                  <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-positive)]">
                        02 · CORROBORATION &amp; COVERAGE
                      </span>
                      <span className="font-display text-[10px] font-extrabold tabular-nums text-[var(--text-muted)]">
                        {deterministicBrief.corroboration.sourceCount}{' '}
                        {deterministicBrief.corroboration.sourceCount === 1 ? 'WIRE' : 'WIRES'}
                      </span>
                    </div>
                    <p className="font-body text-xs sm:text-[13px] font-normal text-[var(--text-secondary)] leading-relaxed">
                      {deterministicBrief.corroboration.summary}
                    </p>
                  </div>

                  {/* 03 Desk Classification */}
                  <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5">
                    <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-warning)]">
                      03 · DESK CLASSIFICATION
                    </div>
                    <p className="font-body text-xs sm:text-[13px] font-normal text-[var(--text-secondary)] leading-relaxed">
                      {deterministicBrief.deskClassification.signalReason}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="font-display text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                        URGENCY: {deterministicBrief.deskClassification.urgency}
                      </span>
                      <span className="font-display text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                        DESK: {deterministicBrief.deskClassification.categoryLabel}
                      </span>
                      <span className="font-display text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                        REGION: {deterministicBrief.deskClassification.locationLabel}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* RSS Dispatch Full Available Text */}
              <section className="space-y-2.5">
                <h3 className="font-display text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  <span>FULL WIRE DISPATCH</span>
                </h3>
                <div className="space-y-3 font-body text-xs sm:text-[13.5px] font-normal text-[var(--text-secondary)] leading-relaxed break-words">
                  {cleanedFullText
                    .split('\n\n')
                    .filter((p) => p.trim().length > 0)
                    .map((para, idx) => (
                      <p key={idx}>{para}</p>
                    ))}
                </div>

                {item.tags && item.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2">
                    <Tag className="w-3 h-3 text-[var(--text-muted)]" />
                    {item.tags.slice(0, 6).map((tag) => (
                      <span
                        key={tag}
                        className="font-body text-[11px] font-medium px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* Related Dispatches */}
              {deterministicBrief.relatedDispatches.length > 0 && (
                <section className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5">
                  <h3 className="font-display text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                    RELATED DISPATCHES ON WIRE
                  </h3>
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-lg overflow-hidden bg-[var(--bg-elevated)]">
                    {deterministicBrief.relatedDispatches.map((rel) => (
                      <button
                        key={rel.id}
                        onClick={() => onSelectRelatedStory(rel)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--bg-hover)] transition-colors space-y-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 font-body text-[10px]">
                          <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatISTTime(rel.publishedAt, rel.timestamp)}
                          </span>
                          <span className="font-medium text-[var(--text-muted)]">
                            · {rel.source}
                          </span>
                        </div>
                        <div className="font-display text-xs font-bold text-[var(--text-primary)] line-clamp-2 leading-snug">
                          {sanitizeNewsText(rel.title)}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : (
            /* SOURCE MATRIX TAB */
            <div className="space-y-4">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[var(--accent-primary)]" />
                    <h3 className="font-display font-extrabold text-xs uppercase tracking-wider text-[var(--text-primary)]">
                      COVERAGE ACROSS{' '}
                      <span className="tabular-nums">{totalSources}</span>{' '}
                      {totalSources === 1 ? 'WIRE' : 'WIRES'}
                    </h3>
                  </div>
                  <span className="font-body text-[11px] font-medium text-[var(--text-muted)]">
                    Chronological comparison
                  </span>
                </div>
                <p className="font-body text-xs text-[var(--text-secondary)]">
                  Compare headline framing and publication timestamps across every corroborating publisher carrying this dispatch.
                </p>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-elevated)]">
                {chronologicalMatrix.map((entry) => {
                  const meta = getPublisherMeta(entry.source);
                  return (
                    <a
                      key={entry.id}
                      href={entry.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 font-body text-[11px]">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: meta.dotColor }}
                          />
                          <span className="font-bold text-[var(--text-primary)]">
                            {entry.source}
                          </span>
                          {entry.isPrimary && (
                            <span className="font-display text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)]">
                              LEAD WIRE
                            </span>
                          )}
                          {entry.isGoogleNews && (
                            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded font-display text-[9px] font-extrabold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)]">
                              G
                            </span>
                          )}
                          <span className="font-semibold tabular-nums text-[var(--text-muted)] inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatISTTime(entry.publishedAt, entry.timestamp)}
                          </span>
                        </div>
                        <p className="font-display text-xs sm:text-[13px] font-bold text-[var(--text-primary)] leading-snug">
                          {entry.title}
                        </p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-1" />
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
