type E = { message?: string; code?: string; error_code?: string; status?: number } | null | undefined;
const BAD_LOGIN = "The email or password is not correct. If you just signed up, open the confirmation link in your email first. You can also use “Forgot your password?”.";
/** Turns Supabase Auth errors into messages a first-time user can act on. */
export function authMessage(e: E): string {
  const code = e?.code ?? e?.error_code ?? "", msg = (e?.message ?? "").toLowerCase();
  if (code === "invalid_credentials" || msg.includes("invalid login")) return BAD_LOGIN;
  if (code === "email_not_confirmed" || msg.includes("not confirmed")) return BAD_LOGIN;   // same words: never reveals that the account exists
  if (code === "user_already_exists" || code === "email_exists" || msg.includes("already registered") || msg.includes("already been registered")) return "If this email can be used, we sent it a confirmation link. Check your inbox and spam folder.";
  if (code === "weak_password" || msg.includes("password should")) return "Choose a stronger password. Use at least 8 characters.";
  if (code.includes("rate_limit") || msg.includes("rate limit") || e?.status === 429) return "Too many attempts or emails in a short time. Wait a few minutes and try again. (Free Supabase projects can only send a few emails per hour; see the setup guide for turning off email confirmation while testing.)";
  if (code === "signup_disabled" || msg.includes("signups not allowed")) return "New sign-ups are turned off for this project (Supabase: Authentication > Sign In / Providers).";
  if (msg.includes("fetch failed") || msg.includes("failed to fetch") || msg.includes("network") || msg.includes("enotfound") || msg.includes("econnrefused")) return "Could not reach Supabase. Check NEXT_PUBLIC_SUPABASE_URL in .env.local and your internet connection, then restart the app.";
  if (msg.includes("invalid api key") || msg.includes("apikey")) return "Supabase rejected the API key. Check NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local (use the anon / publishable key).";
  return `Something went wrong${code ? ` (${code})` : ""}. Please try again.`;
}
export const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 254;
