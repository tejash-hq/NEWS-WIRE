import React, { useEffect, useRef, useCallback } from 'react';
import { ArrowUp } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';

interface ScrollToTopFabProps {
  isSplitOpen: boolean;
  hasActiveAudioBar: boolean;
  hasOpenModalOrSheet?: boolean;
  onBeforeScrollTop?: () => void;
}

const SHOW_AFTER_PX = 220;
const INSTANT_TOP_THRESHOLD_PX = 80;
const WARP_THRESHOLD_PX = 850;
const WARP_START_PX = 650;
const GLIDE_DURATION_MS = 140;

export const ScrollToTopFab: React.FC<ScrollToTopFabProps> = ({
  isSplitOpen,
  hasActiveAudioBar,
  hasOpenModalOrSheet = false,
  onBeforeScrollTop,
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const wasVisibleRef = useRef<boolean>(false);
  const overlayOpenRef = useRef<boolean>(hasOpenModalOrSheet);
  const glideRafRef = useRef<number | null>(null);

  overlayOpenRef.current = hasOpenModalOrSheet;

  const syncVisibility = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn || typeof window === 'undefined') return;
    const nextVisible = window.scrollY > SHOW_AFTER_PX && !overlayOpenRef.current;
    if (nextVisible !== wasVisibleRef.current) {
      wasVisibleRef.current = nextVisible;
      btn.dataset.visible = nextVisible ? 'true' : 'false';
    }
  }, []);

  useEffect(() => {
    syncVisibility();
  }, [hasOpenModalOrSheet, syncVisibility]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let ticking = false;

    const handleScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        syncVisibility();
      });
    };

    syncVisibility();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [syncVisibility]);

  const cancelGlide = useCallback(() => {
    if (glideRafRef.current !== null) {
      cancelAnimationFrame(glideRafRef.current);
      glideRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const stopOnUserInput = () => cancelGlide();

    window.addEventListener('wheel', stopOnUserInput, { passive: true });
    window.addEventListener('touchstart', stopOnUserInput, { passive: true });

    return () => {
      window.removeEventListener('wheel', stopOnUserInput);
      window.removeEventListener('touchstart', stopOnUserInput);
      cancelGlide();
    };
  }, [cancelGlide]);

  const rocketScrollToTop = useCallback(() => {
    if (typeof window === 'undefined') return;

    triggerHaptic('light');
    onBeforeScrollTop?.();
    cancelGlide();

    wasVisibleRef.current = false;
    if (buttonRef.current) {
      buttonRef.current.dataset.visible = 'false';
    }

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || window.scrollY <= INSTANT_TOP_THRESHOLD_PX) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      return;
    }

    if (window.scrollY > WARP_THRESHOLD_PX) {
      window.scrollTo({ top: WARP_START_PX, behavior: 'instant' as ScrollBehavior });
    }

    const startY = Math.min(window.scrollY, WARP_START_PX);
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / GLIDE_DURATION_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      window.scrollTo({
        top: Math.round(startY * (1 - eased)),
        behavior: 'instant' as ScrollBehavior,
      });

      if (t < 1) {
        glideRafRef.current = requestAnimationFrame(step);
      } else {
        glideRafRef.current = null;
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
    };

    glideRafRef.current = requestAnimationFrame(step);
  }, [cancelGlide, onBeforeScrollTop]);

  const horizontalClass = isSplitOpen
    ? 'hidden lg:inline-flex right-3.5 sm:right-5 lg:right-[calc(40%+1.25rem)]'
    : 'inline-flex right-3.5 sm:right-5';

  const verticalClass = hasActiveAudioBar
    ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom,0px))] md:bottom-24'
    : 'bottom-[calc(4.35rem+env(safe-area-inset-bottom,0px))] md:bottom-6';

  return (
    <button
      ref={buttonRef}
      type="button"
      data-visible="false"
      onClick={rocketScrollToTop}
      aria-label="Scroll to top"
      title="Back to top"
      className={`wire-scroll-top-fab fixed z-30 items-center justify-center w-9 h-9 sm:w-9.5 sm:h-9.5 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--accent-primary)] text-[var(--text-primary)] hover:text-[var(--accent-primary-fg)] border border-[var(--border-strong)] hover:border-transparent cursor-pointer active:scale-95 ${horizontalClass} ${verticalClass}`}
      style={{ boxShadow: 'var(--shadow-elevated)' }}
    >
      <ArrowUp className="w-4 h-4 stroke-[2.5]" />
    </button>
  );
};
