// shortcut: per-process in-memory counter (no throttler in app); use a shared store if the API is scaled out.
// Keys come from req.ip, which assumes exactly ONE reverse-proxy hop (main.ts: trust proxy 1).
const PRUNE_AT = 1000;

export function createRateLimiter(limitPerMin: number) {
  const hits = new Map<string, { windowStart: number; count: number }>();
  return (key: string, now = Date.now()): boolean => {
    // Bounded memory: once the map grows, drop every key whose window already ended.
    if (hits.size >= PRUNE_AT) {
      for (const [k, h] of hits)
        if (now - h.windowStart >= 60_000) hits.delete(k);
    }
    const h = hits.get(key);
    if (!h || now - h.windowStart >= 60_000) {
      hits.set(key, { windowStart: now, count: 1 });
      return false;
    }
    return ++h.count > limitPerMin;
  };
}
