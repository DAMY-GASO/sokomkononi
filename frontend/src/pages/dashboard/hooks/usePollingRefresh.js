// ============================================================
// usePollingRefresh.js
// Hook ndogo ya polling — inarun `fetcher` kila `intervalMs` wakati
// ukurasa uko active (document visible). Inasimama kama tab
// haiko active, ili kuokoa bandwidth/CPU.
// ============================================================

import { useEffect, useRef, useState, useCallback } from "react";

export function usePollingRefresh(fetcher, { intervalMs = 60000, enabled = true } = {}) {
  // null hadi refresh ya kwanza ikamilike (UI isionyeshe "Imesasishwa" mapema)
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const fetcherRef = useRef(fetcher);
  // ref (si state) — kubofya mara mbili haraka kusiruhusu request mbili
  const busyRef = useRef(false);
  const lastAtRef = useRef(0);

  // Keep fetcher ref up to date bila ku-trigger effect
  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  // `force: true` = kitufe cha Sasisha / tab kurudi: fetcher isiheshimu cache.
  // Polling ya kawaida inaita bila force (cache-first).
  const runRefresh = useCallback(async (force) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setIsRefreshing(true);
    setError(null);
    try {
      await fetcherRef.current({ force });
      const now = Date.now();
      lastAtRef.current = now;
      setLastRefreshedAt(now);
    } catch (err) {
      setError(err);
    } finally {
      busyRef.current = false;
      setIsRefreshing(false);
    }
  }, []);

  // Kitufe cha Sasisha: onClick inapitisha event, kwa hiyo tusiitumie kama arg.
  const refresh = useCallback(() => runRefresh(true), [runRefresh]);

  useEffect(() => {
    if (!enabled) return undefined;

    let cancelled = false;
    let timerId = null;

    const tick = async () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.hidden) {
        // Tab haiko active — ruka refresh, lakini endelea kupanga
        timerId = setTimeout(tick, intervalMs);
        return;
      }
      await runRefresh(false);
      if (!cancelled) {
        timerId = setTimeout(tick, intervalMs);
      }
    };

    // Refresh ya kwanza baada ya muda kidogo (epuka kugongana na boot loader)
    timerId = setTimeout(tick, 1500);

    // Tab ikirudi visible na data ni ya zamani kuliko intervalMs, refresh mara moja.
    const onVisible = () => {
      if (cancelled || document.hidden) return;
      if (Date.now() - lastAtRef.current >= intervalMs) runRefresh(true);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, intervalMs, runRefresh]);

  return { refresh, isRefreshing, lastRefreshedAt, error };
}

export default usePollingRefresh;