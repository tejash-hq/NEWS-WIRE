import React, { useEffect, useRef, useCallback } from 'react';
import { ArrowUp } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';
import { rocketScrollToTop } from '../lib/scrollUtils';

interface ScrollToTopFabProps {
  isSplitOpen: boolean;
  hasActiveAudioBar: boolean;
  hasOpenModalOrSheet?: boolean;
  onBeforeScrollTop?: () => void;
}

export const ScrollToTopFab: React.FC<ScrollToTopFabProps> = ({
  isSplitOpen,
  hasActiveAudioBar,
  hasOpenModalOrSheet = false,
  onBeforeScrollTop,
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const wasVisibleRef = useRef<boolean>(false);
  const cancelGlideRef = useRef<(() => void) | null>(null);

  const cancelGlide = useCallback(() => {
    if (cancelGlideRef.current) {
      cancelGlideRef.current();
      cancelGlideRef.current = null;
    }
  }, []);

  useEffect(() => {
    let ticking = false;
    const syncVisibility = () => {
      ticking = false;
      const btn = buttonRef.current;
      if (!btn) return;
      const nextVisible = !hasOpenModalOrSheet && (window.scrollY || 0) > 220;
      if (nextVisible !== wasVisibleRef.current) {
        wasVisibleRef.current = nextVisible;
        btn.dataset.visible = nextVisible ? 'true' : 'false';
      }
    };

    syncVisibility();

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(syncVisibility);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelGlide();
    };
  }, [hasOpenModalOrSheet, cancelGlide]);

  const handleScrollToTop = useCallback(() => {
    cancelGlide();
    triggerHaptic('light');
    onBeforeScrollTop?.();

    if (buttonRef.current) {
      wasVisibleRef.current = false;
      buttonRef.current.dataset.visible = 'false';
    }

    rocketScrollToTop((cancelFn) => {
      cancelGlideRef.current = cancelFn;
    });
  }, [cancelGlide, onBeforeScrollTop]);

  const rightClass = isSplitOpen
    ? 'right-3.5 sm:right-5 lg:right-[calc(40%+1.25rem)]'
    : 'right-3.5 sm:right-5';

  const bottomClass = hasActiveAudioBar
    ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom,0px))] md:bottom-24'
    : 'bottom-[calc(4.35rem+env(safe-area-inset-bottom,0px))] md:bottom-6';

  return (
    <button
      ref={buttonRef}
      type="button"
      data-visible="false"
      onClick={handleScrollToTop}
      aria-label="Scroll to top"
      title="Jump to top"
      className={`wire-scroll-top-fab fixed z-30 ${rightClass} ${bottomClass} w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--accent-primary)] text-[var(--text-primary)] hover:text-[var(--accent-primary-fg)] border border-[var(--border-strong)] hover:border-transparent flex items-center justify-center cursor-pointer`}
      style={{ boxShadow: 'var(--shadow-elevated)' }}
    >
      <ArrowUp className="w-4 h-4 stroke-[2.5]" />
    </button>
  );
};
