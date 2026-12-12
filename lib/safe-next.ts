/** Only ever redirect to a path on THIS site (blocks open-redirect tricks like //evil.com or https://evil.com or /\evil.com). */
export function safeNext(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.length > 500) return fallback;
  for (const ch of value) { const c = ch.charCodeAt(0); if (c < 32 || c === 127 || ch === "\\") return fallback; }
  try { if (new URL(value, "http://site.invalid").origin !== "http://site.invalid") return fallback; } catch { return fallback; }
  return value;
}
