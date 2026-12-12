import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHmac } from "node:crypto";
import { Pool } from "pg";
import { Browser, PNG, BASE } from "./driver";
const pool = new Pool({ connectionString: process.env.TRIPSPLIT_E2E_DB ?? "postgres://postgres:pw@localhost:5432/tripsplit_e2e" });
const run = Math.random().toString(36).slice(2, 7), PW = "demo-password-123";
let ip = 0;
/** Each browser gets its own address so these tests do not use up each other's per-IP allowance. */
const browser = () => { const b = new Browser(); b.headers["x-forwarded-for"] = `198.51.100.${++ip}`; return b; };
const email = (n: string) => `${n}.sec.${run}@example.test`;
const signIn = async (b: Browser, n: string, password = PW) => { await b.get("/login"); return b.submit(b.form({ field: "email", button: "Sign in" }), { email: email(n), password }); };
async function signUp(n: string) { const b = browser(); await b.get("/signup"); await b.submit(b.form({ field: "name" }), { name: n, email: email(n), password: PW }); expect(b.last.url).toMatch(/\/dashboard$/); return b; }
async function newTrip(b: Browser) { await b.get("/trips/new"); await b.submit(b.form({ field: "name", button: "Create trip" }), { name: "Sec trip" }); return b.last.url.split("/trips/")[1]!.split("?")[0]!; }
const ocrCalls = async () => Number(await (await fetch("http://127.0.0.1:54399/")).text());
const objects = async () => (await pool.query("select count(*)::int c from storage.objects")).rows[0].c as number;
function totp(secret: string) {
  const bits = [...secret].map(c => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", Buffer.from(bits.match(/.{8}/g)!.map(b => parseInt(b, 2)))).update(msg).digest(), o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

const d = process.env.TRIPSPLIT_E2E ? describe : describe.skip;
d("security fixes, end to end", () => {
  beforeAll(async () => { expect((await fetch(BASE + "/login")).status).toBe(200); });
  afterAll(async () => { await pool.end(); });

  it("a non-member (or pending member) calling scanReceipt reaches neither storage nor OCR; the daily cap stops OCR", async () => {
    const owner = await signUp("owner"), other = await signUp("other");
    const T = await newTrip(owner), mine = await newTrip(other);
    const forge = async () => { await other.get(`/trips/${mine}/inbox`); return other.submit(other.form({ field: "receipt" }), { trip: T, receipt: PNG }); };
    const [calls, files] = [await ocrCalls(), await objects()];
    await forge(); expect(other.text()).toContain("Could not save the receipt");
    const uid = (await pool.query("select id from auth.users where email=$1", [email("other")])).rows[0].id;
    await pool.query("insert into trip_members(trip_id,user_id,status) values($1,$2,'pending')", [T, uid]);
    await forge(); expect(other.text()).toContain("Could not save the receipt");
    expect([await ocrCalls(), await objects()]).toEqual([calls, files]);
    await owner.get(`/trips/${T}/inbox`); await owner.submit(owner.form({ field: "receipt" }), { receipt: PNG });
    expect([await ocrCalls(), await objects()]).toEqual([calls + 1, files + 1]);
    await pool.query("update ocr_usage set calls = 30 where user_id = (select id from auth.users where email=$1)", [email("owner")]);
    await owner.get(`/trips/${T}/inbox`); await owner.submit(owner.form({ field: "receipt" }), { receipt: PNG });
    expect(owner.text()).toContain("daily limit"); expect(await ocrCalls()).toBe(calls + 1);
  });

  it("rotating X-Forwarded-For does not get past the per-email sign-in limit", async () => {
    await signUp("target");
    let last = browser(), limitedAt = 0;
    for (let i = 1; i <= 14 && !limitedAt; i++) { last = browser(); await signIn(last, "target", "wrong-password"); if (last.text().includes("Too many attempts")) limitedAt = i; }
    expect(limitedAt).toBe(11);
    await signIn(last, "target"); expect(last.text()).toContain("Too many attempts");   // even the right password waits
  });

  it("every page sends a CSP and every script on it carries that request's nonce", async () => {
    const user = await signUp("csp"); const nonces = new Set<string>();
    for (const [b, path] of [[browser(), "/"], [browser(), "/login"], [browser(), "/signup"], [browser(), "/privacy"], [browser(), "/missing-page"], [user, "/dashboard"], [user, "/settings"], [user, "/trips/new"]] as const) {
      const res = await fetch(BASE + path, { headers: { cookie: [...b.jar].map(([k, v]) => `${k}=${v}`).join("; ") } });
      const csp = res.headers.get("content-security-policy") ?? "", nonce = /'nonce-([^']+)'/.exec(csp)?.[1] ?? "";
      expect(csp, path).toContain("frame-ancestors 'none'"); expect(nonce, path).not.toBe(""); nonces.add(nonce);
      const scripts = (await res.text()).match(/<script\b[^>]*>/g) ?? []; expect(scripts.length, path).toBeGreaterThan(0);
      for (const tag of scripts) expect(tag, `${path} ${tag}`).toContain(`nonce="${nonce}"`);
    }
    expect(nonces.size).toBe(8);
  });

  it("changing the password signs out other sessions and keeps the current one", async () => {
    const here = await signUp("pw"), there = browser(); await signIn(there, "pw"); await there.get("/dashboard"); expect(there.last.url).toMatch(/\/dashboard$/);
    await here.get("/reset-password"); await here.submit(here.form({ field: "password2" }), { password: "another-pass-789", password2: "another-pass-789" });
    expect(here.text()).toContain("password was changed"); await here.get("/trips"); expect(here.last.url).toMatch(/\/trips$/);
    await there.get("/trips"); expect(there.last.url).toContain("/login");
  });

  it("TOTP: enroll, then sign-in needs the code (pages AND server actions), then turn it off", async () => {
    const u = await signUp("mfa"); const T = await newTrip(u);
    const early = browser(); await signIn(early, "mfa"); await early.get("/trips/new"); const createForm = early.form({ field: "name", button: "Create trip" });
    await u.get("/settings"); await u.submit(u.form({ button: "Set up two-step sign-in" }));
    const secret = u.doc().querySelector("code")!.text; expect(u.doc().querySelector('img[alt^="QR code"]')).toBeTruthy();
    await u.submit(u.form({ field: "code" }), { code: "000000" === totp(secret) ? "111111" : "000000" }); expect(u.text()).toContain("did not work");
    await u.submit(u.form({ field: "code" }), { code: totp(secret) }); expect(u.text()).toContain("Two-step sign-in is on");

    const b = browser(); await signIn(b, "mfa"); expect(b.last.url).toContain("/login/mfa"); const codeForm = b.form({ field: "code" }), mfaUrl = b.last.url;
    for (const path of ["/dashboard", `/trips/${T}`, "/settings", "/reset-password", "/"]) { await b.get(path); expect(b.last.url, path).toContain("/login/mfa"); }
    // replaying a server action on the allowed code page must not get past the data guard
    const count = async () => (await pool.query("select count(*)::int c from trips where name='sneaky'")).rows[0].c;
    await b.submit(createForm, { name: "sneaky" }, undefined, mfaUrl); expect(await count()).toBe(0);
    await b.get(`/trips/${T}/expenses/export`); expect(b.last.url).toContain("/login/mfa");
    await b.submit(codeForm, { code: totp(secret) }, undefined, mfaUrl); expect(b.last.url).toMatch(/\/dashboard$/);
    await b.get(`/trips/${T}`); expect(b.text()).toContain("Sec trip");

    await b.get("/settings"); await b.submit(b.form({ button: "Turn off" })); expect(b.text()).toContain("Two-step sign-in is off");
    const after = browser(); await signIn(after, "mfa"); expect(after.last.url).toMatch(/\/dashboard$/);
  });

  it("join attempts and uploads are limited per user", async () => {
    const host = await signUp("host"); await newTrip(host);
    const link = host.doc().querySelector("#invite-link")!.getAttribute("value")!;
    const u = await signUp("join"); await u.get(new globalThis.URL(link).pathname + new globalThis.URL(link).search);
    const form = u.form({ button: "Ask to join this trip" }), url = u.last.url;
    let limitedAt = 0;
    for (let i = 1; i <= 18 && !limitedAt; i++) { await u.submit(form, {}, undefined, url); if (u.text().includes("Too many attempts. Please wait a minute")) limitedAt = i; }
    expect(limitedAt).toBe(16);
    const T = await newTrip(u); let stopped = false;
    await u.get(`/trips/${T}/inbox`); const scan = u.form({ field: "receipt" }), inbox = u.last.url;
    for (let i = 0; i < 12 && !stopped; i++) { await u.submit(scan, { receipt: PNG }, undefined, inbox); stopped = u.text().includes("Too many uploads"); }
    expect(stopped).toBe(true);
  });
});
