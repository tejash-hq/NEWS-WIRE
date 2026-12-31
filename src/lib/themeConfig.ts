import type React from 'react';
import { flushSync } from 'react-dom';
import { ThemeId, ThemeMode } from '../types';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  shortLabel: string;
  tagline: string;
  darkSwatch: {
    canvas: string;
    surface: string;
    accent: string;
    urgent: string;
  };
  lightSwatch: {
    canvas: string;
    surface: string;
    accent: string;
    urgent: string;
  };
}

export const THEME_STORAGE_KEY = 'live_wire_theme_id_v1';
export const MODE_STORAGE_KEY = 'live_wire_theme_mode_v1';

export const DEFAULT_THEME_ID: ThemeId = 'obsidian';
export const DEFAULT_THEME_MODE: ThemeMode = 'dark';

export const THEME_DEFINITIONS: ThemeDefinition[] = [
  {
    id: 'obsidian',
    name: 'Carbon Terminal',
    shortLabel: 'Carbon',
    tagline: 'Cobalt ink on deep carbon slate',
    darkSwatch: {
      canvas: '#070A12',
      surface: '#0E1422',
      accent: '#3B82F6',
      urgent: '#F43F5E',
    },
    lightSwatch: {
      canvas: '#F3F5F9',
      surface: '#FFFFFF',
      accent: '#2563EB',
      urgent: '#E11D48',
    },
  },
  {
    id: 'amber_desk',
    name: 'Bloomberg Amber',
    shortLabel: 'Amber',
    tagline: 'Warm trading-desk amber on obsidian',
    darkSwatch: {
      canvas: '#080705',
      surface: '#13100B',
      accent: '#F59E0B',
      urgent: '#EF4444',
    },
    lightSwatch: {
      canvas: '#F9F5EC',
      surface: '#FFFDF8',
      accent: '#B45309',
      urgent: '#DC2626',
    },
  },
  {
    id: 'emerald_floor',
    name: 'Quant Emerald',
    shortLabel: 'Emerald',
    tagline: 'Institutional mint on pine charcoal',
    darkSwatch: {
      canvas: '#050C0A',
      surface: '#0B1814',
      accent: '#10B981',
      urgent: '#FB7185',
    },
    lightSwatch: {
      canvas: '#F0F6F3',
      surface: '#FFFFFF',
      accent: '#047857',
      urgent: '#E11D48',
    },
  },
  {
    id: 'nordic_slate',
    name: 'Arctic Broadcast',
    shortLabel: 'Arctic',
    tagline: 'Precision cyan on fjord steel',
    darkSwatch: {
      canvas: '#090E14',
      surface: '#111A24',
      accent: '#06B6D4',
      urgent: '#F97316',
    },
    lightSwatch: {
      canvas: '#ECF2F7',
      surface: '#FAFCFE',
      accent: '#0E7490',
      urgent: '#EA580C',
    },
  },
  {
    id: 'crimson_press',
    name: 'Editorial Wire',
    shortLabel: 'Editorial',
    tagline: 'Broadsheet crimson on ink newsprint',
    darkSwatch: {
      canvas: '#0D090A',
      surface: '#181114',
      accent: '#E11D48',
      urgent: '#FB923C',
    },
    lightSwatch: {
      canvas: '#F9F6F4',
      surface: '#FFFFFF',
      accent: '#BE123C',
      urgent: '#C2410C',
    },
  },
];

const THEME_MAP = new Map<ThemeId, ThemeDefinition>(
  THEME_DEFINITIONS.map((def) => [def.id, def])
);
const VALID_THEME_IDS = new Set<ThemeId>(THEME_DEFINITIONS.map((t) => t.id));

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && VALID_THEME_IDS.has(val as ThemeId);
}

export function isValidThemeMode(val: unknown): val is ThemeMode {
  return val === 'dark' || val === 'light';
}

export function getThemeCanvasHex(theme: ThemeId, mode: ThemeMode): string {
  const def = THEME_MAP.get(theme) || THEME_DEFINITIONS[0];
  return mode === 'dark' ? def.darkSwatch.canvas : def.lightSwatch.canvas;
}

export function loadThemePrefs(): { theme: ThemeId; mode: ThemeMode } {
  if (typeof window === 'undefined') {
    return { theme: DEFAULT_THEME_ID, mode: DEFAULT_THEME_MODE };
  }
  try {
    const storedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    const storedMode = localStorage.getItem(MODE_STORAGE_KEY);
    return {
      theme: isValidThemeId(storedTheme) ? storedTheme : DEFAULT_THEME_ID,
      mode: isValidThemeMode(storedMode) ? storedMode : DEFAULT_THEME_MODE,
    };
  } catch {
    return { theme: DEFAULT_THEME_ID, mode: DEFAULT_THEME_MODE };
  }
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const normalized = hex.trim();
  const match = /^#([0-9a-fA-F]{6})$/.exec(normalized);
  if (!match) return null;
  const intVal = parseInt(match[1], 16);
  return [(intVal >> 16) & 255, (intVal >> 8) & 255, intVal & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const combined = (toByte(r) << 16) | (toByte(g) << 8) | toByte(b);
  return `#${combined.toString(16).padStart(6, '0').toUpperCase()}`;
}

export function setMetaThemeColorHex(hex: string): void {
  if (typeof document === 'undefined') return;
  let metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (!metaThemeColor) {
    metaThemeColor = document.createElement('meta');
    metaThemeColor.setAttribute('name', 'theme-color');
    document.head.appendChild(metaThemeColor);
  }
  if (metaThemeColor.getAttribute('content') !== hex) {
    metaThemeColor.setAttribute('content', hex);
  }
}

/**
 * Smoothly interpolates <meta name="theme-color"> across the OS status/notification bar
 * using the same cubic ease-out curve as the circular View Transition reveal.
 * Returns a cancel function so rapid toggles abort prior interpolations cleanly.
 */
export function animateMetaThemeColor(
  fromHex: string,
  toHex: string,
  durationMs: number,
  delayMs = 0
): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }
  const fromRgb = parseHexRgb(fromHex);
  const toRgb = parseHexRgb(toHex);
  if (!fromRgb || !toRgb || durationMs <= 0) {
    setMetaThemeColorHex(toHex);
    return () => {};
  }

  let cancelled = false;
  let rafId = 0;
  let startTime: number | null = null;
  let lastWriteElapsed = -Infinity;
  // ~16 throttled DOM writes across durationMs to stay gentle on mobile PWA status-bar IPC
  const minIntervalMs = Math.max(12, durationMs / 16);

  const step = (now: number) => {
    if (cancelled) return;
    if (startTime === null) {
      startTime = now;
    }
    const elapsed = now - startTime;
    if (elapsed < delayMs) {
      rafId = window.requestAnimationFrame(step);
      return;
    }

    const animElapsed = elapsed - delayMs;
    const t = Math.min(1, animElapsed / durationMs);
    const eased = 1 - Math.pow(1 - t, 3);

    if (t >= 1) {
      setMetaThemeColorHex(toHex);
      rafId = 0;
      return;
    }

    if (animElapsed - lastWriteElapsed >= minIntervalMs) {
      lastWriteElapsed = animElapsed;
      const r = fromRgb[0] + (toRgb[0] - fromRgb[0]) * eased;
      const g = fromRgb[1] + (toRgb[1] - fromRgb[1]) * eased;
      const b = fromRgb[2] + (toRgb[2] - fromRgb[2]) * eased;
      setMetaThemeColorHex(rgbToHex(r, g, b));
    }

    rafId = window.requestAnimationFrame(step);
  };

  rafId = window.requestAnimationFrame(step);

  return () => {
    cancelled = true;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
}

export function applyThemeToDom(
  theme: ThemeId,
  mode: ThemeMode,
  options?: { skipMetaThemeColor?: boolean }
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-mode', mode);
  if (mode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  if (!options?.skipMetaThemeColor) {
    setMetaThemeColorHex(getThemeCanvasHex(theme, mode));
  }
}

export function saveThemePrefs(theme: ThemeId, mode: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage quota errors
  }
}

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

/**
 * 120 FPS circular View Transitions reveal originating from the toggle button coordinates.
 * Falls back cleanly on unsupported browsers or when prefers-reduced-motion is enabled.
 */
export function transitionThemeModeWithWipe(
  themeId: ThemeId,
  nextMode: ThemeMode,
  applyModeState: () => void,
  triggerEvent?: React.MouseEvent<HTMLButtonElement>
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    applyModeState();
    return;
  }

  const root = document.documentElement;
  const startViewTransition = (
    document as Document & {
      startViewTransition?: (cb: () => void) => ViewTransitionLike;
    }
  ).startViewTransition;

  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (typeof startViewTransition !== 'function' || prefersReducedMotion) {
    flushSync(() => {
      applyModeState();
    });
    applyThemeToDom(themeId, nextMode);
    saveThemePrefs(themeId, nextMode);
    return;
  }

  let x = window.innerWidth - 48;
  let y = 28;
  if (triggerEvent?.currentTarget) {
    const rect = triggerEvent.currentTarget.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
  } else if (
    triggerEvent &&
    typeof triggerEvent.clientX === 'number' &&
    typeof triggerEvent.clientY === 'number' &&
    (triggerEvent.clientX > 0 || triggerEvent.clientY > 0)
  ) {
    x = triggerEvent.clientX;
    y = triggerEvent.clientY;
  }

  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );

  root.classList.add('theme-wiping');

  let transition: ViewTransitionLike;
  try {
    transition = startViewTransition.call(document, () => {
      flushSync(() => {
        applyModeState();
      });
      applyThemeToDom(themeId, nextMode);
      saveThemePrefs(themeId, nextMode);
    });
  } catch {
    root.classList.remove('theme-wiping');
    flushSync(() => {
      applyModeState();
    });
    applyThemeToDom(themeId, nextMode);
    saveThemePrefs(themeId, nextMode);
    return;
  }

  transition.ready
    .then(() => {
      root.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 420,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)',
        }
      );
    })
    .catch(() => {
      // ignore skipped transitions
    });

  transition.finished.finally(() => {
    root.classList.remove('theme-wiping');
  });
}
