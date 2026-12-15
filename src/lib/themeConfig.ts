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
      canvas: '#F4F6FA',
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
      surface: '#14110C',
      accent: '#F59E0B',
      urgent: '#EF4444',
    },
    lightSwatch: {
      canvas: '#FAF6EE',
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
      canvas: '#050D0B',
      surface: '#0B1915',
      accent: '#10B981',
      urgent: '#FB7185',
    },
    lightSwatch: {
      canvas: '#F1F7F4',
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
      canvas: '#0A0F14',
      surface: '#121B24',
      accent: '#06B6D4',
      urgent: '#F97316',
    },
    lightSwatch: {
      canvas: '#EEF3F7',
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
      surface: '#191114',
      accent: '#E11D48',
      urgent: '#FB923C',
    },
    lightSwatch: {
      canvas: '#FAF7F5',
      surface: '#FFFFFF',
      accent: '#BE123C',
      urgent: '#C2410C',
    },
  },
];

const VALID_THEME_IDS = new Set<ThemeId>(THEME_DEFINITIONS.map((t) => t.id));

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && VALID_THEME_IDS.has(val as ThemeId);
}

export function isValidThemeMode(val: unknown): val is ThemeMode {
  return val === 'dark' || val === 'light';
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

export function applyThemeToDom(theme: ThemeId, mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-mode', mode);
  if (mode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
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
