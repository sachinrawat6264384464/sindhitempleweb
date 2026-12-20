/**
 * Stage 17: Search & Autocomplete Cache with monotonic version invalidation.
 * Never caches admin routes; public search & autocomplete caches invalidate instantly
 * whenever reindexing, synonym updates, or sync mutations occur.
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  version: number;
}

const MAX_CACHE_ENTRIES = 400;

declare global {
  // eslint-disable-next-line no-var
  var __searchCacheStore: Map<string, CacheEntry<unknown>> | undefined;
  // eslint-disable-next-line no-var
  var __searchCacheVersion: number | undefined;
}

function getStore(): Map<string, CacheEntry<unknown>> {
  if (!globalThis.__searchCacheStore) {
    globalThis.__searchCacheStore = new Map();
  }
  return globalThis.__searchCacheStore;
}

export function getSearchCacheVersion(): number {
  if (typeof globalThis.__searchCacheVersion !== "number") {
    globalThis.__searchCacheVersion = 1;
  }
  return globalThis.__searchCacheVersion;
}

export function invalidateAllSearchCaches(): number {
  const next = getSearchCacheVersion() + 1;
  globalThis.__searchCacheVersion = next;
  getStore().clear();
  return next;
}

export function getCachedValue<T>(key: string): T | null {
  const store = getStore();
  const entry = store.get(key);
  if (!entry) return null;

  const now = Date.now();
  if (entry.version !== getSearchCacheVersion() || now >= entry.expiresAt) {
    store.delete(key);
    return null;
  }

  // Refresh LRU order
  store.delete(key);
  store.set(key, entry);
  return entry.value as T;
}

export function setCachedValue<T>(key: string, value: T, ttlMs: number): void {
  const store = getStore();
  if (store.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
    version: getSearchCacheVersion(),
  });
}
