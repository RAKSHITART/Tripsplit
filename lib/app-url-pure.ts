/** Pure helper (unit-tested): the public address of the site, without a trailing slash. */
export function buildBaseUrl(o: { configured?: string | null; host?: string | null; proto?: string | null }): string | null {
  const c = o.configured?.trim();
  if (c) { try { const u = new URL(c); return u.origin + u.pathname.replace(/\/+$/, ""); } catch { /* fall through to the request host */ } }
  const host = o.host?.split(",")[0]?.trim();
  if (!host || /[\s/\\]/.test(host)) return null;
  const local = /^(localhost|127\.|\[::1\])/.test(host);
  const proto = (o.proto?.split(",")[0]?.trim() || (local ? "http" : "https")).toLowerCase();
  return proto === "http" || proto === "https" ? `${proto}://${host}` : null;
}
