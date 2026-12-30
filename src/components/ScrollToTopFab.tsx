import React, { useEffect, useRef, useCallback } from 'react';
import { ArrowUp } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';

interface ScrollToTopFabProps {
  isSplitOpen: boolean;
  hasActiveAudioBar: boolean;
  hasOpenModalOrSheet?: boolean;
  onBeforeScrollTop?: () => void;
}

const RING_SIZE = 40;
const RING_STROKE = 1.75;
const RING_RADIUS = (RING_SIZE - RING_STROKE * 2) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const SHOW_AFTER_PX = 260;
const WARP_THRESHOLD_PX = 2200;
const WARP_START_PX = 1400;
const GLIDE_DURATION_MS = 240;

export const ScrollToTopFab: React.FC<ScrollToTopFabProps> = ({
  isSplitOpen,
  hasActiveAudioBar,
  hasOpenModalOrSheet = false,
  onBeforeScrollTop,
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const progressCircleRef = useRef<SVGCircleElement | null>(null);
  const overlayOpenRef = useRef<boolean>(hasOpenModalOrSheet);
  const glideRafRef = useRef<number | null>(null);

  overlayOpenRef.current = hasOpenModalOrSheet;

  const updateFabDom = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn || typeof window === 'undefined') return;

    const y = Math.max(0, window.scrollY || 0);
    const shouldShow = y > SHOW_AFTER_PX && !overlayOpenRef.current;
    btn.dataset.visible = shouldShow ? 'true' : 'false';

    const circle = progressCircleRef.current;
    if (circle) {
      const docEl = document.documentElement;
      const maxScroll = Math.max(1, docEl.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, y / maxScroll));
      circle.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress));
    }
  }, []);

  useEffect(() => {
    updateFabDom();
  }, [hasOpenModalOrSheet, updateFabDom]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let ticking = false;

    const scheduleUpdate = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        updateFabDom();
      });
    };

    scheduleUpdate();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });

    return () => {
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, [updateFabDom]);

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
    window.addEventListener('keydown', stopOnUserInput, { passive: true });

    return () => {
      window.removeEventListener('wheel', stopOnUserInput);
      window.removeEventListener('touchstart', stopOnUserInput);
      window.removeEventListener('keydown', stopOnUserInput);
      cancelGlide();
    };
  }, [cancelGlide]);

  const rocketScrollToTop = useCallback(() => {
    if (typeof window === 'undefined') return;

    triggerHaptic('light');
    onBeforeScrollTop?.();
    cancelGlide();

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      window.scrollTo(0, 0);
      updateFabDom();
      return;
    }

    let startY = Math.max(0, window.scrollY || 0);
    if (startY <= 1) {
      window.scrollTo(0, 0);
      updateFabDom();
      return;
    }

    // Smart Long-River Warp: skip thousands of off-screen rows cleanly before gliding to 0
    if (startY > WARP_THRESHOLD_PX) {
      window.scrollTo(0, WARP_START_PX);
      startY = WARP_START_PX;
    }

    const startTime = performance.now();
    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / GLIDE_DURATION_MS);
      const eased = 1 - Math.pow(1 - t, 4);
      const nextY = Math.round(startY * (1 - eased));
      window.scrollTo(0, nextY);

      if (t < 1) {
        glideRafRef.current = requestAnimationFrame(step);
      } else {
        glideRafRef.current = null;
        window.scrollTo(0, 0);
        updateFabDom();
      }
    };

    glideRafRef.current = requestAnimationFrame(step);
  }, [cancelGlide, onBeforeScrollTop, updateFabDom]);

  const horizontalClass = isSplitOpen
    ? 'hidden lg:inline-flex lg:right-[calc(40%+1.25rem)]'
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
      className={`wire-scroll-top-fab fixed z-30 items-center justify-center w-[38px] h-[38px] sm:w-10 sm:h-10 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] hover:text-[var(--accent-primary)] border border-[var(--border-strong)] cursor-pointer active:scale-95 ${horizontalClass} ${verticalClass}`}
      style={{ boxShadow: 'var(--shadow-elevated)' }}
    >
      <svg
        className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
        aria-hidden="true"
      >
        <circle
          ref={progressCircleRef}
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          stroke="var(--accent-primary)"
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE}
        />
      </svg>
      <ArrowUp className="relative w-4 h-4 stroke-[2.4]" />
    </button>
  );
};
