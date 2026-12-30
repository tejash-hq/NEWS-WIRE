/**
 * Shared 135ms GPU-friendly rocket scroll-to-top glide.
 * Warps offscreen distance above 800px to 600px instantly, then eases 600->0
 * using cubic ease-out with behavior: 'instant' on every rAF frame.
 */
export function rocketScrollToTop(
  onCancelRegister?: (cancelFn: () => void) => void
): () => void {
  const noop = () => {};
  if (typeof window === 'undefined') return noop;

  const currentY = window.scrollY || 0;
  const prefersReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (prefersReduced || currentY <= 80) {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    onCancelRegister?.(noop);
    return noop;
  }

  const startY = currentY > 800 ? 600 : currentY;
  if (currentY > 800) {
    window.scrollTo({ top: 600, behavior: 'instant' as ScrollBehavior });
  }

  let rafId: number | null = null;
  let cancelled = false;

  const cleanup = () => {
    window.removeEventListener('wheel', cancel);
    window.removeEventListener('touchstart', cancel);
  };

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    cleanup();
  };

  window.addEventListener('wheel', cancel, { passive: true });
  window.addEventListener('touchstart', cancel, { passive: true });
  onCancelRegister?.(cancel);

  const durationMs = 135;
  const startTime = performance.now();

  const step = (now: number) => {
    if (cancelled) return;
    const t = Math.min(1, (now - startTime) / durationMs);
    const eased = 1 - Math.pow(1 - t, 3);
    const nextY = Math.round(startY * (1 - eased));
    window.scrollTo({ top: nextY, behavior: 'instant' as ScrollBehavior });
    if (t < 1 && nextY > 0) {
      rafId = requestAnimationFrame(step);
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      rafId = null;
      cleanup();
    }
  };

  rafId = requestAnimationFrame(step);
  return cancel;
}
