import React from 'react';
import { motion } from 'motion/react';
import { NewsItem } from '../types';
import { X, BookmarkCheck, Trash2, ExternalLink } from 'lucide-react';
import { formatISTTime } from '../lib/timeUtils';
import { sanitizeNewsText } from '../lib/stringUtils';
import { formatCategoryLabel } from '../lib/storyIntelligence';
import { getSafeExternalUrl } from '../lib/urlUtils';

interface BookmarksModalProps {
  items: NewsItem[];
  onClose: () => void;
  onOpenStory: (item: NewsItem) => void;
  onRemoveBookmark: (id: string) => void;
}

export const BookmarksModal: React.FC<BookmarksModalProps> = ({
  items,
  onClose,
  onOpenStory,
  onRemoveBookmark,
}) => {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 overflow-y-auto overscroll-y-contain"
      role="dialog"
      aria-modal="true"
      aria-label="Saved Dispatches"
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
        className="relative w-full max-w-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl overflow-hidden flex flex-col max-h-[90dvh] theme-surface"
        style={{ boxShadow: 'var(--shadow-elevated)', willChange: 'transform, opacity' }}
      >
        <div className="h-[2px] w-full bg-[var(--accent-primary)]" />

        {/* Header */}
        <div className="bg-[var(--bg-elevated)] px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BookmarkCheck className="w-5 h-5 text-[var(--accent-primary)]" />
            <h3 className="font-display font-extrabold uppercase tracking-tight text-[var(--text-primary)] text-sm sm:text-base tabular-nums">
              SAVED DISPATCHES ({items.length})
            </h3>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--accent-urgent)] border border-[var(--border-subtle)] hover:border-[var(--accent-urgent)] transition-colors cursor-pointer"
            aria-label="Close saved modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* List */}
        <div className="p-4 overflow-y-auto overscroll-y-contain space-y-2.5 text-xs sm:text-sm">
          {items.length === 0 ? (
            <div className="py-12 text-center text-[var(--text-muted)] space-y-2">
              <BookmarkCheck className="w-7 h-7 mx-auto opacity-60" />
              <p className="font-body font-medium text-xs">
                No saved dispatches yet. Press{' '}
                <span className="font-display text-[var(--text-primary)] font-bold">S</span> on any
                focused row or click the bookmark icon to save.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const directUrl = getSafeExternalUrl(item.url, item.title, item.source);

              return (
                <div
                  key={item.id}
                  className="bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] p-3.5 rounded-lg border border-[var(--border-subtle)] flex items-start justify-between gap-3 transition-colors"
                >
                  <div
                    onClick={() => {
                      onOpenStory(item);
                      onClose();
                    }}
                    className="space-y-1 cursor-pointer flex-1 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-body font-semibold tabular-nums text-[var(--text-primary)]">
                        {formatISTTime(item.publishedAt, item.timestamp)}
                      </span>
                      <span className="font-display font-bold text-[10px] text-[var(--accent-primary)] uppercase tracking-wider">
                        [{formatCategoryLabel(item.category)}]
                      </span>
                      <span className="font-body font-medium text-[var(--text-muted)]">
                        · {item.source}
                      </span>
                    </div>
                    <h4 className="font-display font-bold text-[var(--text-primary)] line-clamp-2 leading-snug">
                      {sanitizeNewsText(item.title)}
                    </h4>
                    <p className="font-body text-xs text-[var(--text-secondary)] line-clamp-2">
                      {sanitizeNewsText(item.summary)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={directUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors cursor-pointer"
                      title={`Open original article on ${item.source}`}
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    <button
                      onClick={() => onRemoveBookmark(item.id)}
                      className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--accent-urgent)] hover:bg-[var(--accent-urgent-soft)] transition-colors cursor-pointer"
                      title="Remove from saved"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
