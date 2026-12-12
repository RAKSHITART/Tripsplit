import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";
import { safeNext } from "@/lib/safe-next";
import { shouldForceHttps } from "@/lib/https";
import { buildCsp } from "@/lib/csp";
import { jwtClaims, totpFactor } from "@/lib/mfa";
/** Pages anyone may open. Everything else needs a signed-in user. (Authorization itself is enforced by the database, not here.) */
const PUBLIC_EXACT = new Set(["/", "/login", "/signup", "/forgot-password", "/privacy", "/terms", "/contact", "/robots.txt", "/sitemap.xml", "/manifest.webmanifest"]);
const isPublic = (p: string) => PUBLIC_EXACT.has(p) || p.startsWith("/auth/") || p === "/reset-password" || /^\/(icon|apple-icon|opengraph-image|twitter-image)/.test(p);
/** Only these sections need a signed-in user; any other unknown address falls through to the normal 404 page. */
const PROTECTED = ["/dashboard", "/trips", "/inbox", "/reminders", "/settings", "/join"];
const isProtected = (p: string) => PROTECTED.some(x => p === x || p.startsWith(x + "/"));
const isAuthPage = (p: string) => p === "/login" || p === "/signup" || p === "/forgot-password";
export async function proxy(req: NextRequest) {
  // Force HTTPS in production (behind a proxy/CDN the original protocol arrives in x-forwarded-proto).
  if (shouldForceHttps({ nodeEnv: process.env.NODE_ENV, proto: req.headers.get("x-forwarded-proto"), host: req.headers.get("x-forwarded-host") ?? req.headers.get("host"), allowHttp: process.env.ALLOW_HTTP })) { const u = req.nextUrl.clone(); u.protocol = "https:"; u.port = ""; u.host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? u.host).split(",")[0]!.trim(); return NextResponse.redirect(u, 308); }
  const path = req.nextUrl.pathname;
  const { url, key } = publicEnv();
  // A fresh nonce per request. Next.js reads it from the REQUEST header and puts it on its own <script> tags.
  const csp = buildCsp(btoa(crypto.randomUUID()), url, process.env.NODE_ENV === "development");
  const pass = () => { const h = new Headers(req.headers); h.set("content-security-policy", csp); const r = NextResponse.next({ request: { headers: h } }); r.headers.set("content-security-policy", csp); return r; };
  let res = pass();
  const sb = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: list => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = pass();
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, { ...options, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" }));
      },
    },
  });
  let user = null;
  try { user = (await sb.auth.getUser()).data.user; } catch { /* Supabase unreachable: treat as signed out */ }
  if (!user && isProtected(path) && !isPublic(path)) { const to = req.nextUrl.clone(); to.pathname = "/login"; to.search = ""; to.searchParams.set("next", path + req.nextUrl.search); const r = NextResponse.redirect(to); const want = safeNext(path + req.nextUrl.search, ""); if (want && want !== "/dashboard") r.cookies.set("ts_next", want, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 3600, path: "/" }); return r; }
  // Two-step sign-in: a password-only session of an enrolled user goes to the code page. (Data access is also blocked in lib/supabase/server.ts.)
  if (user && totpFactor(user) && (isProtected(path) || isAuthPage(path) || path === "/" || path === "/reset-password")) {
    if (jwtClaims((await sb.auth.getSession()).data.session?.access_token)?.aal !== "aal2") {
      const to = req.nextUrl.clone(); to.pathname = "/login/mfa"; to.search = ""; if (path !== "/" && !isAuthPage(path)) to.searchParams.set("next", path + req.nextUrl.search);
      const r = NextResponse.redirect(to, 303); res.cookies.getAll().forEach(c => r.cookies.set(c)); return r;
    }
  }
  if (user && (isAuthPage(path) || path === "/")) { const to = req.nextUrl.clone(); to.pathname = safeNext(req.nextUrl.searchParams.get("next")); to.search = ""; const n = safeNext(req.nextUrl.searchParams.get("next")); if (n.includes("?")) { const [pp, qs] = n.split("?"); to.pathname = pp!; to.search = "?" + qs; } return NextResponse.redirect(to); }
  return res;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|webmanifest)$).*)"] };
