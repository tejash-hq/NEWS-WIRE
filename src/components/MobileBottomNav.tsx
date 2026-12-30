import React from 'react';
import { Newspaper, Search, Sparkles, BookmarkCheck, RefreshCw } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';

interface MobileBottomNavProps {
  activeTab: 'wire' | 'digest' | 'saved';
  bookmarkedCount: number;
  isSyncing: boolean;
  onTapWire: () => void;
  onTapSearch: () => void;
  onTapDigest: () => void;
  onTapSaved: () => void;
  onTapSync: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  bookmarkedCount,
  isSyncing,
  onTapWire,
  onTapSearch,
  onTapDigest,
  onTapSaved,
  onTapSync,
}) => {
  const itemBase =
    'flex-1 flex flex-col items-center justify-center gap-0.5 py-2 min-h-[52px] font-display text-[9px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer active:scale-95';

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="fixed inset-x-0 bottom-0 z-30 md:hidden bg-[var(--bg-surface)] border-t border-[var(--border-strong)] theme-surface"
      style={{
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        boxShadow: '0 -8px 24px -12px rgba(0, 0, 0, 0.45)',
      }}
    >
      <div className="flex items-stretch justify-between px-1">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onTapWire();
          }}
          className={`${itemBase} ${
            activeTab === 'wire'
              ? 'text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)]'
          }`}
        >
          <Newspaper className="w-4 h-4" />
          <span>WIRE</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onTapSearch();
          }}
          className={`${itemBase} text-[var(--text-muted)] active:text-[var(--text-primary)]`}
        >
          <Search className="w-4 h-4" />
          <span>SEARCH</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onTapDigest();
          }}
          className={`${itemBase} ${
            activeTab === 'digest'
              ? 'text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)]'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>DIGEST</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onTapSaved();
          }}
          className={`${itemBase} relative ${
            activeTab === 'saved'
              ? 'text-[var(--accent-primary)]'
              : bookmarkedCount === 0
              ? 'text-[var(--text-muted)] opacity-75'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          <span className="relative inline-flex items-center justify-center">
            <BookmarkCheck className="w-4 h-4" />
            {bookmarkedCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-body font-bold text-[8px] leading-[14px] text-center tabular-nums">
                {bookmarkedCount > 99 ? '99+' : bookmarkedCount}
              </span>
            )}
          </span>
          <span>SAVED</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('medium');
            onTapSync();
          }}
          disabled={isSyncing}
          className={`${itemBase} text-[var(--text-muted)] active:text-[var(--accent-primary)] disabled:opacity-60`}
        >
          <RefreshCw
            className={`w-4 h-4 ${isSyncing ? 'animate-spin text-[var(--accent-primary)]' : ''}`}
          />
          <span>{isSyncing ? 'SYNCING' : 'SYNC'}</span>
        </button>
      </div>
    </nav>
  );
};
