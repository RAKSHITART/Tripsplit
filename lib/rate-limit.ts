/** Best-effort in-memory limiter (per server instance). It slows scripts down but is NOT a substitute for Supabase's own auth rate limits or a CDN/WAF; serverless instances do not share memory. */
const hits = new Map<string, { n: number; reset: number }>();
export function allow(key: string, max = 15, windowMs = 60_000, now = Date.now()): boolean {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  const h = hits.get(key);
  if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return true; }
  h.n += 1; return h.n <= max;
}
export const _resetRateLimit = () => hits.clear();

/** Optional shared store (Upstash Redis REST). Returns null when it is not configured or cannot be reached. */
async function shared(commands: (string | number)[][]): Promise<{ result?: unknown }[] | null> {
  const url = process.env.RATE_LIMIT_REST_URL, token = process.env.RATE_LIMIT_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/pipeline`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(2000), headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(commands) });
    return res.ok ? (await res.json()) as { result?: unknown }[] : null;
  } catch { return null; }
}
/** Counts one attempt; false once over the limit. Uses the shared store if set up, otherwise (or if it fails) this server's memory. */
export async function hit(key: string, max: number, windowMs: number): Promise<boolean> {
  const out = await shared([["SET", `rl:${key}`, 0, "PX", windowMs, "NX"], ["INCR", `rl:${key}`]]);
  const n = out?.[1]?.result;
  return typeof n === "number" ? n <= max : allow(key, max, windowMs);
}
export async function forget(key: string): Promise<void> { hits.delete(key); await shared([["DEL", `rl:${key}`]]); }

/** The caller's IP as reported by OUR proxy, never by the visitor. X-Forwarded-For is a list: anything on the left can be typed by the
 *  client, and only the right-most entry is added by the proxy in front of us. On Vercel, x-real-ip is set (and overwritten) by Vercel.
 *  Without any proxy (a bare `npm start` on the internet) no header can be trusted; the per-email sign-in limit still applies there. */
export function clientIp(h: { get(name: string): string | null }): string {
  const real = process.env.VERCEL ? h.get("x-real-ip")?.trim() : undefined;
  return real || h.get("x-forwarded-for")?.split(",").pop()?.trim() || "local";
}
