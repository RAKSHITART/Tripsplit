/** Two-step sign-in helpers. A user "needs the second step" when they have a verified authenticator app but this session only used the password. */
export type WithFactors = { factors?: { id: string; status: string; factor_type: string }[] } | null | undefined;
export const totpFactor = (user: WithFactors) => user?.factors?.find(f => f.status === "verified" && f.factor_type === "totp");

export function jwtClaims(token: string | null | undefined): { sub?: string; aal?: string } | null {
  try { return JSON.parse(atob(token!.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { sub?: string; aal?: string }; }
  catch { return null; }
}

/** fetch for the server's Supabase client: refuses every data and file request from a session that still owes the second step.
 *  This covers all pages, actions and routes in one place. It does NOT stop someone calling Supabase directly (that needs database policies). */
export function mfaGuardedFetch(supabaseUrl: string, inner: typeof fetch = fetch): typeof fetch {
  const checked = new Map<string, Promise<boolean>>();
  const owesSecondStep = async (auth: string, apikey: string) => {
    const res = await inner(`${supabaseUrl.replace(/\/+$/, "")}/auth/v1/user`, { headers: { authorization: auth, apikey }, cache: "no-store" });
    return !res.ok || !!totpFactor(await res.json() as WithFactors);   // cannot tell => refuse
  };
  return async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (/\/(rest|storage)\/v1\//.test(url)) {
      const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      const auth = h.get("authorization") ?? "", claims = jwtClaims(auth.replace(/^Bearer /i, ""));
      if (claims?.sub && claims.aal !== "aal2") {
        if (!checked.has(auth)) checked.set(auth, owesSecondStep(auth, h.get("apikey") ?? "").catch(() => true));
        if (await checked.get(auth)) return new Response(JSON.stringify({ message: "second sign-in step required", statusCode: "403" }), { status: 403, headers: { "content-type": "application/json" } });
      }
    }
    return inner(input, init);
  };
}
