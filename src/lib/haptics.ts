export type HapticStyle = 'light' | 'medium' | 'success';

const HAPTIC_PATTERNS: Record<HapticStyle, number | number[]> = {
  light: 8,
  medium: 14,
  success: [8, 28, 10],
};

/**
 * Safe, zero-dependency haptic tap wrapper for mobile & standalone PWA.
 * Silently no-ops on desktop browsers, iOS Safari without Vibration API,
 * or when prefers-reduced-motion is enabled.
 */
export function triggerHaptic(style: HapticStyle = 'light'): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    navigator.vibrate(HAPTIC_PATTERNS[style]);
  } catch {
    // ignore unsupported vibration errors in sandboxed iframes
  }
}
