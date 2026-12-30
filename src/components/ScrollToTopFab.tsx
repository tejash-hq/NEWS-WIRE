import React, { useEffect, useRef, useCallback } from 'react';
import { ArrowUp } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';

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
  const rafScrollIdRef = useRef<number | null>(null);

  const cancelGlide = useCallback(() => {
    if (rafScrollIdRef.current !== null) {
      cancelAnimationFrame(rafScrollIdRef.current);
      rafScrollIdRef.current = null;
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
    window.addEventListener('wheel', cancelGlide, { passive: true });
    window.addEventListener('touchstart', cancelGlide, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', cancelGlide);
      window.removeEventListener('touchstart', cancelGlide);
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

    const currentY = window.scrollY || 0;
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || currentY <= 80) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      return;
    }

    const startY = currentY > 800 ? 600 : currentY;
    if (currentY > 800) {
      window.scrollTo({ top: 600, behavior: 'instant' as ScrollBehavior });
    }

    const durationMs = 135;
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const nextY = Math.round(startY * (1 - eased));
      window.scrollTo({ top: nextY, behavior: 'instant' as ScrollBehavior });
      if (t < 1 && nextY > 0) {
        rafScrollIdRef.current = requestAnimationFrame(step);
      } else {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        rafScrollIdRef.current = null;
      }
    };

    rafScrollIdRef.current = requestAnimationFrame(step);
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
