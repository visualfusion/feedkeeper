import { setOfflineAccount } from "./offlineAccount.ts";
import { updateBadge } from "./badge.ts";
import { clearQueue } from "./offlineQueue.ts";
import { cancelSync } from "./offlineSync.ts";
import { API_CACHE, OFFLINE_CACHE } from "./offlineStore.ts";

/** Register the service worker in production builds so the app starts without a connection. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        // Files loaded before the worker took over are not cached yet; hand them over.
        const urls = performance
          .getEntriesByType("resource")
          .map((entry) => new URL(entry.name))
          .filter((url) => url.origin === window.location.origin && url.pathname.startsWith("/assets/"))
          .map((url) => url.pathname);
        registration.active?.postMessage({ type: "cache-urls", urls });
      })
      .catch(() => undefined);
  });
}

const ACCOUNT_STORAGE_PREFIXES = ["fk_offline_queue-", "fk_saved_synced_at-", "feedkeeper_filter_"];
const ACCOUNT_STORAGE_KEYS = ["fk_offline_queue", "fk_saved_synced_at", "feedkeeper_expanded_folders"];

function clearAccountStorage(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) keys.push(key);
    }
    for (const key of keys) {
      if (ACCOUNT_STORAGE_KEYS.includes(key) || ACCOUNT_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
}

/** Forget cached articles, account data and unsent changes, e.g. on logout from a shared device. */
export async function clearOfflineData(): Promise<void> {
  cancelSync();
  clearQueue();
  updateBadge(0);
  setOfflineAccount(null);
  clearAccountStorage();
  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      registration?.active?.postMessage({ type: "clear-private-cache" });
    } catch {
      // Ignore if no service worker is registered.
    }
  }
  if (!("caches" in window)) return;
  const names = await caches.keys();
  await Promise.all(names.filter(name => name === API_CACHE || name === OFFLINE_CACHE || name.startsWith(`${OFFLINE_CACHE}-`)).map(name => caches.delete(name)));
}
