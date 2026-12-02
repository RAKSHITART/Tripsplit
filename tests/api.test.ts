import { describe, it, expect, beforeAll } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import { Pool } from "pg";
// HTTP-level tests through PostgREST (the API layer Supabase exposes). Skipped, and reported as skipped, if PostgREST is not running.
const API = process.env.TRIPSPLIT_TEST_API, SECRET = process.env.TRIPSPLIT_TEST_JWT_SECRET ?? "", DB = process.env.TRIPSPLIT_TEST_DB;
if (!API || !DB) console.warn("[api tests] SKIPPED: PostgREST not running (see tests/db/run.sh)");
const d = API && DB ? describe : describe.skip;
const pool = new Pool({ connectionString: DB });
const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString("base64url");
function jwt(sub: string, secret = SECRET, exp = Math.floor(Date.now() / 1000) + 600) {
  const h = b64({ alg: "HS256", typ: "JWT" }), p = b64({ sub, role: "authenticated", exp });
  return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
}
async function api(token: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ } // eslint-disable-line @typescript-eslint/no-explicit-any
  return { status: res.status, json, range: res.headers.get("content-range") };
}
const REP = { Prefer: "return=representation" };
d("PRIVATE EXPENSES over HTTP (PostgREST): admin / member / pending / outsider / anon / forged tokens", () => {
  let A: string, B: string, C: string, P: string, X: string, T: string, pid: string;
  const tok = (u: string) => jwt(u);
  const mk = async (n: string) => { const id = randomUUID(); await pool.query("insert into auth.users(id,raw_user_meta_data) values($1,$2)", [id, JSON.stringify({ display_name: n })]); return id; };
  beforeAll(async () => {
    [A, B, C, P, X] = await Promise.all(["HA", "HB", "HC", "HP", "HX"].map(mk)) as [string, string, string, string, string];
    T = (await api(tok(A), "POST", "/rpc/create_trip", { p_name: "HTTP", p_dest: null, p_currency: "INR" })).json;
    const code = (await api(tok(A), "POST", "/rpc/get_invite_code", { p_trip: T })).json;
    for (const u of [B, C, P]) expect((await api(tok(u), "POST", "/rpc/request_join", { p_code: code })).json).toBe("pending");
    for (const u of [B, C]) expect((await api(tok(A), "POST", "/rpc/decide_member", { p_trip: T, p_user: u, p_approve: true })).status).toBeLessThan(300);
    const r = await api(tok(B), "POST", "/private_expenses", { trip_id: T, title: "SECRET-http", amount_minor: 4242, category: "food", notes: "SECRET-note" }, REP);
    expect(r.status).toBe(201); expect(r.json[0].owner_id).toBe(B); pid = r.json[0].id;
  });
  it("owner reads, edits and sees it via an embed", async () => {
    expect((await api(tok(B), "GET", "/private_expenses?select=id,title")).json).toEqual([{ id: pid, title: "SECRET-http" }]);
    const e = await api(tok(B), "PATCH", `/private_expenses?id=eq.${pid}`, { title: "SECRET-http2" }, REP);
    expect(e.json[0].title).toBe("SECRET-http2");
    expect((await api(tok(B), "GET", `/trips?select=id,private_expenses(id)&id=eq.${T}`)).json[0].private_expenses).toEqual([{ id: pid }]);
  });
  it("admin, other member, pending member, outsider: empty results everywhere (list, by id, filter, count, embed)", async () => {
    for (const u of [A, C, P, X]) {
      expect((await api(tok(u), "GET", "/private_expenses?select=*")).json).toEqual([]);
      expect((await api(tok(u), "GET", `/private_expenses?id=eq.${pid}&select=*`)).json).toEqual([]);
      expect((await api(tok(u), "GET", "/private_expenses?title=like.SECRET*&select=id")).json).toEqual([]);
      const c = await api(tok(u), "GET", "/private_expenses?select=id", undefined, { Prefer: "count=exact" });
      expect(c.range).toBe("*/0");
      const emb = await api(tok(u), "GET", `/trips?select=id,private_expenses(*)&id=eq.${T}`);
      expect(JSON.stringify(emb.json)).not.toMatch(/SECRET|4242/);
    }
  });
  it("admin and others cannot modify or delete it, or create rows in someone else's name", async () => {
    for (const u of [A, C, P, X]) {
      expect((await api(tok(u), "PATCH", `/private_expenses?id=eq.${pid}`, { title: "pwn" }, REP)).json ?? []).toEqual([]);
      expect((await api(tok(u), "DELETE", `/private_expenses?id=eq.${pid}`, undefined, REP)).json ?? []).toEqual([]);
      const f = await api(tok(u), "POST", "/private_expenses", { trip_id: T, owner_id: B, title: "forged", amount_minor: 1 }, REP);
      expect(f.status).toBeGreaterThanOrEqual(400);
    }
    expect((await api(tok(B), "PATCH", `/private_expenses?id=eq.${pid}`, { owner_id: A }, REP)).status).toBeGreaterThanOrEqual(400);   // cannot hand it to the admin either
    const row = (await pool.query("select owner_id, title from private_expenses where id=$1", [pid])).rows[0];
    expect(row).toEqual({ owner_id: B, title: "SECRET-http2" });
    expect((await pool.query("select count(*)::int c from private_expenses where title='forged'")).rows[0].c).toBe(0);
  });
  it("anonymous, forged-signature and expired tokens get nothing", async () => {
    expect((await api(null, "GET", "/private_expenses?select=*")).status).toBeGreaterThanOrEqual(401);
    expect((await api(jwt(B, "a-completely-different-secret-of-32-chars!!"), "GET", "/private_expenses?select=*")).status).toBe(401);   // knows B's id, not the key
    expect((await api(jwt(B, SECRET, Math.floor(Date.now() / 1000) - 60), "GET", "/private_expenses?select=*")).status).toBe(401);
  });
  it("shared endpoints never reveal it; shared balances ignore it", async () => {
    for (const u of [A, B, C]) {
      expect(JSON.stringify((await api(tok(u), "GET", "/shared_expenses?select=*")).json)).not.toMatch(/SECRET/);
      expect(JSON.stringify((await api(tok(u), "GET", "/audit_events?select=*")).json)).not.toMatch(/SECRET/);
    }
    const net = (await api(tok(A), "POST", "/rpc/trip_net", { t: T, include_pending: true })).json;
    expect(net).toEqual([]);                                                // no shared expenses -> nobody owes anything, despite B's 4242 private spend
  });
  it("owner can delete their own row", async () => {
    expect((await api(tok(B), "DELETE", `/private_expenses?id=eq.${pid}`, undefined, REP)).json).toHaveLength(1);
    expect((await api(tok(B), "GET", "/private_expenses?select=id")).json).toEqual([]);
  });
});

d("balances & UPI over HTTP (PostgREST)", () => {
  const tok = (u: string) => jwt(u);
  const mk = async (n: string) => { const id = randomUUID(); await pool.query("insert into auth.users(id,raw_user_meta_data) values($1,$2)", [id, JSON.stringify({ display_name: n })]); return id; };
  let A: string, B: string, P: string, T: string;
  beforeAll(async () => {
    [A, B, P] = await Promise.all(["QA", "QB", "QP"].map(mk)) as [string, string, string];
    T = (await api(tok(A), "POST", "/rpc/create_trip", { p_name: "Bal", p_dest: null, p_currency: "INR" })).json;
    const code = (await api(tok(A), "POST", "/rpc/get_invite_code", { p_trip: T })).json;
    for (const u of [B, P]) await api(tok(u), "POST", "/rpc/request_join", { p_code: code });
    await api(tok(A), "POST", "/rpc/decide_member", { p_trip: T, p_user: B, p_approve: true });
    await api(tok(A), "POST", "/rpc/add_shared_expense", { p_trip: T, p_title: "Dinner", p_amount: 1000, p_category: "food", p_method: "equal", p_payer: A, p_spent_at: null, p_notes: null, p_parts: [{ user_id: A }, { user_id: B }] });
  });
  it("members get balances; pending users get nothing", async () => {
    const r = (await api(tok(B), "POST", "/rpc/trip_balances", { p_trip: T })).json as { user_id: string; paid: number; share: number }[];
    expect(r.find(x => x.user_id === A)).toMatchObject({ paid: 1000, share: 500 }); expect(r.find(x => x.user_id === B)).toMatchObject({ paid: 0, share: 500 });
    expect((await api(tok(P), "POST", "/rpc/trip_balances", { p_trip: T })).json).toEqual([]);
    expect((await api(tok(P), "GET", "/settlements?select=*")).json).toEqual([]);
  });
  it("UPI IDs cannot be read directly over the API; only a debtor can ask for the creditor's", async () => {
    await api(tok(A), "PATCH", `/profiles?id=eq.${A}`, { upi_id: "alice@okhdfc" });
    for (const u of [A, B, P]) expect((await api(tok(u), "GET", "/profiles?select=upi_id")).status).toBeGreaterThanOrEqual(400);
    expect((await api(tok(B), "POST", "/rpc/payee_upi", { p_trip: T, p_user: A })).json).toBe("alice@okhdfc");
    expect((await api(tok(A), "POST", "/rpc/payee_upi", { p_trip: T, p_user: B })).status).toBeGreaterThanOrEqual(400);
    expect((await api(tok(P), "POST", "/rpc/payee_upi", { p_trip: T, p_user: A })).status).toBeGreaterThanOrEqual(400);
    await api(tok(B), "PATCH", `/profiles?id=eq.${A}`, { upi_id: "evil@upi" });
    expect((await pool.query("select upi_id from profiles where id=$1", [A])).rows[0].upi_id).toBe("alice@okhdfc");   // another member cannot overwrite it
  });
  it("payment lifecycle over HTTP: record -> pending -> payer cannot confirm own -> recipient confirms once", async () => {
    const s = (await api(tok(B), "POST", "/rpc/record_payment", { p_trip: T, p_to: A, p_amount: 500, p_key: "http-pay-00001", p_paid_on: null, p_method: "upi", p_note: null })).json;
    expect(typeof s).toBe("string");
    expect((await api(tok(B), "POST", "/rpc/confirm_settlement", { p_id: s, p_accept: true })).status).toBeGreaterThanOrEqual(400);
    expect((await api(tok(A), "POST", "/rpc/confirm_settlement", { p_id: s, p_accept: true })).status).toBeLessThan(300);
    expect((await api(tok(A), "POST", "/rpc/confirm_settlement", { p_id: s, p_accept: true })).status).toBeGreaterThanOrEqual(400);
    expect((await api(tok(A), "GET", `/settlements?id=eq.${s}&select=status`)).json).toEqual([{ status: "confirmed" }]);
  });
});

d("APP QUERY CONTRACT over HTTP: the exact PostgREST queries the pages run must succeed and return the right shape", () => {
  const tok = (u: string) => jwt(u);
  const mk = async (n: string) => { const id = randomUUID(); await pool.query("insert into auth.users(id,raw_user_meta_data) values($1,$2)", [id, JSON.stringify({ display_name: n })]); return id; };
  let A: string, B: string, P: string, T: string, E: string, S: string;
  const ok = async (u: string, path: string) => { const r = await api(tok(u), "GET", path); expect(r.status, `${path} -> ${JSON.stringify(r.json)}`).toBe(200); return r.json as any[]; }; // eslint-disable-line @typescript-eslint/no-explicit-any
  beforeAll(async () => {
    [A, B, P] = await Promise.all(["CA", "CB", "CP"].map(mk)) as [string, string, string];
    T = (await api(tok(A), "POST", "/rpc/create_trip", { p_name: "Contract", p_dest: "Hampi", p_currency: "INR" })).json;
    const code = (await api(tok(A), "POST", "/rpc/get_invite_code", { p_trip: T })).json;
    for (const u of [B, P]) await api(tok(u), "POST", "/rpc/request_join", { p_code: code });
    await api(tok(A), "POST", "/rpc/decide_member", { p_trip: T, p_user: B, p_approve: true });
    E = (await api(tok(A), "POST", "/rpc/add_shared_expense", { p_trip: T, p_title: "Dinner", p_amount: 1000, p_category: "food", p_method: "equal", p_payer: A, p_spent_at: null, p_notes: "n", p_parts: [{ user_id: A }, { user_id: B }] })).json;
    await api(tok(B), "POST", "/private_expenses", { trip_id: T, title: "mine", amount_minor: 5, category: "food" });
    S = (await api(tok(B), "POST", "/rpc/record_payment", { p_trip: T, p_to: A, p_amount: 100, p_key: "contract-key-1", p_paid_on: null, p_method: "upi", p_note: null })).json;
  });
  it("trips list (trip_members -> trips)", async () => {
    const r = await ok(B, `/trip_members?select=status,role,trip_id,trips(id,name,destination,currency)&user_id=eq.${B}&order=created_at.desc`);
    expect(r[0].trips).toMatchObject({ id: T, name: "Contract", currency: "INR" });
    const p = await ok(P, `/trip_members?select=status,role,trip_id,trips(id,name,destination,currency)&user_id=eq.${P}&order=created_at.desc`);
    expect(p[0]).toMatchObject({ status: "pending", trips: null });
  });
  it("trip page: members with names (admin sees pending; embed must not be ambiguous)", async () => {
    const r = await ok(A, `/trip_members?select=user_id,role,status,profiles!user_id(display_name)&trip_id=eq.${T}&status=in.(approved,pending)`);
    expect(r.map(x => x.profiles?.display_name).sort()).toEqual(["CA", "CB", "CP"]);
    const m = await ok(A, `/trip_members?select=user_id,profiles!user_id(display_name)&trip_id=eq.${T}&status=eq.approved`);
    expect(m.map(x => x.profiles?.display_name).sort()).toEqual(["CA", "CB"]);
    await ok(A, `/trip_members?select=status,role&trip_id=eq.${T}&user_id=eq.${A}`);
    await ok(B, `/trips?select=id,name,destination,description,currency&id=eq.${T}`);
  });
  it("shared expenses list, detail with splits, export shape", async () => {
    const l = await ok(B, `/shared_expenses?select=id,title,amount_minor,category,spent_at,split_method,payer:profiles!payer_id(display_name)&trip_id=eq.${T}&deleted_at=is.null&order=spent_at.desc&limit=200`);
    expect(l[0]).toMatchObject({ title: "Dinner", amount_minor: 1000, payer: { display_name: "CA" } });
    const d1 = await ok(B, `/shared_expenses?select=id,title,amount_minor,category,split_method,payer_id,spent_at,notes,created_at,created_by,deleted_at,payer:profiles!payer_id(display_name),shared_expense_splits(user_id,share_minor,profiles(display_name))&id=eq.${E}&trip_id=eq.${T}`);
    expect(d1[0].shared_expense_splits.map((s: { share_minor: number }) => s.share_minor)).toEqual([500, 500]);
    expect(d1[0].shared_expense_splits[0].profiles.display_name).toMatch(/^C[AB]$/);
    const ex = await ok(B, `/shared_expenses?select=spent_at,title,category,amount_minor,split_method,notes,payer:profiles!payer_id(display_name),shared_expense_splits(share_minor,profiles(display_name))&trip_id=eq.${T}&deleted_at=is.null&order=spent_at&limit=5000`);
    expect(ex[0]).toMatchObject({ title: "Dinner", payer: { display_name: "CA" } });
  });
  it("private list and detail (owner)", async () => {
    const r = await ok(B, `/private_expenses?select=id,title,amount_minor,category,spent_at,receipt_path&trip_id=eq.${T}&owner_id=eq.${B}&order=spent_at.desc&limit=2000`);
    expect(r).toHaveLength(1);
    expect(await ok(A, `/private_expenses?select=id&trip_id=eq.${T}&owner_id=eq.${B}`)).toEqual([]);
  });
  it("balances, payments, lock check, audit feed, profile lookup, RPCs", async () => {
    expect((await api(tok(B), "POST", "/rpc/trip_balances", { p_trip: T })).status).toBe(200);
    await ok(B, `/settlements?select=id,from_user,to_user,amount_minor,status,paid_on,method,note,created_at&trip_id=eq.${T}&order=created_at.desc&limit=100`);
    const c = await api(tok(B), "HEAD", `/settlements?select=id&trip_id=eq.${T}&status=in.(submitted,confirmed)&created_at=gte.2020-01-01T00:00:00Z`, undefined, { Prefer: "count=exact" });
    expect(c.status).toBeLessThan(300); expect(c.range).toMatch(/\/1$/);
    const au = await ok(A, `/audit_events?select=action,actor_id,entity_id,at,meta&trip_id=eq.${T}&order=at.desc&limit=8`);
    expect(au.map(x => x.action)).toContain("expense.created");
    await ok(A, `/profiles?select=id,display_name&id=in.(${A},${B})`);
    for (const [fn, body] of [["my_profile", {}], ["trip_net", { t: T, include_pending: true }], ["payee_upi", { p_trip: T, p_user: A }]] as const) expect((await api(tok(B), "POST", `/rpc/${fn}`, body)).status, fn).toBe(200);
    expect(S).toBeTruthy();
  });
  it("pending member and anonymous: every one of these returns nothing", async () => {
    for (const path of [`/shared_expenses?select=id,payer:profiles!payer_id(display_name)&trip_id=eq.${T}`, `/settlements?select=id&trip_id=eq.${T}`, `/audit_events?select=action&trip_id=eq.${T}`, `/trips?select=id&id=eq.${T}`, `/shared_expenses?select=title,payer:profiles!payer_id(display_name),shared_expense_splits(share_minor)&trip_id=eq.${T}&deleted_at=is.null`]) expect(await ok(P, path)).toEqual([]);
    expect((await api(null, "GET", `/shared_expenses?select=id&trip_id=eq.${T}`)).status).toBeGreaterThanOrEqual(401);
  });
});

d("TRIP CREATION + INVITATION API contract (PostgREST named-argument calls exactly as the app makes them)", () => {
  const tok = (u: string) => jwt(u);
  const mk = async (n: string) => { const id = randomUUID(); await pool.query("insert into auth.users(id,raw_user_meta_data) values($1,$2)", [id, JSON.stringify({ display_name: n })]); return id; };
  it("create_trip works with the 6 named arguments, with only 3, and for a user whose profile row is missing; is not ambiguous", async () => {
    const A = await mk("IA"); await pool.query("delete from profiles where id=$1", [A]);
    const r6 = await api(tok(A), "POST", "/rpc/create_trip", { p_name: "Six", p_dest: "Goa", p_currency: "INR", p_start: "2026-12-01", p_end: "2026-12-05", p_description: "d" }); expect(r6.status, JSON.stringify(r6.json)).toBe(200); expect(r6.json).toMatch(/^[0-9a-f-]{36}$/);
    const r3 = await api(tok(A), "POST", "/rpc/create_trip", { p_name: "Three", p_dest: null, p_currency: "USD" }); expect(r3.status, JSON.stringify(r3.json)).toBe(200);
    const bad = await api(tok(A), "POST", "/rpc/create_trip", { p_name: "", p_dest: null, p_currency: "INR" }); expect(bad.status).toBeGreaterThanOrEqual(400); expect(JSON.stringify(bad.json)).toMatch(/trip name/);
    expect((await api(null, "POST", "/rpc/create_trip", { p_name: "x", p_dest: null, p_currency: "INR" })).status).toBeGreaterThanOrEqual(401);
  });
  it("invitation lifecycle over the API: get_invite, invite_preview, request_join, regenerate_invite, revoke_invite, update_trip", async () => {
    const [A, B, X] = await Promise.all([mk("IA2"), mk("IB2"), mk("IX2")]); const t = (await api(tok(A), "POST", "/rpc/create_trip", { p_name: "Inv", p_dest: null, p_currency: "INR" })).json as string;
    const inv = (await api(tok(A), "POST", "/rpc/get_invite", { p_trip: t })).json as { code: string; active: boolean; expires_at: string }[]; expect(inv[0]).toMatchObject({ active: true }); expect(inv[0]!.code).toMatch(/^[0-9a-f]{24}$/);
    expect((await api(tok(B), "POST", "/rpc/get_invite", { p_trip: t })).status).toBeGreaterThanOrEqual(400);                            // non-admin
    expect((await api(tok(B), "GET", `/trips?select=invite_code&id=eq.${t}`)).status).toBeGreaterThanOrEqual(400);                        // the column is not readable
    expect((await api(tok(B), "POST", "/rpc/invite_preview", { p_code: inv[0]!.code })).json).toEqual([{ status: "valid", trip_name: "Inv", invited_by: "IA2" }]);
    expect((await api(tok(B), "POST", "/rpc/request_join", { p_code: inv[0]!.code })).json).toBe("pending");
    const fresh = (await api(tok(A), "POST", "/rpc/regenerate_invite", { p_trip: t, p_active: true })).json as string; expect(fresh).toMatch(/^[0-9a-f]{24}$/); expect(fresh).not.toBe(inv[0]!.code);
    expect((await api(tok(X), "POST", "/rpc/request_join", { p_code: inv[0]!.code })).json).toBe("invalid");
    expect((await api(tok(A), "POST", "/rpc/revoke_invite", { p_trip: t })).status).toBeLessThan(300); expect((await api(tok(X), "POST", "/rpc/request_join", { p_code: fresh })).json).toBe("revoked");
    expect((await api(tok(A), "POST", "/rpc/update_trip", { p_trip: t, p_name: "Renamed", p_dest: "Hampi", p_start: null, p_end: null, p_description: null })).status).toBeLessThan(300);
    expect((await api(tok(B), "POST", "/rpc/update_trip", { p_trip: t, p_name: "Hijack", p_dest: null, p_start: null, p_end: null, p_description: null })).status).toBeGreaterThanOrEqual(400);
    expect((await api(tok(X), "POST", "/rpc/ensure_profile", {})).status).toBeLessThan(300);
    expect((await pool.query("select name from trips where id=$1", [t])).rows[0].name).toBe("Renamed");
  });
});
