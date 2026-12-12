import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";
import { mfaGuardedFetch } from "@/lib/mfa";
/** Anon-key client acting AS THE SIGNED-IN USER, so every query is subject to RLS. */
export async function supabaseServer() {
  const store = await cookies();
  const { url, key } = publicEnv();
  return createServerClient(url, key, {
    global: { fetch: mfaGuardedFetch(url) },
    cookies: {
      getAll: () => store.getAll(),
      setAll: list => { try { list.forEach(({ name, value, options }) => store.set(name, value, { ...options, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" })); } catch { /* called from a Server Component; proxy refreshes the session */ } },
    },
  });
}
export async function requireUser() {
  const sb = await supabaseServer();
  try { const { data: { user } } = await sb.auth.getUser(); return { sb, user }; }
  catch { return { sb, user: null }; }   // Supabase unreachable: behave as signed-out instead of crashing
}
