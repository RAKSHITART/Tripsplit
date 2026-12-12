import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-next";
import { getAppUrl } from "@/lib/app-url";
/** Where the links in confirmation and password-reset emails land. Without this route those links can never sign anyone in. */
export async function GET(req: NextRequest) {
  const base = await getAppUrl(), q = req.nextUrl.searchParams;
  const go = (path: string, msg?: string) => NextResponse.redirect(new URL(path + (msg ? `${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(msg)}` : ""), base));
  const bad = "That link is invalid or has expired. If you already confirmed your email, just sign in. Otherwise request a new link.";
  if (q.get("error") || q.get("error_code")) return go("/login", bad);
  const code = q.get("code"), tokenHash = q.get("token_hash"), type = q.get("type");
  const next = safeNext(q.get("next"), type === "recovery" ? "/reset-password" : "/dashboard");
  const sb = await supabaseServer();
  let error: { message: string } | null = { message: "missing code" };
  try {
    if (code) ({ error } = await sb.auth.exchangeCodeForSession(code));
    else if (tokenHash && type) ({ error } = await sb.auth.verifyOtp({ type: type as EmailOtpType, token_hash: tokenHash }));
  } catch { /* fall through */ }
  if (error) return go("/login", bad);
  await sb.rpc("ensure_profile");
  return NextResponse.redirect(new URL(next, base));
}
