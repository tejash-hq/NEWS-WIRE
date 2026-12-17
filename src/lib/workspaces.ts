import { DeskWorkspace, RiverFilterState, ViewDensity } from '../types';

export const WORKSPACES_STORAGE_KEY = 'live_wire_workspaces_v1';

export const PRESET_WORKSPACES: DeskWorkspace[] = [
  {
    id: 'preset-all-wire',
    name: 'ALL WIRE',
    isPreset: true,
    filters: {
      category: 'all',
      subFilter: 'all',
      urgency: 'all',
      timeRange: 'all_day',
      watchlistOnly: false,
      tickerSymbol: null,
      source: 'all',
    },
  },
  {
    id: 'preset-market-open',
    name: 'MARKET OPEN',
    isPreset: true,
    filters: {
      category: 'india_markets',
      subFilter: 'all',
      urgency: 'all',
      timeRange: 'last_hour',
      watchlistOnly: false,
      tickerSymbol: null,
      source: 'all',
    },
  },
  {
    id: 'preset-sebi-rbi',
    name: 'SEBI / RBI DESK',
    isPreset: true,
    filters: {
      category: 'india_markets',
      subFilter: 'regulatory',
      urgency: 'all',
      timeRange: 'all_day',
      watchlistOnly: false,
      tickerSymbol: null,
      source: 'all',
    },
  },
  {
    id: 'preset-global-macro',
    name: 'GLOBAL MACRO',
    isPreset: true,
    filters: {
      category: 'global_business',
      subFilter: 'all',
      urgency: 'all',
      timeRange: 'past_3_hours',
      watchlistOnly: false,
      tickerSymbol: null,
      source: 'all',
    },
  },
  {
    id: 'preset-surge-flash',
    name: 'SURGE & FLASH',
    isPreset: true,
    filters: {
      category: 'all',
      subFilter: 'all',
      urgency: 'flash_or_surge',
      timeRange: 'all_day',
      watchlistOnly: false,
      tickerSymbol: null,
      source: 'all',
    },
  },
  {
    id: 'preset-terminal-wall',
    name: 'TERMINAL WALL',
    isPreset: true,
    filters: {
      category: 'all',
      subFilter: 'all',
      urgency: 'all',
      timeRange: 'all_day',
      watchlistOnly: false,
      tickerSymbol: null,
      source: 'all',
    },
    density: 'terminal_wall',
  },
];

export function loadCustomWorkspaces(): DeskWorkspace[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(WORKSPACES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (ws): ws is DeskWorkspace =>
          Boolean(ws) &&
          typeof ws.id === 'string' &&
          typeof ws.name === 'string' &&
          Boolean(ws.filters) &&
          !ws.isPreset
      )
      .slice(0, 20);
  } catch {
    return [];
  }
}

export function saveCustomWorkspaces(customWorkspaces: DeskWorkspace[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      WORKSPACES_STORAGE_KEY,
      JSON.stringify(customWorkspaces.filter((w) => !w.isPreset).slice(0, 20))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function doesWorkspaceMatchState(
  ws: DeskWorkspace,
  filters: RiverFilterState,
  density: ViewDensity
): boolean {
  const wf = ws.filters;
  const matchesFilters =
    wf.category === filters.category &&
    (wf.subFilter || 'all') === (filters.subFilter || 'all') &&
    (wf.urgency || 'all') === (filters.urgency || 'all') &&
    (wf.timeRange || 'all_day') === (filters.timeRange || 'all_day') &&
    Boolean(wf.watchlistOnly) === Boolean(filters.watchlistOnly) &&
    (wf.tickerSymbol || null) === (filters.tickerSymbol || null) &&
    (wf.source || 'all') === (filters.source || 'all');

  if (!matchesFilters) return false;

  if (ws.density) {
    return ws.density === density;
  }

  // Ensure ALL WIRE preset does not simultaneously highlight when Terminal Wall preset is active
  if (ws.id === 'preset-all-wire' && density === 'terminal_wall') {
    return false;
  }

  return true;
}
