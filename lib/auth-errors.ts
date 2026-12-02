type E = { message?: string; code?: string; error_code?: string; status?: number } | null | undefined;
/** Turns Supabase Auth errors into messages a first-time user can act on. */
export function authMessage(e: E): string {
  const code = e?.code ?? e?.error_code ?? "", msg = (e?.message ?? "").toLowerCase();
  if (code === "invalid_credentials" || msg.includes("invalid login")) return "The email or password is not correct. Check them and try again, or use “Forgot your password?”.";
  if (code === "email_not_confirmed" || msg.includes("not confirmed")) return "Please confirm your email first. Open the message we sent (check spam too) and click the link, then sign in.";
  if (code === "user_already_exists" || code === "email_exists" || msg.includes("already registered") || msg.includes("already been registered")) return "An account with this email already exists. Try signing in instead.";
  if (code === "weak_password" || msg.includes("password should")) return "Choose a stronger password. Use at least 8 characters.";
  if (code.includes("rate_limit") || msg.includes("rate limit") || e?.status === 429) return "Too many attempts or emails in a short time. Wait a few minutes and try again. (Free Supabase projects can only send a few emails per hour; see the setup guide for turning off email confirmation while testing.)";
  if (code === "signup_disabled" || msg.includes("signups not allowed")) return "New sign-ups are turned off for this project (Supabase: Authentication > Sign In / Providers).";
  if (msg.includes("fetch failed") || msg.includes("failed to fetch") || msg.includes("network") || msg.includes("enotfound") || msg.includes("econnrefused")) return "Could not reach Supabase. Check NEXT_PUBLIC_SUPABASE_URL in .env.local and your internet connection, then restart the app.";
  if (msg.includes("invalid api key") || msg.includes("apikey")) return "Supabase rejected the API key. Check NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local (use the anon / publishable key).";
  return `Something went wrong${code ? ` (${code})` : ""}. ${e?.message ?? "Please try again."}`;
}
export const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 254;
