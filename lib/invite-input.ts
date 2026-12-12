/** Accepts a pasted invitation link OR a bare code (any case, stray spaces) and returns the normalised 24-character code, or null. */
export function parseInviteInput(raw: string): string | null {
  let t = raw.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t) || t.includes("code=")) { try { t = new URL(t.startsWith("http") ? t : "http://x/?" + t.replace(/^\?/, "")).searchParams.get("code") ?? ""; } catch { return null; } }
  t = t.toLowerCase().replace(/\s+/g, "");
  return /^[0-9a-f]{24}$/.test(t) ? t : null;
}
