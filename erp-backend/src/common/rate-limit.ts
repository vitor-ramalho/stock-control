// shortcut: per-process in-memory counter (no throttler in app); use a shared store if the API is scaled out.
export function createRateLimiter(limitPerMin: number) {
  const hits = new Map<string, { windowStart: number; count: number }>();
  return (key: string, now = Date.now()): boolean => {
    const h = hits.get(key);
    if (!h || now - h.windowStart >= 60_000) {
      hits.set(key, { windowStart: now, count: 1 });
      return false;
    }
    return ++h.count > limitPerMin;
  };
}
