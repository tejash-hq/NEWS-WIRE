import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bell,
  BellOff,
  CheckCheck,
  ExternalLink,
  Flame,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  AlertInboxEntry,
  AlertInboxKind,
  getNotificationPermissionState,
} from '../lib/alertInbox';
import { formatISTTime } from '../lib/timeUtils';
import { getSafeExternalUrl } from '../lib/urlUtils';

interface AlertInboxModalProps {
  entries: AlertInboxEntry[];
  browserNotifEnabled: boolean;
  onToggleBrowserNotif: () => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onSelectEntry: (entry: AlertInboxEntry) => void;
  onClose: () => void;
}

type AlertFilter = 'all' | AlertInboxKind;

export const AlertInboxModal: React.FC<AlertInboxModalProps> = ({
  entries,
  browserNotifEnabled,
  onToggleBrowserNotif,
  onMarkAllRead,
  onClearAll,
  onSelectEntry,
  onClose,
}) => {
  const [filter, setFilter] = useState<AlertFilter>('all');
  const permission = getNotificationPermissionState();

  const counts = useMemo(() => {
    let flash = 0;
    let surge = 0;
    let watchlist = 0;
    let unread = 0;
    for (const e of entries) {
      if (e.kind === 'flash') flash++;
      else if (e.kind === 'surge') surge++;
      else if (e.kind === 'watchlist') watchlist++;
      if (!e.read) unread++;
    }
    return { all: entries.length, flash, surge, watchlist, unread };
  }, [entries]);

  const filtered = useMemo(() => {
    if (filter === 'all') return entries;
    return entries.filter((e) => e.kind === filter);
  }, [entries, filter]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 overflow-y-auto overscroll-y-contain"
      role="dialog"
      aria-modal="true"
      aria-label="Alert Inbox"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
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
        <div className="h-[2px] w-full bg-[var(--accent-urgent)]" />

        {/* Header */}
        <div className="bg-[var(--bg-elevated)] px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="w-5 h-5 text-[var(--accent-urgent)] shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display font-extrabold uppercase tracking-tight text-[var(--text-primary)] text-sm sm:text-base tabular-nums">
                ALERT INBOX ({counts.all})
              </h3>
              <p className="font-body text-[11px] font-medium text-[var(--text-muted)]">
                Recent FLASH, Surge &amp; Watchlist dispatches
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--accent-urgent)] border border-[var(--border-subtle)] hover:border-[var(--accent-urgent)] transition-colors cursor-pointer shrink-0"
            aria-label="Close alert inbox"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Browser Notifications Control Strip */}
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-primary)]">
              BACKGROUND BROWSER NOTIFICATIONS
            </div>
            <p className="font-body text-[10px] text-[var(--text-muted)]">
              {permission === 'unsupported'
                ? 'Browser notifications are not supported on this device.'
                : permission === 'denied'
                ? 'Permission blocked in browser settings. Enable to receive desktop alerts.'
                : browserNotifEnabled
                ? 'Active when this tab is hidden or unfocused.'
                : 'Notify when FLASH or Watchlist alerts arrive in the background.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleBrowserNotif}
            disabled={permission === 'unsupported' || permission === 'denied'}
            className={`font-display inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0 ${
              browserNotifEnabled && permission === 'granted'
                ? 'bg-[var(--accent-positive-soft)] text-[var(--accent-positive)] border-[var(--accent-positive-border)]'
                : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
            }`}
          >
            {browserNotifEnabled && permission === 'granted' ? (
              <>
                <Bell className="w-3 h-3" />
                <span>ON</span>
              </>
            ) : (
              <>
                <BellOff className="w-3 h-3" />
                <span>{permission === 'denied' ? 'BLOCKED' : 'ENABLE'}</span>
              </>
            )}
          </button>
        </div>

        {/* Filter Chips & Actions */}
        <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)]">
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
            {(
              [
                { id: 'all', label: `ALL (${counts.all})` },
                { id: 'flash', label: `FLASH (${counts.flash})` },
                { id: 'surge', label: `SURGE (${counts.surge})` },
                { id: 'watchlist', label: `WATCH (${counts.watchlist})` },
              ] as const
            ).map((chip) => {
              const active = filter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={`font-display px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'wire-accent-btn border-transparent'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {counts.unread > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="font-display inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-extrabold uppercase bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer"
              >
                <CheckCheck className="w-3 h-3" />
                <span>READ ALL</span>
              </button>
            )}
            {entries.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="font-display inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-extrabold uppercase bg-[var(--bg-elevated)] hover:bg-[var(--accent-urgent-soft)] text-[var(--text-muted)] hover:text-[var(--accent-urgent)] border border-[var(--border-subtle)] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>CLEAR</span>
              </button>
            )}
          </div>
        </div>

        {/* Entries List */}
        <div className="p-4 overflow-y-auto overscroll-y-contain space-y-2 text-xs sm:text-sm">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-[var(--text-muted)] space-y-2">
              <Bell className="w-7 h-7 mx-auto opacity-60" />
              <p className="font-body font-medium text-xs">
                No alerts captured yet. Incoming FLASH, Surge, and Watchlist dispatches appear here automatically while streaming is on.
              </p>
            </div>
          ) : (
            filtered.map((entry) => {
              const directUrl = getSafeExternalUrl(entry.url, entry.title, entry.source);
              const badgeClass =
                entry.kind === 'flash'
                  ? 'bg-[var(--accent-urgent-soft)] text-[var(--accent-urgent)] border-[var(--accent-urgent-border)]'
                  : entry.kind === 'watchlist'
                  ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                  : 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-[var(--accent-warning-border)]';

              return (
                <div
                  key={entry.id}
                  className={`p-3 rounded-lg border flex items-start justify-between gap-3 transition-colors ${
                    entry.read
                      ? 'bg-[var(--bg-elevated)] border-[var(--border-subtle)]'
                      : 'bg-[var(--bg-elevated)] border-[var(--accent-urgent-border)]'
                  } hover:bg-[var(--bg-hover)]`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectEntry(entry);
                      onClose();
                    }}
                    className="text-left space-y-1 cursor-pointer flex-1 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      {!entry.read && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[var(--accent-urgent)] shrink-0"
                          aria-label="Unread"
                        />
                      )}
                      <span
                        className={`font-display inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-extrabold uppercase tracking-wider border ${badgeClass}`}
                      >
                        {entry.kind === 'flash' ? (
                          <Zap className="w-2.5 h-2.5" />
                        ) : entry.kind === 'surge' ? (
                          <Flame className="w-2.5 h-2.5" />
                        ) : (
                          <Bell className="w-2.5 h-2.5" />
                        )}
                        {entry.kind === 'watchlist' && entry.keyword
                          ? entry.keyword
                          : entry.kind}
                      </span>
                      <span className="font-body font-semibold tabular-nums text-[var(--text-muted)]">
                        {formatISTTime(entry.publishedAt, entry.timestamp)}
                      </span>
                      <span className="font-body font-medium text-[var(--text-secondary)]">
                        · {entry.source}
                      </span>
                    </div>
                    <h4 className="font-display font-bold text-[var(--text-primary)] line-clamp-2 leading-snug text-xs sm:text-[13px]">
                      {entry.title}
                    </h4>
                  </button>

                  <a
                    href={directUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors shrink-0"
                    title={`Open original article on ${entry.source}`}
                    aria-label={`Open original article on ${entry.source}`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              );
            })
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
