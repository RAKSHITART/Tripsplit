/** Content-Security-Policy for one request. Only scripts carrying this request's nonce (and what they load) may run. */
export function buildCsp(nonce: string, supabaseUrl: string, dev = false): string {
  let supabase = ""; try { supabase = ` ${new URL(supabaseUrl).origin}`; } catch { /* not configured */ }
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,   // React's development build needs eval; production does not get it
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src 'self'${supabase}`,
    "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
  ].join("; ");
}
