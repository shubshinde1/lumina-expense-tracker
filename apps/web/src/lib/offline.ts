/**
 * Legacy localStorage offline queue/cache has been retired in favor of `luminaDB` + `syncEngine`.
 * This module only exposes cleanup helpers so upgrading clients drop stale data safely.
 */
const LEGACY_KEYS = [
  "offline_mutations_queue",
  "cached_transactions",
  "cached_categories",
  "cached_payment_modes",
  "cached_summary",
];

export function clearLegacyOfflineCaches(): void {
  if (typeof window === "undefined") return;
  LEGACY_KEYS.forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch {}
  });
}
