import { describe, it, expect, beforeAll } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { computeSplits } from "../src/lib/splits";

const URL = process.env.TRIPSPLIT_TEST_DB;
if (!URL) console.warn("[db tests] SKIPPED: TRIPSPLIT_TEST_DB not set (see tests/db/run.sh)");
const d = URL ? describe : describe.skip;
const pool = new Pool({ connectionString: URL, max: 30 });
const su = (sql: string, p: unknown[] = []) => pool.query(sql, p);
/** Runs one statement as an authenticated user (or anon when uid=null) in its own transaction. */
async function as(uid: string | null, sql: string, p: unknown[] = []) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(uid ? "set local role authenticated" : "set local role anon");
    await c.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claims',$2,true)", [uid ?? "", uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
    const r = await c.query(sql, p);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
}
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) =>
  (await as(uid, `select ${fn}(${args.map((_, i) => "$" + (i + 1)).join(",")}) as r`, args)).rows[0].r;
const count = async (uid: string | null, sql: string, p: unknown[] = []) =>
  (await as(uid, `select count(*)::int c from (${sql}) q`, p)).rows[0].c as number;
async function mkUser(name: string, id: string = randomUUID()) {
  await su("insert into auth.users(id,raw_user_meta_data) values($1,$2)", [id, JSON.stringify({ display_name: name })]);
  await su("insert into profiles(id,display_name) values($1,$2) on conflict do nothing", [id, name]); // no-op once signup trigger exists
  return id;
}
const join = async (trip: string, uid: string) => {
  const code = (await su("select invite_code from trips where id=$1", [trip])).rows[0].invite_code;
  return rpc(uid, "request_join", [code]);
};
type Part = { userId: string; value?: number };
const parts = (...ids: string[]): Part[] => ids.map(userId => ({ userId }));
const mkExpense = (uid: string, trip: string, title: string, amt: number, payer: string, method: string, ps: Part[]) =>
  rpc(uid, "add_shared_expense", [trip, title, amt, "food", method, payer, null, null, JSON.stringify(ps.map(p => ({ user_id: p.userId, ...(p.value !== undefined ? { value: p.value } : {}) })))]);

d("privacy & membership (DB, real Postgres RLS)", () => {
  let A: string, B: string, M: string, P: string, X: string, T1: string, priv: string;
  beforeAll(async () => {
    [A, B, M, P, X] = (await Promise.all(["Admin", "Bee", "Mem", "Pending", "Outsider"].map(n => mkUser(n)))) as [string, string, string, string, string];
    T1 = await rpc(A, "create_trip", ["Goa", "Goa", "INR"]);
    await join(T1, B); await join(T1, M); await join(T1, P);
    await rpc(A, "decide_member", [T1, B, true]); await rpc(A, "decide_member", [T1, M, true]);
    await mkExpense(B, T1, "Dinner", 10000, B, "equal", parts(A, B, M));
    priv = (await as(B, "insert into private_expenses(trip_id,title,amount_minor,category,notes) values($1,'SECRET-title',4242,'secret-cat','SECRET-notes') returning id", [T1])).rows[0].id;
  });
  it("signup trigger creates a profile", async () => {
    const id = randomUUID();
    await su("insert into auth.users(id,raw_user_meta_data) values($1,'{\"display_name\":\"Zed\"}')", [id]);
    expect((await su("select display_name from profiles where id=$1", [id])).rows[0]?.display_name).toBe("Zed");
  });
  it("ADMIN cannot read/modify/delete a member's private expense (by table, by id, update, delete)", async () => {
    expect(await count(A, "select * from private_expenses")).toBe(0);
    expect(await count(A, "select * from private_expenses where id=$1", [priv])).toBe(0);
    expect((await as(A, "update private_expenses set title='pwn' where id=$1 returning id", [priv]).catch(() => ({ rows: [] }))).rows).toHaveLength(0);
    expect((await as(A, "delete from private_expenses where id=$1 returning id", [priv]).catch(() => ({ rows: [] }))).rows).toHaveLength(0);
    expect((await su("select title from private_expenses where id=$1", [priv])).rows[0].title).toBe("SECRET-title");
  });
  it("other member / pending / outsider / anon cannot see it either", async () => {
    for (const u of [M, P, X]) expect(await count(u, "select * from private_expenses")).toBe(0);
    expect(await as(null, "select count(*)::int c from private_expenses").then(r => r.rows[0].c, () => 0)).toBe(0);
  });
  it("owner-ID spoofing is rejected on insert and update; non-members cannot file private expenses", async () => {
    await expect(as(A, "insert into private_expenses(trip_id,owner_id,title,amount_minor) values($1,$2,'x',1)", [T1, B])).rejects.toThrow();
    await expect(as(B, "insert into private_expenses(trip_id,owner_id,title,amount_minor) values($1,$2,'x',1)", [T1, A])).rejects.toThrow();
    await expect(as(B, "update private_expenses set owner_id=$2 where id=$1", [priv, A])).rejects.toThrow();
    await expect(as(P, "insert into private_expenses(trip_id,title,amount_minor) values($1,'x',1)", [T1])).rejects.toThrow();
    await expect(as(X, "insert into private_expenses(trip_id,title,amount_minor) values($1,'x',1)", [T1])).rejects.toThrow();
  });
  it("owner can re-target a private expense only into a trip they belong to", async () => {
    const T9 = await rpc(X, "create_trip", ["Other", null, "INR"]);
    await expect(as(B, "update private_expenses set trip_id=$2 where id=$1", [priv, T9])).rejects.toThrow();
  });
  it("private data does not leak through audit/shared tables or functions", async () => {
    const all = (await as(A, "select (select coalesce(string_agg(a::text,'|'),'') from audit_events a)||(select coalesce(string_agg(s::text,'|'),'') from shared_expenses s)||(select coalesce(string_agg(n::text,'|'),'') from trip_net($1) n) t", [T1])).rows[0].t;
    expect(all).not.toMatch(/SECRET|4242/);
  });
  it("pending member and outsider read nothing from the trip", async () => {
    for (const u of [P, X]) {
      expect(await count(u, "select id from trips where id=$1", [T1])).toBe(0);
      expect(await count(u, "select * from shared_expenses")).toBe(0);
      expect(await count(u, "select * from shared_expense_splits")).toBe(0);
      expect(await count(u, "select * from settlements")).toBe(0);
      expect(await count(u, "select * from audit_events where trip_id=$1", [T1])).toBe(0);
      expect(await count(u, "select * from trip_net($1)", [T1])).toBe(0);
      await expect(mkExpense(u, T1, "x", 100, u, "equal", parts(u))).rejects.toThrow();
      await expect(rpc(u, "record_settlement", [T1, B, 1, "key-key-key1"])).rejects.toThrow();
    }
    expect(await count(P, "select * from trip_members where trip_id=$1", [T1])).toBe(1); // only own row
    expect(await count(X, "select * from trip_members where trip_id=$1", [T1])).toBe(0);
  });
  it("ordinary members cannot see pending requesters; admin can, including their name", async () => {
    expect(await count(B, "select * from trip_members where trip_id=$1 and user_id=$2", [T1, P])).toBe(0);
    expect(await count(A, "select * from trip_members where trip_id=$1 and user_id=$2", [T1, P])).toBe(1);
    expect(await count(A, "select id from profiles where id=$1", [P])).toBe(1);
    expect(await count(B, "select id from profiles where id=$1", [P])).toBe(0);
  });
  it("members cannot read the invite code or use admin functions", async () => {
    await expect(as(B, "select invite_code from trips where id=$1", [T1])).rejects.toThrow();
    await expect(rpc(B, "regenerate_invite", [T1])).rejects.toThrow(/admin/);
    await expect(rpc(B, "decide_member", [T1, P, true])).rejects.toThrow(/admin/);
    expect(await rpc(A, "get_invite_code", [T1])).toBeTruthy();
    await expect(rpc(B, "get_invite_code", [T1])).rejects.toThrow();
  });
  it("direct writes to protected tables never change data (role escalation, forged expense, forged audit/settlement)", async () => {
    await as(B, "update trip_members set role='admin' where user_id=$1 and trip_id=$2", [B, T1]).catch(() => {});
    expect((await su("select role from trip_members where user_id=$1 and trip_id=$2", [B, T1])).rows[0].role).toBe("member");
    await as(B, "update trips set invite_active=false, name='pwn' where id=$1", [T1]).catch(() => {});
    expect((await su("select name from trips where id=$1", [T1])).rows[0].name).toBe("Goa");
    await as(B, "insert into shared_expenses(trip_id,title,amount_minor,split_method,payer_id,created_by) values($1,'direct',1,'equal',$2,$2)", [T1, B]).catch(() => {});
    await as(B, "insert into audit_events(trip_id,actor_id,action,entity) values($1,$2,'forged','x')", [T1, B]).catch(() => {});
    await as(B, "insert into settlements(trip_id,from_user,to_user,amount_minor,idempotency_key,recorded_by) values($1,$2,$3,1,'forged-key-1',$2)", [T1, B, A]).catch(() => {});
    expect((await su("select (select count(*) from shared_expenses where title='direct')+(select count(*) from audit_events where action='forged')+(select count(*) from settlements where idempotency_key='forged-key-1') n")).rows[0].n).toBe("0");
  });
  it("admin cannot approve a user into the wrong trip, or act on another trip", async () => {
    const Q = await mkUser("Q"); const T3 = await rpc(X, "create_trip", ["Third", null, "INR"]);
    await join(T3, Q);
    await expect(rpc(A, "decide_member", [T1, Q, true])).rejects.toThrow();
    await expect(rpc(A, "decide_member", [T3, Q, true])).rejects.toThrow(/admin/);
    expect((await su("select status from trip_members where trip_id=$1 and user_id=$2", [T3, Q])).rows[0].status).toBe("pending");
    expect((await su("select count(*)::int c from trip_members where trip_id=$1 and user_id=$2", [T1, Q])).rows[0].c).toBe(0);
  });
  it("invalid/revoked invite codes fail generically; rejected users cannot re-request", async () => {
    const R = await mkUser("R"); await join(T1, R);
    await rpc(A, "decide_member", [T1, R, false]);
    expect(await join(T1, R)).toBe("rejected");                  // graceful: the admin decided, no new request is created
    expect((await su("select status from trip_members where trip_id=$1 and user_id=$2", [T1, R])).rows[0].status).toBe("rejected");
    expect(await rpc(R, "request_join", ["not-a-code"])).toBe("invalid");
    const code = await rpc(A, "regenerate_invite", [T1, false]);
    const S = await mkUser("S");
    expect(await rpc(S, "request_join", [code])).toBe("revoked");
    await rpc(A, "regenerate_invite", [T1, true]);
  });
  it("repeat join returns the real status, never a fake 'success'", async () => {
    const Z = await mkUser("Z"); expect(await join(T1, Z)).toBe("pending"); expect(await join(T1, Z)).toBe("pending");
    expect(await join(T1, B)).toBe("approved");
  });
  it("storage: private receipts are owner-only; shared receipts are members-only; odd paths don't break listing", async () => {
    const ins = (b: string, n: string) => su("insert into storage.objects(bucket_id,name) values($1,$2)", [b, n]);
    await ins("private-receipts", `${B}/r.png`); await ins("private-receipts", "not-a-uuid/z.png"); await ins("shared-receipts", `${T1}/r.png`);
    expect(await count(B, "select * from storage.objects where bucket_id='private-receipts' and name like $1", [`${B}/%`])).toBe(1);
    expect(await count(A, "select * from storage.objects where bucket_id='private-receipts'")).toBe(0);
    await expect(as(A, "insert into storage.objects(bucket_id,name) values('private-receipts',$1)", [`${B}/x.png`])).rejects.toThrow();
    await as(A, "insert into storage.objects(bucket_id,name) values('private-receipts',$1)", [`${A}/${randomUUID()}.png`]);
    for (const u of [A, B, M]) expect(await count(u, "select * from storage.objects where bucket_id='shared-receipts'")).toBe(1);
    for (const u of [P, X]) expect(await count(u, "select * from storage.objects where bucket_id='shared-receipts'")).toBe(0);
    await expect(as(P, "insert into storage.objects(bucket_id,name) values('shared-receipts',$1)", [`${T1}/p.png`])).rejects.toThrow();
  });
  it("anon cannot call RPCs or read tables", async () => {
    await expect(rpc(null, "create_trip", ["x", null, "INR"])).rejects.toThrow();
    expect(await as(null, "select count(*)::int c from shared_expenses").then(r => r.rows[0].c, () => 0)).toBe(0);
  });
  it("shared expense delete: creator/admin only; audited; non-member and other members rejected", async () => {
    const e = await mkExpense(B, T1, "Taxi", 3000, B, "equal", parts(B, M));
    await expect(rpc(M, "delete_shared_expense", [e])).rejects.toThrow();
    await expect(rpc(P, "delete_shared_expense", [e])).rejects.toThrow();
    await rpc(A, "delete_shared_expense", [e]);
    expect((await su("select count(*)::int c from audit_events where entity_id=$1 and action='expense.deleted'", [e])).rows[0].c).toBe(1);
    await expect(rpc(A, "delete_shared_expense", [e])).rejects.toThrow();
  });
  it("create_shared_expense rejects bad sums, non-member participants/payer", async () => {
    await expect(mkExpense(B, T1, "bad", 1000, B, "exact", [{ userId: B, value: 500 }, { userId: M, value: 400 }])).rejects.toThrow(/add up/);
    await expect(mkExpense(B, T1, "bad", 1000, B, "exact", [{ userId: B, value: 500 }, { userId: P, value: 500 }])).rejects.toThrow(/member/);
    await expect(mkExpense(B, T1, "bad", 1000, P, "exact", [{ userId: B, value: 1000 }])).rejects.toThrow(/member/);
  });
  it("leave/remove safeguards", async () => {
    await expect(rpc(M, "leave_trip", [T1])).rejects.toThrow(/balance/);           // M owes from Dinner
    const L = await mkUser("L"), L2 = await mkUser("L2");
    await join(T1, L); await join(T1, L2); await rpc(A, "decide_member", [T1, L, true]); await rpc(A, "decide_member", [T1, L2, true]);
    await rpc(L, "leave_trip", [T1]);
    expect(await count(L, "select * from shared_expenses where trip_id=$1", [T1])).toBe(0);
    await expect(rpc(B, "remove_member", [T1, L2])).rejects.toThrow(/admin/);
    await expect(rpc(A, "remove_member", [T1, A])).rejects.toThrow();
    await expect(rpc(A, "remove_member", [T1, M])).rejects.toThrow(/balance/);
    await rpc(A, "remove_member", [T1, L2]);
    expect(await count(L2, "select id from trips where id=$1", [T1])).toBe(0);
    const T4 = await rpc(X, "create_trip", ["Solo", null, "INR"]);
    await expect(rpc(X, "leave_trip", [T4])).rejects.toThrow(/last admin/);
  });
});

d("accounting & settlements (DB, hand-calculated)", () => {
  const id = (n: string) => `00000000-0000-0000-0000-0000000000${n}`;
  const [A, B, C, D, E] = ["a1", "b2", "c3", "d4", "e5"].map(id) as [string, string, string, string, string];
  let T: string;
  const net = async (pending = false) => Object.fromEntries((await as(A, "select user_id, net::text from trip_net($1,$2)", [T, pending])).rows.map(r => [r.user_id, Number(r.net)]));
  beforeAll(async () => {
    for (const [u, n] of [[A, "A"], [B, "B"], [C, "C"], [D, "D"], [E, "E"]] as const) await mkUser(n, u);
    T = await rpc(A, "create_trip", ["Acct", null, "INR"]);
    for (const u of [B, C, D]) { await join(T, u); await rpc(A, "decide_member", [T, u, true]); }
    await mkExpense(A, T, "Dinner", 100000, A, "equal", parts(A, B, C, D));
    await mkExpense(B, T, "Cab", 30000, B, "equal", parts(A, B, C));
    await mkExpense(C, T, "Hotel", 900000, C, "weight", [A, B, C, D].map((userId, i) => ({ userId, value: [2, 1, 1, 2][i] })));
    await mkExpense(D, T, "Tickets", 10001, D, "equal", parts(A, B)); // payer D not a participant; odd paisa -> A
  });
  it("net positions match hand calculation (paid - shares)", async () => {
    // Paid: A100000 B30000 C900000 D10001. Owed: A340001 B190000 C185000 D325000.
    expect(await net()).toEqual({ [A]: -240001, [B]: -160000, [C]: 715000, [D]: -314999 });
  });
  it("pending settlement is reserved but not applied; confirmation applies exactly once", async () => {
    const s = await rpc(B, "record_settlement", [T, C, 20000, "b-to-c-0001"]);
    expect(await net(false)).toEqual({ [A]: -240001, [B]: -160000, [C]: 715000, [D]: -314999 });
    expect(await net(true)).toEqual({ [A]: -240001, [B]: -140000, [C]: 695000, [D]: -314999 });
    await rpc(C, "confirm_settlement", [s, true]);
    await expect(rpc(C, "confirm_settlement", [s, true])).rejects.toThrow(/already/);
    expect(await net(false)).toEqual({ [A]: -240001, [B]: -140000, [C]: 695000, [D]: -314999 });
  });
  it("invalid settlement amounts/recipients are rejected", async () => {
    for (const amt of [0, -5, 140001]) await expect(rpc(B, "record_settlement", [T, C, amt, "bad-amount-" + amt])).rejects.toThrow();
    await expect(rpc(B, "record_settlement", [T, A, 100, "to-debtor-0001"])).rejects.toThrow();   // A owes money, is not owed
    await expect(rpc(B, "record_settlement", [T, B, 100, "to-self-0001"])).rejects.toThrow();
    await expect(rpc(E, "record_settlement", [T, C, 100, "outsider-0001"])).rejects.toThrow();
    await expect(rpc(B, "record_settlement", [T, C, 100, "short"])).rejects.toThrow();
  });
  it("CONCURRENT submissions with different keys cannot over-settle D's 314999 debt", async () => {
    const r = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => rpc(D, "record_settlement", [T, C, 200000, `race-key-0${i}`])));
    expect(r.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect((await su("select count(*)::int c from settlements where from_user=$1 and amount_minor=200000", [D])).rows[0].c).toBe(1);
  });
  it("REPEATED/CONCURRENT submissions with the same key record exactly once", async () => {
    const r = await Promise.allSettled(Array.from({ length: 8 }, () => rpc(D, "record_settlement", [T, C, 100000, "same-key-0001"])));
    const ok = r.filter((x): x is PromiseFulfilledResult<string> => x.status === "fulfilled");
    expect(ok.length).toBe(8); expect(new Set(ok.map(x => x.value)).size).toBe(1);
    expect((await su("select count(*)::int c from settlements where idempotency_key='same-key-0001'")).rows[0].c).toBe(1);
    expect(await net(true)).toEqual({ [A]: -240001, [B]: -140000, [C]: 395000, [D]: -14999 }); // 695000-300000 pending, -314999+300000
  });
  it("confirmation rules: payer cannot self-confirm; unrelated member cannot; recipient once even if concurrent; admin-payer cannot self-confirm", async () => {
    const s = (await su("select id from settlements where from_user=$1 and amount_minor=200000", [D])).rows[0].id;
    await expect(rpc(D, "confirm_settlement", [s, true])).rejects.toThrow();
    await expect(rpc(B, "confirm_settlement", [s, true])).rejects.toThrow();
    await expect(rpc(E, "confirm_settlement", [s, true])).rejects.toThrow();
    const r = await Promise.allSettled([rpc(C, "confirm_settlement", [s, true]), rpc(C, "confirm_settlement", [s, true]), rpc(A, "confirm_settlement", [s, true])]);
    expect(r.filter(x => x.status === "fulfilled")).toHaveLength(1);
    const sa = await rpc(A, "record_settlement", [T, C, 1000, "admin-pays-c1"]);   // A is trip admin AND the payer
    await expect(rpc(A, "confirm_settlement", [sa, true])).rejects.toThrow();
    await rpc(C, "confirm_settlement", [sa, true]);
  });
  it("audit trail records who submitted/confirmed", async () => {
    const r = await su("select action, count(*)::int c from audit_events where trip_id=$1 and entity='settlement' group by 1", [T]);
    const m = Object.fromEntries(r.rows.map(x => [x.action, x.c]));
    expect(m["settlement.submitted"]).toBeGreaterThanOrEqual(3); expect(m["settlement.confirmed"]).toBeGreaterThanOrEqual(3);
  });
});

d("app/DB contract (names and permissions used by app/actions.ts and the pages)", () => {
  it("every RPC the app calls exists with exactly the parameter names the app passes", async () => {
    const want: Record<string, string[]> = {
      create_trip: ["p_name", "p_dest", "p_currency", "p_start", "p_end", "p_description"], request_join: ["p_code"], update_trip: ["p_trip","p_name","p_dest","p_start","p_end","p_description"], get_invite: ["p_trip"], revoke_invite: ["p_trip"], invite_preview: ["p_code"], ensure_profile: [], decide_member: ["p_trip", "p_user", "p_approve"],
      remove_member: ["p_trip", "p_user"], delete_shared_expense: ["p_id"],
      record_payment: ["p_trip","p_to","p_amount","p_key","p_paid_on","p_method","p_note"], cancel_settlement: ["p_id"], confirm_settlement: ["p_id","p_accept"],
      trip_balances: ["p_trip"], payee_upi: ["p_trip","p_user"], trip_net: ["t","include_pending"],
      add_shared_expense: ["p_trip","p_title","p_amount","p_category","p_method","p_payer","p_spent_at","p_notes","p_parts"],
      edit_shared_expense: ["p_id","p_title","p_amount","p_category","p_method","p_payer","p_spent_at","p_notes","p_parts"], regenerate_invite: ["p_trip", "p_active"], get_invite_code: ["p_trip"], leave_trip: ["p_trip"],
    };
    for (const [fn, args] of Object.entries(want)) {
      const r = await su("select proargnames[1:pronargs] as proargnames from pg_proc where proname=$1 and pronamespace='public'::regnamespace", [fn]);
      expect(r.rows, fn).toHaveLength(1);
      expect([...(r.rows[0].proargnames ?? [])].sort(), fn).toEqual([...args].sort());
    }
  });
  it("page queries are permitted for a member/admin and the trip-page lookup reveals nothing to outsiders", async () => {
    const A = await mkUser("PA"), B = await mkUser("PB"), P = await mkUser("PP"), X = await mkUser("PX");
    const T = await rpc(A, "create_trip", ["Contract", "Hampi", "INR"]);
    await join(T, B); await join(T, P); await rpc(A, "decide_member", [T, B, true]);
    expect(await count(B, "select id,name,destination,description,currency from trips where id=$1", [T])).toBe(1);
    const list = (await as(A, "select tm.user_id, tm.role, tm.status, p.display_name from trip_members tm join profiles p on p.id=tm.user_id where tm.trip_id=$1 and tm.status in ('approved','pending')", [T])).rows;
    expect(list.map(r => r.display_name).sort()).toEqual(["PA", "PB", "PP"]);                 // admin sees the pending requester's name
    const forB = (await as(B, "select tm.user_id from trip_members tm join profiles p on p.id=tm.user_id where tm.trip_id=$1 and tm.status in ('approved','pending')", [T])).rows;
    expect(forB.map(r => r.user_id)).not.toContain(P);                                         // ordinary member does not see pending requesters
    expect(await count(X, "select status, role from trip_members where trip_id=$1 and user_id=$2", [T, X])).toBe(0); // outsider -> app returns notFound
    expect(await count(P, "select id from trips where id=$1", [T])).toBe(0);                  // pending -> app shows status only
    expect(await count(P, "select status from trip_members where trip_id=$1 and user_id=$2", [T, P])).toBe(1);
  });
});

d("shared expenses: server-side splits, edit/delete lock, rate limit", () => {
  const rng = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const j = (ps: Part[]) => JSON.stringify(ps.map(p => ({ user_id: p.userId, ...(p.value !== undefined ? { value: p.value } : {}) })));
  it("SQL compute_splits equals the TypeScript computeSplits on 300 random cases (equal/weight/percentage)", async () => {
    const r = rng(42);
    for (let k = 0; k < 300; k++) {
      const n = 1 + Math.floor(r() * 7), total = 1 + Math.floor(r() * 5_000_000);
      const ids = Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
      const method = (["equal", "weight", "percentage"] as const)[Math.floor(r() * 3)]!;
      let ps: Part[];
      if (method === "equal") ps = ids.map(userId => ({ userId }));
      else if (method === "weight") ps = ids.map(userId => ({ userId, value: 1 + Math.floor(r() * 20) }));
      else { let left = 10000; ps = ids.map((userId, i) => { const v = i === n - 1 ? left : Math.floor(r() * (left + 1)); left -= v; return { userId, value: v }; }); }
      const ts = computeSplits(total, method, ps);
      const sql = Object.fromEntries((await su("select uid, share_minor::text s from compute_splits($1,$2,$3)", [total, method, j(ps)])).rows.map(x => [x.uid, Number(x.s)]));
      expect(sql, `case ${k} ${method} total=${total}`).toEqual(ts);
      expect(Object.values(sql as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
  it("compute_splits rejects invalid input", async () => {
    const [u1, u2] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
    const bad = (t: number, m: string, ps: Part[]) => expect(su("select * from compute_splits($1,$2,$3)", [t, m, j(ps)])).rejects.toThrow();
    await bad(0, "equal", [{ userId: u1! }]); await bad(100, "bogus", [{ userId: u1! }]); await bad(100, "equal", []);
    await bad(100, "equal", [{ userId: u1! }, { userId: u1! }]);
    await bad(100, "exact", [{ userId: u1!, value: 60 }, { userId: u2!, value: 30 }]);
    await bad(100, "exact", [{ userId: u1!, value: 60 }, { userId: u2! }]);
    await bad(100, "percentage", [{ userId: u1!, value: 5000 }, { userId: u2!, value: 4000 }]);
    await bad(100, "weight", [{ userId: u1!, value: 0 }, { userId: u2!, value: 1 }]);
    await bad(100, "weight", [{ userId: u1!, value: 1001 }]);
    await expect(su("select * from compute_splits(100,'weight','[{\"user_id\":\"00000000-0000-4000-8000-000000000001\",\"value\":1.5}]')")).rejects.toThrow();
  });
  it("clients can no longer supply shares; old API is gone; compute is callable only when signed in", async () => {
    expect((await su("select count(*)::int c from pg_proc where proname='create_shared_expense'")).rows[0].c).toBe(0);
    await expect(as(null, "select * from compute_splits(100,'equal','[]')")).rejects.toThrow();
  });
  it("add/edit/delete: permissions, subset participation, payer outside the split, revisions, atomic failure, lock after payment", async () => {
    const [A, B, C, D, P] = (await Promise.all(["EA", "EB", "EC", "ED", "EP"].map(n => mkUser(n)))) as [string, string, string, string, string];
    const T = await rpc(A, "create_trip", ["Edit", null, "INR"]);
    for (const u of [B, C, D, P]) await join(T, u!);
    for (const u of [B, C, D]) await rpc(A, "decide_member", [T, u, true]);
    const net = async () => Object.fromEntries((await as(A, "select user_id, net::text from trip_net($1)", [T])).rows.map(r => [r.user_id, Number(r.net)]));
    const e1 = await mkExpense(B!, T, "Dinner", 100000, A!, "equal", parts(A!, B!, C!, D!));
    expect(await net()).toEqual({ [A!]: 75000, [B!]: -25000, [C!]: -25000, [D!]: -25000 });  // payer A credit 100000 - own share 25000
    const upd = (uid: string, id: string, amt: number, method: string, payer: string, ps: Part[]) =>
      rpc(uid, "edit_shared_expense", [id, "Dinner v2", amt, "food", method, payer, null, "fixed", j(ps)]);
    await expect(upd(C!, e1, 1000, "equal", A!, parts(A!, C!))).rejects.toThrow(/only the creator/);   // ordinary member, not creator
    await expect(upd(P!, e1, 1000, "equal", A!, parts(A!, C!))).rejects.toThrow();                      // pending
    await expect(upd(B!, e1, 1000, "exact", A!, [{ userId: A!, value: 400 }, { userId: C!, value: 400 }])).rejects.toThrow(/add up/);
    expect((await su("select amount_minor::int a from shared_expenses where id=$1", [e1])).rows[0].a).toBe(100000);   // failed edit changed nothing
    expect(await net()).toEqual({ [A!]: 75000, [B!]: -25000, [C!]: -25000, [D!]: -25000 });
    await upd(B!, e1, 90000, "exact", C!, [{ userId: A!, value: 10000 }, { userId: B!, value: 30000 }, { userId: D!, value: 50000 }]); // creator edits; payer C is outside the split
    expect(await net()).toEqual({ [A!]: -10000, [B!]: -30000, [C!]: 90000, [D!]: -50000 });
    await upd(A!, e1, 90000, "weight", C!, [{ userId: A!, value: 1 }, { userId: B!, value: 2 }]);       // admin may edit someone else's expense
    expect(await net()).toEqual({ [A!]: -30000, [B!]: -60000, [C!]: 90000 });
    expect((await su("select count(*)::int c from shared_expense_revisions where expense_id=$1 and action='edited'", [e1])).rows[0].c).toBe(2);
    expect((await su("select split_method m from shared_expenses where id=$1", [e1])).rows[0].m).toBe("weight");
    // payment recorded -> expense locked; later expenses stay editable
    const s = await rpc(B!, "record_settlement", [T, C!, 5000, "lock-test-0001"]);
    await expect(upd(B!, e1, 90000, "equal", C!, parts(A!, B!))).rejects.toThrow(/locked/);
    await expect(rpc(A!, "delete_shared_expense", [e1])).rejects.toThrow(/locked/);
    const e2 = await mkExpense(B!, T, "Snacks", 3000, B!, "equal", parts(A!, B!, C!));
    await upd(B!, e2, 3300, "equal", B!, parts(A!, B!, C!));
    await rpc(C!, "confirm_settlement", [s, true]);
    await expect(upd(B!, e1, 90000, "equal", C!, parts(A!, B!))).rejects.toThrow(/locked/);   // still locked once confirmed
    await rpc(B!, "delete_shared_expense", [e2]);
    expect((await su("select count(*)::int c from shared_expense_revisions where expense_id=$1 and action='deleted'", [e2])).rows[0].c).toBe(1);
  });
  it("RACE: an edit and a settlement on the same expense can never both succeed", async () => {
    for (let i = 0; i < 6; i++) {
      const [C, D] = (await Promise.all([mkUser("RC" + i), mkUser("RD" + i)])) as [string, string];
      const T = await rpc(C, "create_trip", ["Race" + i, null, "INR"]);
      await join(T, D!); await rpc(C, "decide_member", [T, D, true]);
      const e = await mkExpense(C!, T, "Hotel", 100000, C!, "equal", parts(C!, D!));
      const r = await Promise.allSettled([
        rpc(D!, "record_settlement", [T, C!, 50000, `race-edit-${i}-000`]),
        rpc(C!, "edit_shared_expense", [e, "Hotel", 20000, "food", "equal", C!, null, null, j(parts(C!, D!))]),
      ]);
      expect(r.filter(x => x.status === "fulfilled"), `iteration ${i}`).toHaveLength(1);
      const settled = (await su("select count(*)::int c from settlements where trip_id=$1", [T])).rows[0].c;
      const amt = (await su("select amount_minor::int a from shared_expenses where id=$1", [e])).rows[0].a;
      expect(settled === 1 ? amt === 100000 : amt === 20000).toBe(true);
    }
  });
  it("RATE LIMIT: 10 wrong invite codes per hour, then even a valid code is refused", async () => {
    const A = await mkUser("RL-A"), Y = await mkUser("RL-Y");
    const T = await rpc(A, "create_trip", ["RL", null, "INR"]);
    for (let i = 0; i < 10; i++) expect(await rpc(Y, "request_join", ["0".repeat(24)])).toBe("invalid");
    await expect(rpc(Y, "request_join", ["0".repeat(24)])).rejects.toThrow(/too many/);
    await expect(join(T, Y)).rejects.toThrow(/too many/);
    await expect(as(Y, "select * from join_failures")).rejects.toThrow();   // clients cannot read the counter table
  });
});

d("private expenses (DB): ownership, receipts, separation from shared money", () => {
  let A: string, B: string, C: string, P: string, X: string, T: string, pid: string;
  const insP = (uid: string, title = "SECRET-lunch", amt = 1234) =>
    as(uid, "insert into private_expenses(trip_id,title,amount_minor,category,notes) values($1,$2,$3,'food','SECRET-note') returning id", [T, title, amt]);
  beforeAll(async () => {
    [A, B, C, P, X] = (await Promise.all(["PvA", "PvB", "PvC", "PvP", "PvX"].map(n => mkUser(n)))) as [string, string, string, string, string];
    T = await rpc(A, "create_trip", ["Private", null, "INR"]);
    for (const u of [B, C, P]) await join(T, u);
    for (const u of [B, C]) await rpc(A, "decide_member", [T, u, true]);
    pid = (await insP(B)).rows[0].id;
  });
  it("owner can create, read, edit and delete their own private expense", async () => {
    expect(await count(B, "select * from private_expenses where id=$1", [pid])).toBe(1);
    const u = await as(B, "update private_expenses set title='SECRET-edited', amount_minor=999 where id=$1 returning title, amount_minor::int a", [pid]);
    expect(u.rows[0]).toEqual({ title: "SECRET-edited", a: 999 });
    const tmp = (await insP(B, "SECRET-tmp", 5)).rows[0].id;
    expect((await as(B, "delete from private_expenses where id=$1 returning id", [tmp])).rows).toHaveLength(1);
    expect(await count(B, "select * from private_expenses where id=$1", [tmp])).toBe(0);
  });
  it("owner input validation: non-positive amount, empty title, oversize notes are rejected", async () => {
    await expect(insP(B, "x", 0)).rejects.toThrow(); await expect(insP(B, "x", -5)).rejects.toThrow(); await expect(insP(B, "", 5)).rejects.toThrow();
    await expect(as(B, "insert into private_expenses(trip_id,title,amount_minor,notes) values($1,'x',5,$2)", [T, "n".repeat(2001)])).rejects.toThrow();
  });
  it("ADMIN, other member, pending member, outsider and anon: cannot read, infer, modify or delete it", async () => {
    for (const u of [A, C, P, X]) {
      expect(await count(u, "select * from private_expenses")).toBe(0);
      expect(await count(u, "select * from private_expenses where id=$1", [pid])).toBe(0);
      expect(await count(u, "select * from private_expenses where title like 'SECRET%' or notes like 'SECRET%' or amount_minor=999")).toBe(0);  // no filter oracle
      expect(await count(u, "select pe.id from trips t join private_expenses pe on pe.trip_id=t.id")).toBe(0);                                  // no join/embed path
      expect((await as(u, "update private_expenses set title='pwn' where id=$1 returning id", [pid]).catch(() => ({ rows: [] }))).rows).toHaveLength(0);
      expect((await as(u, "delete from private_expenses where id=$1 returning id", [pid]).catch(() => ({ rows: [] }))).rows).toHaveLength(0);
      await expect(as(u, "insert into private_expenses(trip_id,owner_id,title,amount_minor) values($1,$2,'forged',1)", [T, B])).rejects.toThrow();
    }
    expect(await as(null, "select count(*)::int c from private_expenses").then(r => r.rows[0].c, () => 0)).toBe(0);
    expect((await su("select title from private_expenses where id=$1", [pid])).rows[0].title).toBe("SECRET-edited");
  });
  it("private expenses never appear in shared tables, audit trail or notifications", async () => {
    const dump = (await su("select coalesce((select string_agg(a::text,'|') from audit_events a),'')||coalesce((select string_agg(s::text,'|') from shared_expenses s),'')||coalesce((select string_agg(r::text,'|') from shared_expense_revisions r),'') d")).rows[0].d;
    expect(dump).not.toMatch(/SECRET/);
  });
  it("SEPARATION: private expenses never change shared balances or settlement limits", async () => {
    await mkExpense(B, T, "Shared dinner", 9000, B, "equal", parts(A, B, C));
    const net = async () => Object.fromEntries((await as(A, "select user_id, net::text from trip_net($1,true)", [T])).rows.map(r => [r.user_id, Number(r.net)]));
    const before = await net();
    expect(before).toEqual({ [A]: -3000, [B]: 6000, [C]: -3000 });
    for (const u of [A, B, C]) await insP(u, "SECRET-big", 987654321);
    expect(await net()).toEqual(before);
    expect(await count(A, "select * from shared_expenses where title like 'SECRET%'")).toBe(0);
    await expect(rpc(C, "record_settlement", [T, B, 3001, "sep-over-0001"])).rejects.toThrow();          // limit is the SHARED debt only
    await rpc(C, "record_settlement", [T, B, 3000, "sep-exact-0001"]);
    expect(await net()).toEqual({ [A]: -3000, [B]: 3000, [C]: 0 });
  });
  it("receipt path must be inside the owner's own folder (forged / traversal paths cannot be stored)", async () => {
    const mk = (uid: string, path: string) => as(uid, "insert into private_expenses(trip_id,title,amount_minor,receipt_path) values($1,'r',1,$2)", [T, path]);
    await expect(mk(B, `${A}/x.png`)).rejects.toThrow(); await expect(mk(B, `${B}/../${A}/x.png`)).rejects.toThrow(); await expect(mk(B, "x.png")).rejects.toThrow();
    await mk(B, `${B}/ok.png`);
    await expect(as(B, "update private_expenses set receipt_path=$2 where id=$1", [pid, `${A}/x.png`])).rejects.toThrow();
  });
  it("private receipt files: only the owner can read, overwrite, rename or delete them", async () => {
    await su("insert into storage.objects(bucket_id,name) values('private-receipts',$1)", [`${B}/mine.png`]);
    for (const u of [A, C, P, X]) {
      expect(await count(u, "select * from storage.objects where name=$1", [`${B}/mine.png`])).toBe(0);
      expect((await as(u, "delete from storage.objects where bucket_id='private-receipts' and name=$1 returning id", [`${B}/mine.png`])).rows).toHaveLength(0);
      expect((await as(u, "update storage.objects set name=$2 where bucket_id='private-receipts' and name=$1 returning id", [`${B}/mine.png`, `${u}/stolen.png`])).rows).toHaveLength(0);
    }
    expect(await count(B, "select * from storage.objects where name=$1", [`${B}/mine.png`])).toBe(1);
    expect((await as(B, "delete from storage.objects where bucket_id='private-receipts' and name=$1 returning id", [`${B}/mine.png`])).rows).toHaveLength(1);
  });
  it("after leaving the trip an owner keeps access to (and can delete) their own rows but cannot add or edit", async () => {
    const L = await mkUser("PvL"); await join(T, L); await rpc(A, "decide_member", [T, L, true]);
    const id = (await insP(L, "SECRET-L", 77)).rows[0].id;
    await rpc(L, "leave_trip", [T]);                                   // private spending never blocks leaving; only shared balances do
    expect(await count(L, "select * from private_expenses where id=$1", [id])).toBe(1);
    await expect(insP(L)).rejects.toThrow();
    await expect(as(L, "update private_expenses set title='x' where id=$1", [id])).rejects.toThrow();
    expect((await as(L, "delete from private_expenses where id=$1 returning id", [id])).rows).toHaveLength(1);
  });
});

d("balances, payments and UPI (DB)", () => {
  const id = (n: string) => `00000000-0000-0000-0000-0000000000${n}`;
  const [A, B, C, D, R] = ["f1", "f2", "f3", "f4", "f5"].map(id) as [string, string, string, string, string];
  let T: string;
  const bal = async (uid = B, trip = T) => Object.fromEntries((await as(uid, "select user_id, member_status, paid::int, share::int, sent_confirmed::int sc, received_confirmed::int rc, sent_pending::int sp, received_pending::int rp from trip_balances($1)", [trip])).rows.map(r => [r.user_id, r]));
  const net = async (pending = false) => Object.fromEntries((await as(A, "select user_id, net::text from trip_net($1,$2)", [T, pending])).rows.map(r => [r.user_id, Number(r.net)]));
  beforeAll(async () => {
    for (const [u, n] of [[A, "BA"], [B, "BB"], [C, "BC"], [D, "BD"], [R, "BR"]] as const) await mkUser(n, u);
    T = await rpc(A, "create_trip", ["Balances", null, "INR"]);
    for (const u of [B, C, D, R]) { await join(T, u); await rpc(A, "decide_member", [T, u, true]); }
    await mkExpense(A, T, "Dinner", 100000, A, "equal", parts(A, B, C, D));
    await mkExpense(B, T, "Cab", 30000, B, "equal", parts(A, B, C));
    await mkExpense(C, T, "Hotel", 900000, C, "weight", [A, B, C, D].map((userId, i) => ({ userId, value: [2, 1, 1, 2][i] })));
    await mkExpense(D, T, "Tickets", 10001, D, "equal", parts(A, B));            // subset only; odd paisa goes to the smaller user id
  });
  it("per-member paid / share match the hand calculation; private spending is not included", async () => {
    await as(C, "insert into private_expenses(trip_id,title,amount_minor) values($1,'SECRET-x',77777777)", [T]);
    const b = await bal();
    expect([b[A].paid, b[A].share, b[B].paid, b[B].share, b[C].paid, b[C].share, b[D].paid, b[D].share])
      .toEqual([100000, 340001, 30000, 190000, 900000, 185000, 10001, 325000]);
    expect(await net()).toEqual({ [A]: -240001, [B]: -160000, [C]: 715000, [D]: -314999 });
  });
  it("only trip members can read balances (pending and outsiders get nothing)", async () => {
    const P = await mkUser("BP"); await join(T, P); const X = await mkUser("BX");
    for (const u of [P, X]) expect(await count(u, "select * from trip_balances($1)", [T])).toBe(0);
  });
  it("payments move balances only when CONFIRMED; pending is shown separately; cancelled/rejected change nothing", async () => {
    const s1 = await rpc(B, "record_payment", [T, C, 20000, "bal-pay-0001", null, "upi", "first part"]);
    let b = await bal(); expect([b[B].sp, b[C].rp, b[B].sc, b[C].rc]).toEqual([20000, 20000, 0, 0]);
    expect(await net(false)).toEqual({ [A]: -240001, [B]: -160000, [C]: 715000, [D]: -314999 });
    await rpc(C, "confirm_settlement", [s1, true]);
    b = await bal(); expect([b[B].sp, b[B].sc, b[C].rc]).toEqual([0, 20000, 20000]);
    expect(await net(false)).toEqual({ [A]: -240001, [B]: -140000, [C]: 695000, [D]: -314999 });
    const s2 = await rpc(B, "record_payment", [T, C, 5000, "bal-pay-0002", null, "cash", null]); await rpc(B, "cancel_settlement", [s2]);
    const s3 = await rpc(B, "record_payment", [T, C, 5000, "bal-pay-0003", null, "cash", null]); await rpc(C, "confirm_settlement", [s3, false]);
    expect(await net(true)).toEqual({ [A]: -240001, [B]: -140000, [C]: 695000, [D]: -314999 });
  });
  it("removed member still appears (status 'removed') with their history, and corrections work as adjusting expenses", async () => {
    await mkExpense(R, T, "Own coffee", 3000, R, "equal", parts(R));
    await rpc(A, "remove_member", [T, R]);
    expect(((await bal())[R] as { member_status: string; paid: number; share: number })).toMatchObject({ member_status: "removed", paid: 3000, share: 3000 });
    // refund correction: A's share was 300 too high -> adjusting expense paid by B, exact split A:300  => A -300, B +300
    const before = await net(); await mkExpense(B, T, "Refund adjustment", 300, B, "exact", [{ userId: A, value: 300 }]);
    const after = await net(); expect([after[A]! - before[A]!, after[B]! - before[B]!]).toEqual([-300, 300]);
    expect((Object.values(after) as number[]).reduce((x, y) => x + y, 0)).toBe(0);
  });
  it("record_payment validation: method, date, note, amount, recipient, membership; repeat key = same payment", async () => {
    const bad = (args: unknown[]) => expect(rpc(D, "record_payment", args)).rejects.toThrow();
    await bad([T, C, 100, "val-key-00001", null, "bitcoin", null]); await bad([T, C, 100, "val-key-00002", "2099-01-01", "upi", null]); await bad([T, C, 100, "val-key-00003", "1999-01-01", "upi", null]);
    await bad([T, C, 100, "val-key-00004", null, "upi", "n".repeat(201)]); await bad([T, C, 0, "val-key-00005", null, "upi", null]); await bad([T, C, 314999 + 1, "val-key-00006", null, "upi", null]);
    await bad([T, A, 100, "val-key-00007", null, "upi", null]);                       // A is also a debtor
    await expect(rpc(R, "record_payment", [T, C, 100, "val-key-00008", null, "upi", null])).rejects.toThrow();   // removed member
    const a = await rpc(D, "record_payment", [T, C, 1000, "val-key-same1", null, "upi", null]); const b2 = await rpc(D, "record_payment", [T, C, 1000, "val-key-same1", null, "upi", null]);
    expect(a).toBe(b2); expect((await su("select count(*)::int c from settlements where idempotency_key='val-key-same1'")).rows[0].c).toBe(1);
    await rpc(D, "cancel_settlement", [a]);
  });
  it("cancel: only the payer, only while pending; confirm and cancel can never both win (6 races)", async () => {
    for (let i = 0; i < 6; i++) {
      const s = await rpc(D, "record_payment", [T, C, 1000, `race-cc-000${i}`, null, "upi", null]);
      await expect(rpc(C, "cancel_settlement", [s])).rejects.toThrow(); await expect(rpc(A, "cancel_settlement", [s])).rejects.toThrow();
      const r = await Promise.allSettled([rpc(D, "cancel_settlement", [s]), rpc(C, "confirm_settlement", [s, true])]);
      expect(r.filter(x => x.status === "fulfilled"), `iteration ${i}`).toHaveLength(1);
      const st = (await su("select status from settlements where id=$1", [s])).rows[0].status;
      expect(["cancelled", "confirmed"]).toContain(st);
      await expect(rpc(D, "cancel_settlement", [s])).rejects.toThrow(/already/);
    }
  });
  it("payment status and the expense lock work together: pending/confirmed lock, cancelled/rejected release", async () => {
    const [LC, LD] = [await mkUser("LC"), await mkUser("LD")]; const TL = await rpc(LC, "create_trip", ["Lock", null, "INR"]);
    await join(TL, LD); await rpc(LC, "decide_member", [TL, LD, true]);
    const e = await mkExpense(LC, TL, "Hotel", 100000, LC, "equal", parts(LC, LD));
    const edit = () => rpc(LC, "edit_shared_expense", [e, "Hotel", 100000, "food", "equal", LC, null, null, JSON.stringify([{ user_id: LC }, { user_id: LD }])]);
    const p1 = await rpc(LD, "record_payment", [TL, LC, 1000, "lock-pay-00001", null, "upi", null]);
    await expect(edit()).rejects.toThrow(/locked/);
    await rpc(LD, "cancel_settlement", [p1]); await edit();                                  // cancelled -> editable again
    const p2 = await rpc(LD, "record_payment", [TL, LC, 1000, "lock-pay-00002", null, "upi", null]);
    await rpc(LC, "confirm_settlement", [p2, false]); await edit();                          // rejected -> editable again
    const p3 = await rpc(LD, "record_payment", [TL, LC, 1000, "lock-pay-00003", null, "upi", null]);
    await rpc(LC, "confirm_settlement", [p3, true]); await expect(edit()).rejects.toThrow(/locked/);   // confirmed -> stays locked
  });
  it("UPI IDs: private by default; only a debtor can fetch the creditor's; format validated; nobody can edit another's profile", async () => {
    await as(C, "update profiles set upi_id='cee@okhdfc' where id=$1", [C]);
    await expect(as(C, "update profiles set upi_id='not a upi id' where id=$1", [C])).rejects.toThrow();
    await expect(as(C, "update profiles set display_name='' where id=$1", [C])).rejects.toThrow();
    await as(A, "update profiles set upi_id='evil@upi' where id=$1", [C]).catch(() => {});
    expect((await su("select upi_id from profiles where id=$1", [C])).rows[0].upi_id).toBe("cee@okhdfc");
    for (const u of [A, B, C, D]) await expect(as(u, "select upi_id from profiles")).rejects.toThrow();    // no direct reads for anyone
    expect(await rpc(D, "payee_upi", [T, C])).toBe("cee@okhdfc");                                           // debtor -> creditor
    await expect(rpc(C, "payee_upi", [T, D])).rejects.toThrow();                                           // creditor asking for a debtor's
    await expect(rpc(A, "payee_upi", [T, B])).rejects.toThrow();                                           // B is not owed money
    const X = await mkUser("BX2"); await expect(rpc(X, "payee_upi", [T, C])).rejects.toThrow();            // outsider
    expect((await as(C, "select upi_id from my_profile()")).rows[0].upi_id).toBe("cee@okhdfc");
    await as(C, "update profiles set upi_id=null where id=$1", [C]); expect(await rpc(D, "payee_upi", [T, C])).toBeNull();   // missing ID -> null, not an error
    await as(C, "update profiles set upi_id='cee@okhdfc' where id=$1", [C]);
  });
  it("RACE: concurrent identical submissions create one payment; concurrent different keys cannot exceed the debt", async () => {
    const r = await Promise.allSettled(Array.from({ length: 8 }, () => rpc(D, "record_payment", [T, C, 50000, "dbl-click-0001", null, "upi", null])));
    const ok = r.filter((x): x is PromiseFulfilledResult<string> => x.status === "fulfilled"); expect(ok).toHaveLength(8); expect(new Set(ok.map(x => x.value)).size).toBe(1);
    const owed = -(await net(true))[D]!;
    const r2 = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => rpc(D, "record_payment", [T, C, owed, `dbl-diff-000${i}`, null, "upi", null])));
    expect(r2.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect((await net(true))[D]).toBe(0);
  });
});

d("expense inbox, reminders, review, shared receipts (DB)", () => {
  let A: string, B: string, C: string, P: string, X: string, T: string;
  const draft = (uid: string, title = "Auto ride", amt: number | null = 15000, extra = "") =>
    as(uid, `insert into expense_drafts(trip_id,title,amount_minor,category,intended${extra}) values($1,$2,$3,'transport','shared') returning id`, [T, title, amt]);
  const notes = async (uid: string) => (await as(uid, "select kind, title, body, read_at, dismissed_at from notifications where trip_id=$1 order by kind", [T])).rows as { kind: string; title: string; body: string; read_at: string | null; dismissed_at: string | null }[];
  beforeAll(async () => {
    [A, B, C, P, X] = (await Promise.all(["IA", "IB", "IC", "IP", "IX"].map(n => mkUser(n)))) as [string, string, string, string, string];
    T = await rpc(A, "create_trip", ["Inbox", null, "INR"]);
    for (const u of [B, C, P]) await join(T, u);
    for (const u of [B, C]) await rpc(A, "decide_member", [T, u, true]);
  });
  it("drafts are owner-only: admin, members, pending and outsiders cannot read, change or convert them", async () => {
    const id = (await draft(B, "SECRET-draft", 4321)).rows[0].id;
    for (const u of [A, C, P, X]) {
      expect(await count(u, "select * from expense_drafts")).toBe(0);
      expect((await as(u, "update expense_drafts set title='pwn' where id=$1 returning id", [id]).catch(() => ({ rows: [] }))).rows).toHaveLength(0);
      expect((await as(u, "delete from expense_drafts where id=$1 returning id", [id]).catch(() => ({ rows: [] }))).rows).toHaveLength(0);
      await expect(rpc(u, "convert_draft_private", [id, "x", 100, "food", "2026-10-24", null])).rejects.toThrow(/not found/);
      await expect(rpc(u, "convert_draft_shared", [id, "x", 100, "food", "equal", u, null, null, JSON.stringify([{ user_id: u }])])).rejects.toThrow(/not found/);
      await expect(as(u, "insert into expense_drafts(trip_id,owner_id,title) values($1,$2,'forged')", [T, B])).rejects.toThrow();
    }
    await expect(as(P, "insert into expense_drafts(trip_id,title) values($1,'x')", [T])).rejects.toThrow();     // not an approved member
    await expect(as(B, "update expense_drafts set owner_id=$2 where id=$1", [id, A])).rejects.toThrow();       // column not updatable
    await expect(as(B, "update expense_drafts set status='converted' where id=$1", [id])).rejects.toThrow();   // only conversion functions may do that
    expect((await su("select title, status from expense_drafts where id=$1", [id])).rows[0]).toEqual({ title: "SECRET-draft", status: "open" });
  });
  it("exact duplicate drafts are refused; a different amount or date is fine", async () => {
    await draft(B, "Chai", 5000);
    await expect(draft(B, "chai", 5000)).rejects.toThrow(/duplicate|unique/i);
    await draft(B, "Chai", 6000); await draft(C, "Chai", 5000);                // other owner: independent
    await as(B, "insert into expense_drafts(trip_id,title,amount_minor,spent_on) values($1,'Chai',5000,'2026-01-01')", [T]);
  });
  it("convert to PRIVATE: creates the owner's private expense once, closes the draft, never touches balances; duplicates need force", async () => {
    const id = (await draft(B, "Souvenir", 25000)).rows[0].id;
    const before = (await as(A, "select count(*)::int c from trip_net($1,true)", [T])).rows[0].c;
    const pid = await rpc(B, "convert_draft_private", [id, "Souvenir", 25000, "shopping", "2026-10-24", "n"]);
    expect((await as(B, "select title, amount_minor::int a from private_expenses where id=$1", [pid])).rows[0]).toEqual({ title: "Souvenir", a: 25000 });
    expect(await count(A, "select * from private_expenses where id=$1", [pid])).toBe(0);
    expect((await as(A, "select count(*)::int c from trip_net($1,true)", [T])).rows[0].c).toBe(before);
    await expect(rpc(B, "convert_draft_private", [id, "Souvenir", 25000, "shopping", "2026-10-24", null])).rejects.toThrow(/already handled/);
    const id2 = (await draft(B, "Souvenir 2", 25000)).rows[0].id;
    await expect(rpc(B, "convert_draft_private", [id2, "souvenir", 25000, "shopping", "2026-10-24", null])).rejects.toThrow(/duplicate/);
    await rpc(B, "convert_draft_private", [id2, "souvenir", 25000, "shopping", "2026-10-24", null, true]);
  });
  it("convert to SHARED: membership/participant rules enforced; exactly once; RACE of 6 parallel conversions creates one expense", async () => {
    const id = (await draft(B, "Taxi to station", 40000)).rows[0].id;
    const args = (payer: string, parts: string[]) => [id, "Taxi to station", 40000, "transport", "equal", payer, null, null, JSON.stringify(parts.map(u => ({ user_id: u })))];
    await expect(rpc(B, "convert_draft_shared", args(P, [B, P]))).rejects.toThrow(/member/);        // pending user as payer/participant
    await expect(rpc(B, "convert_draft_shared", args(B, [B, X]))).rejects.toThrow(/member/);
    expect((await su("select status from expense_drafts where id=$1", [id])).rows[0].status).toBe("open");   // failed attempts changed nothing
    const r = await Promise.allSettled(Array.from({ length: 6 }, () => rpc(B, "convert_draft_shared", args(B, [A, B, C]))));
    expect(r.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect((await su("select count(*)::int c from shared_expenses where title='Taxi to station' and trip_id=$1", [T])).rows[0].c).toBe(1);
    const d = (await su("select status, converted_kind from expense_drafts where id=$1", [id])).rows[0]; expect(d).toEqual({ status: "converted", converted_kind: "shared" });
  });
  it("REMINDERS: right people get the right reminders, no duplicates, read/dismiss stick until state changes, auto-clear, no private details", async () => {
    await as(B, "insert into private_expenses(trip_id,title,amount_minor,notes) values($1,'SECRET-private-thing',98765,'SECRET-n')", [T]);
    const unread = await rpc(A, "refresh_all_reminders"); await rpc(A, "refresh_all_reminders"); await rpc(A, "refresh_all_reminders");
    const a = await notes(A);
    expect(a.map(n => n.kind)).toEqual(["join_requests", "unsettled_balance"]);                     // admin: pending request P + balance from the taxi
    expect(unread).toBe(2); expect(a.find(n => n.kind === "join_requests")!.body).toMatch(/1 person is waiting/);
    await rpc(B, "refresh_all_reminders"); await rpc(C, "refresh_all_reminders"); await rpc(P, "refresh_all_reminders"); await rpc(X, "refresh_all_reminders");
    expect((await notes(B)).map(n => n.kind)).toEqual(["expense_review", "unsettled_balance"]);       // B has open drafts + is owed money; no admin reminder
    expect((await notes(C)).map(n => n.kind)).toEqual(["expense_review", "unsettled_balance"]); expect(await notes(P)).toEqual([]); expect(await notes(X)).toEqual([]);
    for (const u of [A, B, C]) expect(JSON.stringify(await notes(u))).not.toMatch(/SECRET|98765|987\.65/);   // nothing private leaks into reminders
    // read + dismiss persist across refreshes
    await as(A, "update notifications set read_at=now() where trip_id=$1 and kind='join_requests'", [T]);
    await as(A, "update notifications set dismissed_at=now() where trip_id=$1 and kind='unsettled_balance'", [T]);
    await rpc(A, "refresh_all_reminders"); const a2 = await notes(A);
    expect(a2.find(n => n.kind === "join_requests")!.read_at).not.toBeNull(); expect(a2.find(n => n.kind === "unsettled_balance")!.dismissed_at).not.toBeNull();
    expect(await rpc(A, "refresh_all_reminders")).toBe(0);
    // state changes -> reminder re-opens; resolved -> auto-cleared
    const P2 = await mkUser("IP2"); await join(T, P2); await rpc(A, "refresh_all_reminders");
    const re = (await notes(A)).find(n => n.kind === "join_requests")!; expect(re.read_at).toBeNull(); expect(re.body).toMatch(/2 people are waiting/);
    await rpc(A, "decide_member", [T, P, false]); await rpc(A, "decide_member", [T, P2, false]); await rpc(A, "refresh_all_reminders");
    expect((await notes(A)).map(n => n.kind)).not.toContain("join_requests");
  });
  it("payment reminders go to the RECIPIENT only and disappear once confirmed; others cannot read, edit or create notifications", async () => {
    const s = await rpc(C, "record_payment", [T, B, 1000, "inbox-pay-0001", null, "upi", null]);
    await rpc(B, "refresh_all_reminders"); await rpc(C, "refresh_all_reminders");
    expect((await notes(B)).map(n => n.kind)).toContain("payment_confirmation"); expect((await notes(C)).map(n => n.kind)).not.toContain("payment_confirmation");
    await rpc(B, "confirm_settlement", [s, true]); await rpc(B, "refresh_all_reminders");
    expect((await notes(B)).map(n => n.kind)).not.toContain("payment_confirmation");
    expect(await count(A, "select * from notifications where user_id=$1", [B])).toBe(0);
    expect((await as(A, "update notifications set read_at=now() where user_id=$1 returning id", [B])).rows).toHaveLength(0);
    await expect(as(B, "insert into notifications(user_id,trip_id,kind,title,body,link,state_hash) values($1,$2,'join_requests','x','y','/','1')", [B, T])).rejects.toThrow();
    await expect(as(B, "update notifications set title='pwn' where user_id=$1", [B])).rejects.toThrow();
    await expect(rpc(null, "refresh_all_reminders")).rejects.toThrow();
  });
  it("end-of-day review: members can complete their own (idempotent, date-bounded); nobody else can read it", async () => {
    await rpc(B, "complete_review", [T, "2026-10-24".replace(/.*/, new Date().toISOString().slice(0, 10))]); await rpc(B, "complete_review", [T, new Date().toISOString().slice(0, 10)]);
    expect((await su("select count(*)::int c from daily_reviews where user_id=$1", [B])).rows[0].c).toBe(1);
    expect(await count(A, "select * from daily_reviews")).toBe(0);
    await expect(rpc(P, "complete_review", [T, new Date().toISOString().slice(0, 10)])).rejects.toThrow(); await expect(rpc(B, "complete_review", [T, "2001-01-01"])).rejects.toThrow(/invalid/);
  });
  it("shared receipts: path constraint, who may attach, and storage policies (valid paths only; uploader/admin may replace or delete)", async () => {
    const e = await mkExpense(B, T, "Hotel", 90000, B, "equal", parts(A, B, C)); const f = `${T}/${randomUUID()}.jpg`;
    await expect(rpc(C, "set_expense_receipt", [e, f])).rejects.toThrow(/only the creator/);                     // ordinary member
    await expect(rpc(P, "set_expense_receipt", [e, f])).rejects.toThrow(); await expect(rpc(B, "set_expense_receipt", [e, `${A}/${randomUUID()}.jpg`])).rejects.toThrow(/invalid/);
    await expect(rpc(B, "set_expense_receipt", [e, `${T}/../x.jpg`])).rejects.toThrow(); await expect(rpc(B, "set_expense_receipt", [e, `${T}/${randomUUID()}.html`])).rejects.toThrow();
    await rpc(B, "set_expense_receipt", [e, f]); await rpc(A, "set_expense_receipt", [e, null]);                   // creator attaches, admin removes
    await expect(su("update shared_expenses set receipt_path=$2 where id=$1", [e, `${A}/x.jpg`])).rejects.toThrow();
    // storage
    const obj = `${T}/${randomUUID()}.png`; const ins = (u: string, name: string) => as(u, "insert into storage.objects(bucket_id,name) values('shared-receipts',$1)", [name]);
    await ins(B, obj);
    await expect(ins(B, `${T}/receipt.png`)).rejects.toThrow(); await expect(ins(B, `${T}/${randomUUID()}.html`)).rejects.toThrow();   // path/extension rules
    for (const u of [P, X]) { await expect(ins(u, `${T}/${randomUUID()}.png`)).rejects.toThrow(); expect(await count(u, "select * from storage.objects where name=$1", [obj])).toBe(0); }
    expect(await count(C, "select * from storage.objects where name=$1", [obj])).toBe(1);                            // other members can read
    expect((await as(C, "delete from storage.objects where name=$1 returning id", [obj])).rows).toHaveLength(0);     // but not delete or overwrite someone else's
    expect((await as(C, "update storage.objects set name=$2 where name=$1 returning id", [obj, `${T}/${randomUUID()}.png`])).rows).toHaveLength(0);
    expect((await as(A, "delete from storage.objects where name=$1 returning id", [obj])).rows).toHaveLength(1);     // admin may
    // private bucket: own uuid path only
    await expect(as(B, "insert into storage.objects(bucket_id,name) values('private-receipts',$1)", [`${B}/receipt.png`])).rejects.toThrow();
    await as(B, "insert into storage.objects(bucket_id,name) values('private-receipts',$1)", [`${B}/${randomUUID()}.webp`]);
  });
});

d("trip creation and invitations (migration 0007)", () => {
  const mkTrip = (uid: string, name = "Trip", extra: unknown[] = []) => rpc(uid, "create_trip", [name, "Goa", "INR", ...extra]);
  it("creates a trip with dates and description: creator is admin, invite code is generated (24 hex), expiry ~30 days, audit event written", async () => {
    const A = await mkUser("TA"); const t = await rpc(A, "create_trip", ["  Goa Weekend  ", " Goa ", "inr", "2026-12-01", "2026-12-05", "Beach and food"]);
    const tr = (await su("select name,destination,description,start_date::text sd,end_date::text ed,currency,invite_code,invite_active,invite_expires_at > now() + interval '29 days' as exp from trips where id=$1", [t])).rows[0];
    expect(tr).toMatchObject({ name: "Goa Weekend", destination: "Goa", description: "Beach and food", sd: "2026-12-01", ed: "2026-12-05", currency: "INR", invite_active: true, exp: true }); expect(tr.invite_code).toMatch(/^[0-9a-f]{24}$/);
    expect((await su("select role,status from trip_members where trip_id=$1 and user_id=$2", [t, A])).rows[0]).toEqual({ role: "admin", status: "approved" });
    expect((await su("select count(*)::int c from audit_events where trip_id=$1 and action='trip.created'", [t])).rows[0].c).toBe(1);
    const codes = new Set<string>(); for (let i = 0; i < 15; i++) codes.add((await su("select invite_code from trips where id=$1", [await mkTrip(A, "t" + i)])).rows[0].invite_code); expect(codes.size).toBe(15);   // unique each time
  });
  it("rejects bad input: empty name, bad currency, end before start, long text; and anonymous callers", async () => {
    const A = await mkUser("TB");
    for (const args of [["", "x", "INR"], ["   ", "x", "INR"], ["x".repeat(121), "x", "INR"], ["T", "x", "RUPEES"], ["T", "x", "INR", "2026-12-05", "2026-12-01"], ["T", "d".repeat(121), "INR"], ["T", "x", "INR", null, null, "d".repeat(2001)]]) await expect(rpc(A, "create_trip", args), JSON.stringify(args).slice(0, 40)).rejects.toThrow();
    await expect(rpc(null, "create_trip", ["T", "x", "INR"])).rejects.toThrow();
  });
  it("SELF-HEALS a user whose profile row is missing (signed up before the migrations ran)", async () => {
    const id = randomUUID(); await su("insert into auth.users(id,raw_user_meta_data) values($1,'{\"display_name\":\"Early Bird\"}')", [id]); await su("delete from profiles where id=$1", [id]);
    expect((await su("select count(*)::int c from profiles where id=$1", [id])).rows[0].c).toBe(0);
    const t = await mkTrip(id, "Healed"); expect(t).toMatch(/^[0-9a-f-]{36}$/);
    expect((await su("select display_name from profiles where id=$1", [id])).rows[0].display_name).toBe("Early Bird");
    await rpc(id, "ensure_profile"); await rpc(id, "ensure_profile");
  });
  it("daily limit: the 21st trip in a day is refused", async () => {
    const A = await mkUser("TC"); for (let i = 0; i < 20; i++) await mkTrip(A, "T" + i); await expect(mkTrip(A, "one too many")).rejects.toThrow(/too many trips/);
  });
  it("only the admin can view, regenerate or revoke the invitation; clients cannot read the code from the table", async () => {
    const [A, B, X] = await Promise.all([mkUser("TD"), mkUser("TE"), mkUser("TF")]); const t = await mkTrip(A);
    const code = (await as(A, "select code, active, expires_at is not null as has_exp from get_invite($1)", [t])).rows[0]; expect(code).toMatchObject({ active: true, has_exp: true }); expect(code.code).toMatch(/^[0-9a-f]{24}$/);
    await join(t, B); await rpc(A, "decide_member", [t, B, true]);
    for (const u of [B, X]) { await expect(rpc(u, "regenerate_invite", [t])).rejects.toThrow(/admin/); await expect(rpc(u, "revoke_invite", [t])).rejects.toThrow(/admin/); await expect(as(u, "select * from get_invite($1)", [t])).rejects.toThrow(/admin/); await expect(as(u, "select invite_code from trips where id=$1", [t])).rejects.toThrow(); }
    expect((await su("select invite_active from trips where id=$1", [t])).rows[0].invite_active).toBe(true);
  });
  it("invitation lifecycle: valid, regenerated (old code dies), revoked, re-enabled, expired; already-used and wrong codes handled gracefully", async () => {
    const [A, B, C, D] = await Promise.all([mkUser("TG"), mkUser("TH"), mkUser("TI"), mkUser("TJ")]); const t = await mkTrip(A, "Lifecycle");
    const get = async () => (await as(A, "select code from get_invite($1)", [t])).rows[0].code as string; const old = await get();
    expect((await as(B, "select * from invite_preview($1)", [old.toUpperCase() + " "])).rows[0]).toMatchObject({ status: "valid", trip_name: "Lifecycle" });   // case and spaces tolerated
    expect(await rpc(B, "request_join", [` ${old.toUpperCase()} `])).toBe("pending"); expect(await rpc(B, "request_join", [old])).toBe("pending");       // asking twice is fine
    await rpc(A, "decide_member", [t, B, true]); expect(await rpc(B, "request_join", [old])).toBe("approved");                                          // already a member
    const fresh = await rpc(A, "regenerate_invite", [t]); expect(fresh).not.toBe(old); expect(fresh).toMatch(/^[0-9a-f]{24}$/);
    expect((await as(C, "select * from invite_preview($1)", [old])).rows[0]).toEqual({ status: "unknown", trip_name: null, invited_by: null }); expect(await rpc(C, "request_join", [old])).toBe("invalid");
    expect((await as(C, "select * from invite_preview($1)", [fresh])).rows[0]).toMatchObject({ status: "valid", invited_by: "TG" });
    await rpc(A, "revoke_invite", [t]); expect((await as(C, "select status, trip_name from invite_preview($1)", [fresh])).rows[0]).toEqual({ status: "revoked", trip_name: "Lifecycle" }); expect(await rpc(C, "request_join", [fresh])).toBe("revoked");
    expect(await rpc(B, "request_join", [fresh])).toBe("approved");                                    // members still get their own status
    const again = await rpc(A, "regenerate_invite", [t, true]); expect(await rpc(C, "request_join", [again])).toBe("pending");
    await su("update trips set invite_expires_at = now() - interval '1 minute' where id=$1", [t]);
    expect((await as(D, "select status from invite_preview($1)", [again])).rows[0].status).toBe("expired"); expect(await rpc(D, "request_join", [again])).toBe("expired");
    expect(await rpc(C, "request_join", [again])).toBe("pending");                                      // existing request keeps its status
    expect(await as(A, "select get_invite_code($1) as c", [t]).then(r => r.rows[0].c)).toBeNull();     // an expired code is not offered for sharing
    const renewed = await rpc(A, "regenerate_invite", [t]); expect(await rpc(D, "request_join", [renewed])).toBe("pending");
    expect(await rpc(D, "request_join", ["x".repeat(24)])).toBe("invalid"); expect(await rpc(D, "request_join", [""])).toBe("invalid");
    expect(await count(D, "select id from trips where id=$1", [t])).toBe(0);                             // joining never reveals trip content before approval
  });
  it("wrong codes (preview and join together) are rate limited per user: 10 per hour", async () => {
    const [A, Y] = await Promise.all([mkUser("TK"), mkUser("TL")]); const t = await mkTrip(A);
    for (let i = 0; i < 5; i++) { expect((await as(Y, "select status from invite_preview($1)", ["a".repeat(24)])).rows[0].status).toBe("unknown"); expect(await rpc(Y, "request_join", ["b".repeat(24)])).toBe("invalid"); }
    await expect(as(Y, "select * from invite_preview($1)", ["c".repeat(24)])).rejects.toThrow(/too many/); await expect(rpc(Y, "request_join", [(await su("select invite_code from trips where id=$1", [t])).rows[0].invite_code])).rejects.toThrow(/too many/);
  });
  it("update_trip: admin only, validated, audited; members cannot edit trip details directly", async () => {
    const [A, B] = await Promise.all([mkUser("TM"), mkUser("TN")]); const t = await mkTrip(A, "Old name"); await join(t, B); await rpc(A, "decide_member", [t, B, true]);
    await rpc(A, "update_trip", [t, "New name", "Hampi", "2027-01-02", "2027-01-09", "Updated"]);
    expect((await su("select name,destination,description,start_date::text sd from trips where id=$1", [t])).rows[0]).toEqual({ name: "New name", destination: "Hampi", description: "Updated", sd: "2027-01-02" });
    await expect(rpc(B, "update_trip", [t, "Hijack", null, null, null, null])).rejects.toThrow(/admin/); await expect(rpc(A, "update_trip", [t, "", null, null, null, null])).rejects.toThrow(); await expect(rpc(A, "update_trip", [t, "x", null, "2027-02-02", "2027-01-01", null])).rejects.toThrow();
    await as(B, "update trips set name='pwn' where id=$1", [t]).catch(() => {}); expect((await su("select name from trips where id=$1", [t])).rows[0].name).toBe("New name");
    expect((await su("select count(*)::int c from audit_events where trip_id=$1 and action='trip.updated'", [t])).rows[0].c).toBe(1);
  });
});

d("OCR daily quota (migration 0008)", () => {
  it("allows 30 calls per user per day, keeps users separate, and cannot be read, reset or used anonymously", async () => {
    const [u, v] = [await mkUser("Quota"), await mkUser("Quota2")];
    const results = await Promise.all(Array.from({ length: 33 }, () => rpc(u, "use_ocr_quota")));
    expect(results.filter(Boolean)).toHaveLength(30);
    expect(await rpc(v, "use_ocr_quota")).toBe(true);
    await expect(as(u, "select * from ocr_usage")).rejects.toThrow(/permission denied/);
    await expect(as(u, "delete from ocr_usage")).rejects.toThrow(/permission denied/);
    await expect(rpc(null, "use_ocr_quota")).rejects.toThrow();
  });
});

d("two-step sign-in enforced in the database (migration 0009)", () => {
  const at = async (uid: string, aal: string, sql: string) => {
    const c = await pool.connect();
    try {
      await c.query("begin"); await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: uid, aal })]);
      return await c.query(sql);
    } finally { await c.query("rollback"); c.release(); }
  };
  it("refuses a password-only session of an enrolled user, for requests and files", async () => {
    const u = await mkUser("Mfa");
    const upload = `insert into storage.objects(bucket_id,name) values('private-receipts','${u}/${randomUUID()}.png')`;
    await at(u, "aal1", "select require_mfa()");
    await su("insert into auth.mfa_factors(user_id,status) values($1,'verified')", [u]);
    await expect(at(u, "aal1", "select require_mfa()")).rejects.toThrow(/second sign-in step/);
    await expect(at(u, "aal1", upload)).rejects.toThrow(/row-level security/);
    await at(u, "aal2", "select require_mfa()"); await at(u, "aal2", upload);
  });
});
