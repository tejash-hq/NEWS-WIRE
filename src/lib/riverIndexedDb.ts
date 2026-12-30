import { NewsItem } from '../types';
import { isMockNewsItem } from '../data/mockNewsRiver';
import { isValidEditorialNewsItem } from './storyIntelligence';
import { classifyStoryCategory } from './categoryClassifier';

const DB_NAME = 'live_wire_idb_v1';
const DB_VERSION = 1;
const STORE_NAME = 'river_cache';
const KEY = 'latest_river';
const MAX_IDB_ITEMS = 2500;

function openRiverDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        } catch {
          // ignore upgrade errors
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadRiverFromIndexedDb(): Promise<NewsItem[]> {
  try {
    const db = await openRiverDb();
    if (!db) return [];
    const raw = await new Promise<unknown>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => resolve(getReq.result);
        getReq.onerror = () => resolve(null);
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });

    if (!Array.isArray(raw) || raw.length === 0) return [];

    return raw
      .filter(
        (it): it is NewsItem =>
          Boolean(it) &&
          typeof it.id === 'string' &&
          !isMockNewsItem(it.id) &&
          typeof it.title === 'string' &&
          typeof it.publishedAt === 'string' &&
          isValidEditorialNewsItem(it)
      )
      .slice(0, MAX_IDB_ITEMS)
      .map((it) => {
        const classified = classifyStoryCategory({
          title: it.title,
          summary: it.summary,
          defaultCat: it.category,
          source: it.source,
          subCategory: it.subCategory,
          location: it.location,
          isLockedFeed: !it.isGoogleNews,
        });
        return {
          ...it,
          category: classified.category,
          subCategory: classified.subCategory ?? it.subCategory,
        };
      });
  } catch {
    return [];
  }
}

export async function saveRiverToIndexedDb(items: NewsItem[]): Promise<void> {
  try {
    const realItems = items.filter((it) => !isMockNewsItem(it.id));
    if (realItems.length === 0) return;

    const compact: NewsItem[] = realItems.slice(0, MAX_IDB_ITEMS).map((it) => ({
      ...it,
      imageUrl: it.imageUrl?.startsWith('data:image/svg+xml') ? undefined : it.imageUrl,
      fullContent: (it.fullContent || it.summary || '').slice(0, 1200),
      clusteredSources: undefined,
      matchedWatchlist: undefined,
      _searchText: undefined,
    }));

    const db = await openRiverDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(compact, KEY);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  } catch {
    // Safe no-op in incognito/restricted environments
  }
}
