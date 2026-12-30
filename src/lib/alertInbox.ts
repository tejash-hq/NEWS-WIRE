import { NewsItem } from '../types';
import { sanitizeNewsText } from './stringUtils';

export type AlertInboxKind = 'flash' | 'surge' | 'watchlist';

export interface AlertInboxEntry {
  id: string;
  title: string;
  source: string;
  publishedAt: string;
  timestamp: string;
  kind: AlertInboxKind;
  keyword?: string;
  url: string;
  read: boolean;
  receivedAt: number;
}

const ALERT_INBOX_STORAGE_KEY = 'live_wire_alert_inbox_v1';
const BROWSER_NOTIF_PREF_KEY = 'live_wire_browser_notif_v1';
const MAX_ALERT_INBOX_ITEMS = 60;

export function loadAlertInbox(): AlertInboxEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ALERT_INBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is AlertInboxEntry => {
        return (
          entry &&
          typeof entry.id === 'string' &&
          typeof entry.title === 'string' &&
          typeof entry.source === 'string'
        );
      })
      .slice(0, MAX_ALERT_INBOX_ITEMS);
  } catch {
    return [];
  }
}

export function saveAlertInbox(entries: AlertInboxEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      ALERT_INBOX_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_ALERT_INBOX_ITEMS))
    );
  } catch {
    // Ignore quota errors
  }
}

export function appendAlertsToInbox(
  existing: AlertInboxEntry[],
  candidates: NewsItem[]
): { next: AlertInboxEntry[]; added: AlertInboxEntry[] } {
  if (candidates.length === 0) return { next: existing, added: [] };
  const existingIds = new Set(existing.map((e) => e.id));
  const now = Date.now();
  const added: AlertInboxEntry[] = [];

  for (const item of candidates) {
    if (existingIds.has(item.id)) continue;
    const isWatchlist = Boolean(item.matchedWatchlist && item.matchedWatchlist.length > 0);
    const kind: AlertInboxKind =
      item.urgency === 'flash' ? 'flash' : isWatchlist ? 'watchlist' : 'surge';

    if (item.urgency !== 'flash' && !isWatchlist && !item.isSurge) continue;

    existingIds.add(item.id);
    added.push({
      id: item.id,
      title: sanitizeNewsText(item.title),
      source: item.source,
      publishedAt: item.publishedAt,
      timestamp: item.timestamp,
      kind,
      keyword: isWatchlist ? item.matchedWatchlist?.[0] : undefined,
      url: item.url,
      read: false,
      receivedAt: now,
    });
  }

  if (added.length === 0) return { next: existing, added: [] };
  const next = [...added, ...existing].slice(0, MAX_ALERT_INBOX_ITEMS);
  saveAlertInbox(next);
  return { next, added };
}

export function loadBrowserNotifPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(BROWSER_NOTIF_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveBrowserNotifPref(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(BROWSER_NOTIF_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotifPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendBrowserAlertNotification(
  entry: AlertInboxEntry,
  onClickOpen?: (entryId: string) => void
): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  if (document.visibilityState === 'visible' && document.hasFocus()) return false;

  const prefix =
    entry.kind === 'flash'
      ? `FLASH · ${entry.source}`
      : entry.kind === 'watchlist'
      ? `WATCHLIST (${entry.keyword || 'MATCH'}) · ${entry.source}`
      : `SURGE · ${entry.source}`;

  try {
    const notif = new Notification(prefix, {
      body: entry.title,
      tag: `live-wire-${entry.id}`,
      silent: false,
    });
    notif.onclick = () => {
      window.focus();
      onClickOpen?.(entry.id);
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}
