/** Best-effort in-memory limiter (per server instance). It slows scripts down but is NOT a substitute for Supabase's own auth rate limits or a CDN/WAF; serverless instances do not share memory. */
const hits = new Map<string, { n: number; reset: number }>();
export function allow(key: string, max = 15, windowMs = 60_000, now = Date.now()): boolean {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  const h = hits.get(key);
  if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return true; }
  h.n += 1; return h.n <= max;
}
export const _resetRateLimit = () => hits.clear();
