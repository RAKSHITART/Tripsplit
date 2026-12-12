import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { JSDOM } from "jsdom";
import axe from "axe-core";
import { Browser, PNG, FAKE, BASE, pngBytes } from "./driver";
const GW = "http://127.0.0.1:54321";
const mintCode = async (email: string) => ((await (await fetch(GW + "/test/code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) })).json()) as { code: string }).code;
import { buildUpiUri } from "../../src/lib/upi";
// Real Next.js server + real server actions + PostgREST + Postgres RLS, through a test gateway standing in for Supabase.
const DB = process.env.TRIPSPLIT_E2E_DB ?? "postgres://postgres:pw@localhost:5432/tripsplit_e2e";
const pool = new Pool({ connectionString: DB });
const run = Math.random().toString(36).slice(2, 7);
const PW = "demo-password-123";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);
const B = { asha: new Browser(), ravi: new Browser(), meera: new Browser(), zed: new Browser(), kabir: new Browser() };
let T = "", CODE = "";
const ids: Record<string, string> = {};
const link = (b: Browser, re: RegExp) => b.doc().querySelectorAll("a").map(a => a.getAttribute("href") ?? "").filter(h => re.test(h));
async function signUp(b: Browser, name: string) {
  await b.get("/signup"); await b.submit(b.form({ field: "name" }), { name, email: `${name.toLowerCase()}.${run}@example.test`, password: PW });
  expect(b.last.url).toMatch(/\/dashboard$/); expect(b.text()).toContain("Welcome, " + name);
}
const members = (b: Browser) => Object.fromEntries(b.doc().querySelectorAll("fieldset label").map(l => [l.text.trim(), l.querySelector("input")!.getAttribute("name")!.replace("in_", "")]));
async function addShared(b: Browser, o: { title: string; amount: string; method?: string; payer?: string; values?: Record<string, string>; only?: string[]; extra?: Record<string, string | boolean | Blob> }) {
  await b.get(`/trips/${T}/expenses/new`); const f = b.form({ field: "title" }); const m = members(b); const v: Record<string, string | boolean | Blob> = { title: o.title, amount: o.amount, ...(o.method ? { method: o.method } : {}), ...(o.extra ?? {}) };
  if (o.payer) v.payer = m[o.payer]!;
  for (const [name, id] of Object.entries(m)) { if (o.only && !o.only.includes(name)) v["in_" + id] = false; if (o.values?.[name]) v["v_" + id] = o.values[name]; }
  return b.submit(f, v);
}
const balanceRows = (b: Browser) => Object.fromEntries(b.doc().querySelectorAll("tbody tr").map(tr => { const c = tr.querySelectorAll("td").map(td => td.text.replace(/\s+/g, " ").trim()); return [c[0]!.replace(" (you)", "").replace(/ (left|removed|pending)$/, ""), c]; }));

const d = process.env.TRIPSPLIT_E2E ? describe : describe.skip;
if (!process.env.TRIPSPLIT_E2E) console.warn("[e2e] SKIPPED: run `npm run test:e2e` (needs PostgreSQL 16 + PostgREST)");
d("TripSplit end to end (real server actions)", () => {
  beforeAll(async () => { const r = await fetch(BASE + "/login"); expect(r.status).toBe(200); });
  afterAll(async () => { await pool.end(); });

  it("sign up, wrong password, protected routes, sign out", async () => {
    for (const [k, n] of [["asha", "Asha"], ["ravi", "Ravi"], ["meera", "Meera"], ["zed", "Zed"]] as const) await signUp(B[k], n);
    expect(B.zed.text()).toContain("Your next adventure starts here.");                                  // a brand-new user sees a welcoming empty state
    const bad = new Browser(); await bad.get("/login"); await bad.submit(bad.form({ field: "email", button: "Sign in" }), { email: `asha.${run}@example.test`, password: "wrong-password" });
    expect(bad.text()).toContain("email or password is not correct"); await bad.get("/trips"); expect(bad.last.url).toMatch(/\/login\?next=%2Ftrips/);
    const weak = new Browser(); await weak.get("/signup"); await weak.submit(weak.form({ field: "name" }), { name: "W", email: `w.${run}@example.test`, password: "short" }); expect(weak.text()).toContain("at least 8");
    expect((await pool.query("select count(*)::int c from auth.users where email=$1", [`w.${run}@example.test`])).rows[0].c).toBe(0);   // server-side validation: nothing was created
    const out = new Browser(); out.jar = new Map(B.zed.jar); await out.get("/dashboard"); await out.submit(out.form({ button: "Sign out" })); expect(out.last.url).toMatch(/\/login/); expect(out.text()).toContain("signed out");
    await out.get("/dashboard"); expect(out.last.url).toMatch(/\/login/);
  });

  it("create trip (all fields), invitation link on the configured address, join via link, pending/outsider see nothing, admin reminder, approval", async () => {
    await B.asha.get("/trips/new"); await B.asha.submit(B.asha.form({ field: "name", button: "Create trip" }), { name: "Goa Weekend", destination: "Goa", currency: "INR", start: "2026-12-01", end: "2026-12-05", description: "Beach and food" });
    expect(B.asha.last.url).toMatch(/\/trips\/[0-9a-f-]{36}\?created=1$/); T = B.asha.last.url.split("/trips/")[1]!.split("?")[0]!; expect(B.asha.text()).toContain("Your trip is ready");
    expect(B.asha.text()).toContain("Goa Weekend"); expect(B.asha.text()).toContain("Goa"); expect(B.asha.text()).toMatch(/1 Dec 2026 to 5 Dec 2026/); expect(B.asha.text()).toContain("Invite friends");
    const linkEl = B.asha.doc().querySelector("#invite-link")!.getAttribute("value")!; expect(linkEl).toMatch(new RegExp("^" + BASE.replace(/[.]/g, "\\.") + "/join\\?code=[0-9a-f]{24}$"));
    CODE = new URL(linkEl).searchParams.get("code")!; expect(B.asha.last.html).not.toContain("localhost:3000/join");   // links use the address the site is served from (or NEXT_PUBLIC_APP_URL), here 127.0.0.1
    expect((await pool.query("select invite_code, invite_active from trips where id=$1", [T])).rows[0]).toEqual({ invite_code: CODE, invite_active: true });
    expect(B.asha.text()).toContain("Copy link"); expect(B.asha.text()).toContain("Copy code");                       // copy / share controls render (native share appears only where the browser supports it)
    await B.asha.get(`/trips/new`); await B.asha.submit(B.asha.form({ field: "name", button: "Create trip" }), { name: "Bad dates", start: "2026-12-05", end: "2026-12-01" }); expect(B.asha.text()).toContain("end date cannot be before");
    expect(B.asha.doc().querySelector("#tf-name")!.getAttribute("value")).toBe("Bad dates");                           // entries survive an error
    await B.asha.submit(B.asha.form({ field: "name", button: "Create trip" }), { name: "   " }); expect(B.asha.text()).toContain("Give your trip a name");
    for (const k of ["ravi", "meera"] as const) { await B[k].get(`/join?code=${CODE}`); expect(B[k].text()).toContain("Goa Weekend"); expect(B[k].text()).toContain("Invited by Asha"); await B[k].submit(B[k].form({ button: "Ask to join this trip" })); expect(B[k].text()).toContain("Request sent"); }
    await B.zed.get(`/join?code=${"0".repeat(24)}`); expect(B.zed.text()).toContain("This invitation cannot be used"); expect(B.zed.text()).toContain("not recognised");
    await B.zed.get(`/join?code=not-a-code`); expect(B.zed.text()).toContain("does not look like an invitation");
    for (const path of ["", "/expenses", "/private", "/balances", "/settlements", "/members", "/inbox", "/review"]) { for (const k of ["meera", "zed"] as const) { const r = await B[k].get(`/trips/${T}${path}`); if (k === "zed") expect(r.status, `zed ${path}`).toBe(404); else if (path) expect(r.status, `pending ${path}`).toBe(404); } }
    await B.meera.get(`/trips/${T}`); expect(B.meera.text()).toContain("Waiting for approval"); await B.meera.get("/dashboard"); expect(B.meera.text()).toContain("Waiting for approval");
    await B.asha.get("/reminders"); expect(B.asha.text()).toContain("Join requests waiting"); expect(B.asha.text()).toContain("2 people are waiting");
    await B.asha.get(`/trips/${T}`); expect(B.asha.text()).toContain("2 join requests waiting");
    await B.asha.get(`/trips/${T}/members`); expect(B.asha.text()).toContain("Join requests (2)"); expect(B.asha.text()).toContain("Ravi"); expect(B.asha.text()).not.toMatch(/@example\.test/);   // display names only, no emails
    for (let i = 0; i < 2; i++) { await B.asha.get(`/trips/${T}/members`); await B.asha.submit(B.asha.form({ button: "Approve" }), {}, { name: "decision", value: "approve" }); expect(B.asha.text()).toContain("Member approved"); }
    await B.asha.get("/reminders"); expect(B.asha.text()).not.toContain("Join requests waiting");
    await B.ravi.get(`/trips/${T}/members`); expect(B.ravi.text()).toContain("People in this trip (3)"); expect(B.ravi.doc().querySelector("#invite-link")).toBeNull();   // members do not see the invitation controls
    const m = members((await B.ravi.get(`/trips/${T}/expenses/new`), B.ravi)); Object.assign(ids, m); expect(Object.keys(m).sort()).toEqual(["Asha", "Meera", "Ravi"]);
  });

  it("shared expenses: equal, weighted, subset; duplicate warning; edit; delete; balances match hand calculation", async () => {
    await B.ravi.get(`/trips/${T}/expenses/new`); expect(B.ravi.text()).toContain("Split preview"); expect(B.ravi.text()).toContain("Equally between the people ticked"); expect(B.ravi.text()).toContain("Enter the total amount to see how it will be split");   // live preview + plain-language help render
    await addShared(B.ravi, { title: "Dinner", amount: "3000" }); expect(B.ravi.text()).toContain("Expense added");
    await addShared(B.asha, { title: "Hotel", amount: "9000", method: "weight", values: { Asha: "2", Ravi: "1", Meera: "1" } }); expect(B.asha.text()).toContain("Expense added");
    await addShared(B.meera, { title: "Taxi", amount: "600", only: ["Asha", "Ravi"] }); expect(B.meera.text()).toContain("Expense added");
    // exact + percentage validation messages
    await addShared(B.asha, { title: "Bad", amount: "100", method: "exact", values: { Asha: "60", Ravi: "30", Meera: "5" } }); expect(B.asha.text()).toMatch(/add up to the total/);
    await addShared(B.asha, { title: "Bad", amount: "100", method: "percentage", values: { Asha: "50", Ravi: "30", Meera: "10" } }); expect(B.asha.text()).toMatch(/100%/);
    expect(B.asha.doc().querySelector("#title")!.getAttribute("value")).toBe("Bad");        // typed values survive a validation error
    // duplicate warning: warn, offer, do not silently drop
    await B.ravi.get(`/trips/${T}/expenses`); const dinner1 = link(B.ravi, /expenses\/[0-9a-f-]{36}$/).filter(h => B.ravi.doc().querySelector(`a[href="${h}"]`)!.text.includes("Dinner"));
    expect(dinner1).toHaveLength(1);
    await addShared(B.ravi, { title: "Dinner", amount: "3000" }); expect(B.ravi.text()).toContain("already recorded"); expect(B.ravi.doc().querySelector('input[name="confirm_dup"]')).toBeTruthy();
    await B.ravi.get(`/trips/${T}/expenses`); expect(link(B.ravi, /expenses\/[0-9a-f-]{36}$/).length).toBe(3);                      // cancelled: nothing saved
    await addShared(B.ravi, { title: "Dinner", amount: "3000", extra: { confirm_dup: "1" } }); expect(B.ravi.text()).toContain("Expense added");
    await B.ravi.get(`/trips/${T}/expenses`); const dinner2 = link(B.ravi, /expenses\/[0-9a-f-]{36}$/).find(h => !dinner1.includes(h) && B.ravi.doc().querySelector(`a[href="${h}"]`)!.text.includes("Dinner"))!; expect(dinner2).toBeTruthy();
    await B.ravi.get(dinner2); await B.ravi.submit(B.ravi.form({ button: "Delete expense" })); expect(B.ravi.text()).toContain("Expense deleted");
    // admin edits someone else's expense (Taxi note); a plain member cannot see the edit form
    await B.meera.get(`/trips/${T}/expenses`); const taxi = link(B.meera, /expenses\/[0-9a-f-]{36}$/).find(h => B.meera.doc().querySelector(`a[href="${h}"]`)!.text.includes("Taxi"))!;
    await B.asha.get(taxi); await B.asha.submit(B.asha.form({ button: "Save changes" }), { notes: "edited by admin", method: "equal" }); expect(B.asha.text()).toMatch(/Expense updated|add up|re-enter/);
    await B.ravi.get(taxi); expect(B.ravi.text()).toContain("Only the person who added this expense, or a trip admin");
    // balances (hand-calculated): paid A 9000 R 3000 M 600; share A 5800 R 3550 M 3250 => A +3200, R -550, M -2650
    for (const k of ["asha", "ravi", "meera"] as const) {
      await B[k].get(`/trips/${T}/balances`); const rows = balanceRows(B[k]);
      expect(rows.Asha![1]).toBe(inr(9000)); expect(rows.Asha![2]).toBe(inr(5800)); expect(rows.Asha![4]).toContain("+" + inr(3200)); expect(rows.Asha![4]).toContain("gets back");
      expect(rows.Ravi![4]).toContain("−" + inr(550)); expect(rows.Ravi![4]).toContain("owes"); expect(rows.Meera![4]).toContain("−" + inr(2650));
      expect(B[k].text()).toContain("These are suggestions, not payments"); expect(B[k].text()).toContain("Private expenses are never included");
    }
    expect(B.asha.text()).toMatch(/Meera pays Asha ₹2,650\.00/); expect(B.asha.text()).toMatch(/Ravi pays Asha ₹550\.00/);
    await B.asha.get(`/trips/${T}/expenses/export`); expect(B.asha.last.type).toContain("text/csv"); expect(B.asha.last.html).toContain("Dinner"); expect(B.asha.last.html).toContain("Hotel");
    await B.zed.get(`/trips/${T}/expenses/export`); expect(B.zed.last.status).toBe(404);
    await B.asha.get(`/trips/${T}`); expect(B.asha.text()).toContain(inr(12600)); expect(B.asha.text()).toContain("Still to be settled"); expect(B.asha.text()).toContain("food");
  });

  it("PRIVATE expenses with a receipt: owner-only for the admin, members, outsiders; forged IDs in server actions fail; balances unchanged", async () => {
    await B.ravi.get(`/trips/${T}/private/new`); await B.ravi.submit(B.ravi.form({ field: "title" }), { title: "Secret gift", amount: "1234", receipt: PNG, notes: "SECRET-NOTE" });
    expect(B.ravi.text()).toContain("Secret gift"); const pid = link(B.ravi, /private\/[0-9a-f-]{36}$/)[0]!.split("/").pop()!;
    await B.ravi.get(`/trips/${T}/private/${pid}/receipt`); expect(B.ravi.last.status).toBe(200); expect(B.ravi.last.type).toContain("image/png");
    await B.ravi.get(`/trips/${T}/private/export`); expect(B.ravi.last.html).toContain("Secret gift");
    for (const k of ["asha", "meera", "zed"] as const) {
      await B[k].get(`/trips/${T}/private`); expect(B[k].last.html, `${k} list`).not.toMatch(/Secret gift|SECRET-NOTE|1,234/);
      for (const p of [`/private/${pid}`, `/private/${pid}/receipt`, `/private/${pid}/edit`]) { await B[k].get(`/trips/${T}${p}`); expect(B[k].last.status, `${k} ${p}`).toBe(404); }
      await B[k].get(`/trips/${T}/private/export`); if (k !== "zed") expect(B[k].last.html).not.toContain("Secret gift"); else expect(B[k].last.status).toBe(404);
    }
    // forged server-action requests: Meera aims her own edit/delete forms at Ravi's expense id
    await B.meera.get(`/trips/${T}/private/new`); await B.meera.submit(B.meera.form({ field: "title" }), { title: "Meera thing", amount: "50" });
    const mine = link(B.meera, /private\/[0-9a-f-]{36}$/)[0]!; await B.meera.get(mine);
    await B.meera.submit(B.meera.form({ button: "Save changes" }), { expense: pid, title: "HACKED" }); expect(B.meera.text() + B.meera.last.url).toMatch(/not.found|Expense%20not%20found/i);
    await B.meera.get(mine); await B.meera.submit(B.meera.form({ button: "Delete" }), { expense: pid }); expect(B.meera.last.url + B.meera.text()).toMatch(/not.found|Expense%20not%20found/i);
    await B.ravi.get(`/trips/${T}/private/${pid}`); expect(B.ravi.text()).toContain("Secret gift"); expect(B.ravi.text()).not.toContain("HACKED");
    const priv = (await pool.query("select count(*)::int c from private_expenses where title='Secret gift'")).rows[0].c; expect(priv).toBe(1);
    await B.asha.get(`/trips/${T}/balances`); expect(balanceRows(B.asha).Ravi![4]).toContain("−" + inr(550));
    for (const k of ["asha", "meera"] as const) { await B[k].get("/reminders"); expect(B[k].last.html).not.toMatch(/Secret gift|1,234|1234/); }
    ids.privateId = pid;
  });

  it("reminders: unsettled balance, read/unread, dismiss sticks; review page shows data without private leaks", async () => {
    await B.ravi.get("/reminders"); expect(B.ravi.text()).toContain("Unsettled balance"); expect(B.ravi.text()).toContain("You owe 550.00 INR");
    await B.ravi.submit(B.ravi.forms().find(f => f.querySelector('[value="read"]'))!); await B.ravi.get("/reminders"); expect(B.ravi.text()).not.toMatch(/Unread.*Unsettled/);
    await B.ravi.submit(B.ravi.forms().find(f => f.querySelector('[value="dismiss"]'))!); expect(B.ravi.text()).toContain("all caught up");
    await B.ravi.get("/reminders?all=1"); expect(B.ravi.text()).toContain("Dismissed (1)"); await B.ravi.get("/reminders"); expect(B.ravi.text()).toContain("all caught up");
    await B.asha.get(`/trips/${T}/review?date=${today}`); expect(B.asha.text()).toContain("shows"); expect(B.asha.text()).toContain("Hotel"); expect(B.asha.last.html).not.toMatch(/Secret gift|1,234/);
    await B.ravi.get(`/trips/${T}/review?date=${today}`); expect(B.ravi.text()).toMatch(/Your private spending that day.*1 item, ₹1,234\.00/);
    await B.asha.submit(B.asha.form({ button: "I have reviewed" })); expect(B.asha.text()).toContain("completed your review");
  });

  it("expense inbox: quick add, dedupe, convert to shared (once), convert to private, dismiss; nothing auto-created", async () => {
    await B.meera.get(`/trips/${T}/inbox`); await B.meera.submit(B.meera.form({ field: "title", button: "Save to inbox" }), { title: "Water bottles", amount: "120" }); expect(B.meera.text()).toContain("Nothing has been recorded as an expense yet");
    await B.meera.submit(B.meera.form({ field: "title", button: "Save to inbox" }), { title: "water bottles", amount: "120" }); expect(B.meera.text()).toContain("already in your inbox");
    await B.meera.get(`/trips/${T}/expenses`); expect(B.meera.text()).not.toContain("Water bottles");                                 // a draft is NOT an expense
    await B.meera.get(`/trips/${T}/balances`); expect(balanceRows(B.meera).Meera![4]).toContain("−" + inr(2650));
    await B.ravi.get(`/trips/${T}/inbox`); expect(B.ravi.last.html).not.toContain("Water bottles");                                    // inbox is private
    await B.meera.get(`/trips/${T}/inbox`); const sharedLink = link(B.meera, /expenses\/new\?draft=/)[0]!; const did = sharedLink.split("draft=")[1]!;
    await B.asha.get(`/trips/${T}/expenses/new?draft=${did}`); expect(B.asha.doc().querySelector("#title")!.getAttribute("value") ?? "").not.toBe("Water bottles");   // someone else's draft is not loaded
    await B.meera.get(sharedLink); expect(B.meera.text()).toContain("From your inbox"); expect(B.meera.doc().querySelector("#title")!.getAttribute("value")).toBe("Water bottles");
    const convForm = B.meera.form({ field: "title" }); const convUrl = B.meera.last.url;
    await B.meera.submit(convForm); expect(B.meera.text()).toContain("Expense added");
    await B.meera.submit(convForm, { confirm_dup: "1" }, undefined, convUrl); expect(B.meera.text()).toMatch(/already handled|Could not save/);   // double submit cannot convert twice
    await B.meera.get(`/trips/${T}/expenses`); expect(B.meera.doc().querySelectorAll("a").filter(a => a.text.includes("Water bottles"))).toHaveLength(1);
    await B.meera.get(`/trips/${T}/inbox`); expect(B.meera.text()).toContain("Your inbox is empty");
    // net after Water bottles: A +3160, R -590, M -2570
    await B.asha.get(`/trips/${T}/balances`); const r = balanceRows(B.asha); expect(r.Asha![4]).toContain("+" + inr(3160)); expect(r.Ravi![4]).toContain("−" + inr(590)); expect(r.Meera![4]).toContain("−" + inr(2570));
    // convert to private + dismiss
    await B.meera.get(`/trips/${T}/inbox`); await B.meera.submit(B.meera.form({ field: "title", button: "Save to inbox" }), { title: "Snacks", amount: "80", intended: "private" });
    await B.meera.get(`/trips/${T}/inbox`); await B.meera.get(link(B.meera, /private\/new\?draft=/)[0]!); await B.meera.submit(B.meera.form({ field: "title" })); expect(B.meera.text()).toContain("Private expense added");
    await B.asha.get(`/trips/${T}/private`); expect(B.asha.last.html).not.toContain("Snacks");
    await B.meera.get(`/trips/${T}/inbox`); await B.meera.submit(B.meera.form({ field: "title", button: "Save to inbox" }), { title: "Mystery", amount: "10" });
    await B.meera.submit(B.meera.form({ button: "Dismiss" })); expect(B.meera.text()).toContain("Dismissed. Nothing was recorded"); expect(B.meera.text()).toContain("Your inbox is empty");
  });

  it("UPI + settlement: link is exact, opening it records nothing, 'I have paid' is PENDING, double submit = one payment, only the recipient confirms", async () => {
    await B.ravi.get(`/trips/${T}/pay?to=${ids.Asha}`); expect(B.ravi.text()).toContain("has not added a UPI ID"); expect(B.ravi.doc().querySelectorAll("a").some(a => (a.getAttribute("href") ?? "").startsWith("upi:"))).toBe(false);
    await B.asha.get("/settings"); await B.asha.submit(B.asha.form({ field: "upi" }), { upi: "not a upi id" }); expect(B.asha.text()).toContain("does not look like a UPI ID");
    await B.asha.submit(B.asha.form({ field: "upi" }), { upi: "asha@okhdfc" }); expect(B.asha.text()).toContain("Saved");
    await B.ravi.get(`/trips/${T}/pay?to=${ids.Asha}`);
    const uri = B.ravi.doc().querySelectorAll("a").map(a => a.getAttribute("href") ?? "").find(h => h.startsWith("upi:"))!;
    expect(uri).toBe(buildUpiUri({ pa: "asha@okhdfc", pn: "Asha", amountMinor: 59000, note: "TripSplit Goa Weekend" })); expect(uri).toContain("pa=asha%40okhdfc"); expect(uri).toContain("am=590.00");
    await B.ravi.get(`/trips/${T}/pay?to=${ids.Asha}&amount=9999`); expect(B.ravi.text()).toContain("at most"); expect(B.ravi.last.html).toContain("am=590.00");
    await B.meera.get(`/trips/${T}/pay?to=${ids.Ravi}`); expect(B.meera.text()).toContain("Nothing is due");                       // Ravi is not owed anything
    await B.asha.get(`/trips/${T}/pay?to=${ids.Ravi}`); expect(B.asha.text()).toContain("Nothing is due");
    await B.ravi.get(`/trips/${T}/settlements`); expect(B.ravi.text()).toContain("No payments recorded yet");                            // opening the pay page / UPI link recorded nothing
    await B.ravi.get(`/trips/${T}/pay?to=${ids.Asha}`); const payForm = B.ravi.form({ button: "I have paid" }); const payUrl = B.ravi.last.url;
    await B.ravi.submit(payForm); expect(B.ravi.text()).toContain("recorded as PENDING"); expect(B.ravi.text()).toContain("Waiting for confirmation");
    await B.ravi.get(`/trips/${T}/balances`); expect(balanceRows(B.ravi).Ravi![4]).toContain("−" + inr(590));                         // balance unchanged until confirmed
    await B.ravi.get(`/trips/${T}/settlements`);
    await B.ravi.submit(payForm, {}, undefined, payUrl);                                                                             // double submit of the same form
    expect(B.ravi.doc().querySelectorAll("li").filter(li => li.text.includes("→") && li.text.includes("Waiting")).length).toBe(1);
    expect((await pool.query("select count(*)::int c from settlements where from_user=$1", [ids.Ravi])).rows[0].c).toBe(1);
    expect(B.ravi.forms().some(f => f.text.includes("received it"))).toBe(false); expect(B.ravi.text()).toContain("Cancel this payment");   // payer cannot confirm own
    await B.asha.get("/reminders"); expect(B.asha.text()).toContain("Payment waiting for your confirmation");
    await B.asha.get(`/trips/${T}/settlements`); await B.asha.submit(B.asha.form({ button: "Yes, I received it" }), {}, { name: "decision", value: "confirm" }); expect(B.asha.text()).toContain("Payment confirmed");
    await B.asha.get(`/trips/${T}/balances`); expect(balanceRows(B.asha).Ravi![4]).toContain("settled up"); expect(balanceRows(B.asha).Asha![4]).toContain("+" + inr(2570));
    await B.ravi.get(`/trips/${T}/expenses`); const dinner = link(B.ravi, /expenses\/[0-9a-f-]{36}$/).find(h => B.ravi.doc().querySelector(`a[href="${h}"]`)!.text.includes("Dinner"))!;
    await B.ravi.get(dinner); expect(B.ravi.text()).toContain("locked because a payment was recorded");
    // Meera: partial payment rejected by the recipient (balance unchanged), then paid in full and confirmed
    await B.meera.get(`/trips/${T}/pay?to=${ids.Asha}&amount=1000`); await B.meera.submit(B.meera.form({ button: "I have paid" }), { method: "cash" }); expect(B.meera.text()).toContain("recorded as PENDING");
    await B.asha.get(`/trips/${T}/settlements`); await B.asha.submit(B.asha.form({ button: "No, I did not receive it" }), {}, { name: "decision", value: "reject" }); expect(B.asha.text()).toContain("Payment rejected");
    await B.asha.get(`/trips/${T}/balances`); expect(balanceRows(B.asha).Meera![4]).toContain("−" + inr(2570));
    await B.meera.get(`/trips/${T}/pay?to=${ids.Asha}`); await B.meera.submit(B.meera.form({ button: "I have paid" }));
    await B.asha.get(`/trips/${T}/settlements`); await B.asha.submit(B.asha.form({ button: "Yes, I received it" }), {}, { name: "decision", value: "confirm" });
    await B.asha.get(`/trips/${T}/balances`); const fin = balanceRows(B.asha); for (const n of ["Asha", "Ravi", "Meera"]) expect(fin[n]![4], n).toContain("settled up"); expect(B.asha.text()).toContain("Everyone is settled up");
    for (const k of ["asha", "ravi", "meera"] as const) { await B[k].get("/reminders"); expect(B[k].text()).not.toContain("Unsettled balance"); }
  });

  it("receipts + OCR: validation, OCR result lands in the PRIVATE inbox, user must verify, then moves to the shared bucket; access rules", async () => {
    await B.meera.get(`/trips/${T}/inbox`); const scan = () => B.meera.form({ field: "receipt" });
    await B.meera.submit(scan(), { receipt: FAKE }); expect(B.meera.text()).toContain("must be a JPEG, PNG or WebP");                  // disguised HTML rejected by content sniffing
    await B.meera.submit(scan(), { receipt: new Blob([new Uint8Array(5 * 1024 * 1024 + 10)], { type: "image/png" }) }); expect(B.meera.text()).toContain("too large");
    await B.meera.submit(scan(), { receipt: PNG }); expect(B.meera.text()).toContain("please check every detail");
    expect(B.meera.text()).toContain("Cafe Mock"); expect(B.meera.text()).toContain("read from receipt - please verify");
    await B.meera.get(`/trips/${T}/expenses`); expect(B.meera.text()).not.toContain("Cafe Mock");                                      // OCR result is only a draft
    const pre = (await pool.query("select count(*)::int c from storage.objects where bucket_id='private-receipts'")).rows[0].c;
    await B.meera.get(`/trips/${T}/inbox`); await B.meera.get(link(B.meera, /expenses\/new\?draft=/)[0]!);
    expect(B.meera.text()).toContain("read from your receipt"); expect(B.meera.doc().querySelector("#amount")!.getAttribute("value")).toBe("250.00"); expect(B.meera.doc().querySelector("#title")!.getAttribute("value")).toBe("Cafe Mock");
    await B.meera.submit(B.meera.form({ field: "title" }), { amount: "240" });                                                       // user corrects the amount before saving
    expect(B.meera.text()).toContain("Expense added"); expect(B.meera.text()).toContain("₹240.00");
    await B.meera.get(`/trips/${T}/expenses`); const cafe = link(B.meera, /expenses\/[0-9a-f-]{36}$/).find(h => B.meera.doc().querySelector(`a[href="${h}"]`)!.text.includes("Cafe Mock"))!; await B.meera.get(cafe); expect(B.meera.text()).toContain("View receipt");
    expect((await pool.query("select count(*)::int c from storage.objects where bucket_id='private-receipts'")).rows[0].c).toBe(pre - 1);   // private copy removed
    expect((await pool.query("select count(*)::int c from storage.objects where bucket_id='shared-receipts' and name like $1", [T + "/%"])).rows[0].c).toBe(1);
    for (const k of ["asha", "ravi", "meera"] as const) { await B[k].get(`${cafe}/receipt`); expect(B[k].last.status, k).toBe(200); expect(B[k].last.type).toContain("image/png"); }
    await B.zed.get(`${cafe}/receipt`); expect(B.zed.last.status).toBe(404);
    await B.asha.get(`/trips/${T}/balances`); const sum = Object.values(balanceRows(B.asha)).length; expect(sum).toBe(3);
    // a realistic phone-photo size (2 MB) must be accepted (Next.js' default 1 MB action limit would have rejected it)
    const big = new Blob([pngBytes(2 * 1024 * 1024)], { type: "image/png" });
    await B.meera.get(`/trips/${T}/private/new`); await B.meera.submit(B.meera.form({ field: "title" }), { title: "Big photo", amount: "10", receipt: big }); expect(B.meera.text()).toContain("Private expense added");
    // shared receipt upload straight from the shared form + replace via edit
    await addShared(B.ravi, { title: "Museum", amount: "300", extra: { receipt: PNG } }); expect(B.ravi.text()).toContain("Expense added");
    expect((await pool.query("select count(*)::int c from storage.objects where bucket_id='shared-receipts'")).rows[0].c).toBe(2);
  });

  it("BACKEND privacy, bypassing the app's own filtering: the admin's token against the REST and storage APIs", async () => {
    const GW = "http://127.0.0.1:54321";
    const login = async (n: string) => (await (await fetch(`${GW}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${n}.${run}@example.test`, password: PW }) })).json() as { access_token: string }).access_token;
    const [asha, ravi, meera] = [await login("asha"), await login("ravi"), await login("meera")];
    const rest = async (tok: string, method: string, path: string, body?: unknown) => { const r = await fetch(GW + "/rest/v1" + path, { method, headers: { authorization: "Bearer " + tok, "content-type": "application/json", prefer: "return=representation" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); return { status: r.status, json: t ? JSON.parse(t) : null }; };
    expect((await rest(ravi, "GET", "/private_expenses?select=title")).json.map((x: { title: string }) => x.title)).toContain("Secret gift");
    for (const [who, tok] of [["admin", asha], ["member", meera]] as const) {
      expect((await rest(tok, "GET", "/private_expenses?select=title,amount_minor,notes")).json.filter((x: { title: string }) => x.title === "Secret gift"), `${who} list`).toEqual([]);
      expect((await rest(tok, "GET", `/private_expenses?id=eq.${ids.privateId}&select=*`)).json, `${who} by id`).toEqual([]);
      expect((await rest(tok, "PATCH", `/private_expenses?id=eq.${ids.privateId}`, { title: "pwn" })).json ?? []).toEqual([]);
      expect((await rest(tok, "DELETE", `/private_expenses?id=eq.${ids.privateId}`)).json ?? []).toEqual([]);
    }
    expect((await rest(asha, "GET", "/expense_drafts?select=title")).json, "admin sees no one else's inbox drafts").toEqual([]);
    const path = (await pool.query("select receipt_path p from private_expenses where title='Secret gift'")).rows[0].p as string;
    const obj = (tok: string, m = "GET", body?: BodyInit) => fetch(`${GW}/storage/v1/object/private-receipts/${path}`, { method: m, headers: { authorization: "Bearer " + tok }, body });
    expect((await obj(ravi)).status).toBe(200); expect((await obj(asha)).status, "admin reads private receipt file").toBe(404); expect((await obj(meera)).status).toBe(404);
    expect((await fetch(`${GW}/storage/v1/object/private-receipts`, { method: "DELETE", headers: { authorization: "Bearer " + asha, "content-type": "application/json" }, body: JSON.stringify({ prefixes: [path] }) }).then(r => r.json())).length, "admin deleted the file").toBe(0);
    const up = await fetch(`${GW}/storage/v1/object/private-receipts/${path.split("/")[0]}/${crypto.randomUUID()}.png`, { method: "POST", headers: { authorization: "Bearer " + asha, "content-type": "image/png" }, body: new Uint8Array([0x89, 0x50]) }); expect(up.status).toBe(403);
    expect((await obj(ravi)).status).toBe(200);                                       // still there
  });

  it("remaining actions: settings name, draft edit, private edit/delete, cancel payment releases the lock, reminders restore, invite regenerate/revoke, reject, leave, remove, rejoin", async () => {
    // settings: display name
    await B.meera.get("/settings"); await B.meera.submit(B.meera.form({ field: "upi" }), { name: "Meera K" }); expect(B.meera.text()).toContain("Saved");
    await B.meera.get(`/trips/${T}/balances`); expect(Object.keys(balanceRows(B.meera))).toContain("Meera K");
    // inbox draft edit
    await B.meera.get(`/trips/${T}/inbox`); await B.meera.submit(B.meera.form({ field: "title", button: "Save to inbox" }), { title: "Lassi", amount: "60" });
    await B.meera.get(link(B.meera, /inbox\/[0-9a-f-]{36}$/)[0]!); await B.meera.submit(B.meera.form({ button: "Save changes" }), { title: "Lassi (large)" }); expect(B.meera.text()).toContain("Lassi (large)");
    await B.meera.submit(B.meera.form({ button: "Dismiss" }));
    // private edit + delete
    await B.meera.get(`/trips/${T}/private`); const mine = link(B.meera, /private\/[0-9a-f-]{36}$/).find(h => B.meera.doc().querySelector(`a[href="${h}"]`)!.text.includes("Meera thing"))!;
    await B.meera.get(mine); await B.meera.submit(B.meera.form({ button: "Save changes" }), { title: "Meera thing v2", amount: "55" }); expect(B.meera.text()).toContain("Private expense updated"); expect(B.meera.text()).toContain("Meera thing v2");
    await B.meera.get(mine); await B.meera.submit(B.meera.form({ button: "Delete" })); expect(B.meera.text()).toContain("Private expense deleted"); expect(B.meera.text()).not.toContain("Meera thing v2");
    // a new debt: Asha pays 900 for Asha+Meera; Meera's payment is cancelled -> the lock on the expense is released
    await addShared(B.asha, { title: "Scooter", amount: "900", only: ["Asha", "Meera K"] }); expect(B.asha.text()).toContain("Expense added");
    await B.asha.get(`/trips/${T}/expenses`); const scooter = link(B.asha, /expenses\/[0-9a-f-]{36}$/).find(h => B.asha.doc().querySelector(`a[href="${h}"]`)!.text.includes("Scooter"))!;
    await B.meera.get(`/trips/${T}/pay?to=${ids.Asha}`); await B.meera.submit(B.meera.form({ button: "I have paid" })); expect(B.meera.text()).toContain("Waiting for confirmation");
    await B.asha.get(scooter); expect(B.asha.text()).toContain("locked because a payment was recorded");
    await B.meera.get(`/trips/${T}/settlements`); await B.meera.submit(B.meera.form({ button: "Cancel this payment" })); expect(B.meera.text()).toContain("Payment cancelled"); expect(B.meera.text()).toContain("Cancelled by payer");
    await B.asha.get(scooter); expect(B.asha.text()).not.toContain("locked because"); expect(B.asha.forms().some(f => f.text.includes("Save changes"))).toBe(true);
    // reminders: dismiss + restore
    await B.meera.get("/reminders"); await B.meera.submit(B.meera.forms().find(f => f.querySelector('[value="dismiss"]'))!); await B.meera.get("/reminders?all=1");
    await B.meera.submit(B.meera.forms().find(f => f.querySelector('[value="restore"]'))!); expect(B.meera.text()).toContain("Open (");
    // invitation management: regenerate (old link dies), turn off, turn on, decline, no re-request after a decline, expiry
    const codeOf = (b: Browser) => new URL(b.doc().querySelector("#invite-link")!.getAttribute("value")!).searchParams.get("code")!;
    const joinVia = async (b: Browser, code: string) => { await b.get(`/join?code=${code}`); return b.submit(b.form({ button: "Ask to join this trip" })); };
    await B.asha.get(`/trips/${T}/members`); await B.asha.submit(B.asha.form({ button: "Create a new link" })); expect(B.asha.text()).toContain("old link no longer works"); const code2 = codeOf(B.asha); expect(code2).not.toBe(CODE);
    await B.zed.get(`/join?code=${CODE}`); expect(B.zed.text()).toContain("not recognised");                           // regenerated: the old link is dead
    await B.asha.get(`/trips/${T}/members`); await B.asha.submit(B.asha.form({ button: "Turn invitations off" })); expect(B.asha.text()).toContain("Invitations are turned off");
    await B.zed.get(`/join?code=${code2}`); expect(B.zed.text()).toContain("turned this invitation off"); await B.asha.get(`/trips/${T}`); expect(B.asha.text()).toContain("Invitations are turned off");
    await B.asha.get(`/trips/${T}/members`); await B.asha.submit(B.asha.form({ button: "Turn invitations on with a new link" })); const code3 = codeOf(B.asha);
    await joinVia(B.zed, code3); expect(B.zed.text()).toContain("Request sent");
    await B.asha.get(`/trips/${T}/members`); await B.asha.submit(B.asha.form({ button: "Decline" }), {}, { name: "decision", value: "reject" }); expect(B.asha.text()).toContain("Request declined");
    await joinVia(B.zed, code3); expect(B.zed.text()).toContain("did not accept your earlier request");
    await pool.query("update trips set invite_expires_at = now() - interval '1 minute' where id=$1", [T]);               // expiry
    await B.asha.get(`/trips/${T}`); expect(B.asha.text()).toContain("invitation link has expired"); await B.zed.get(`/join?code=${code3}`); expect(B.zed.text()).toContain("has expired");
    await B.asha.get(`/trips/${T}/members`); await B.asha.submit(B.asha.form({ button: "Turn invitations on with a new link" })); CODE = codeOf(B.asha); const code4 = CODE;
    // leaving with an outstanding balance is refused; a member with a zero balance can leave, keep their private data, rejoin, and be removed
    await B.ravi.get(`/trips/${T}/members`); await B.ravi.submit(B.ravi.form({ button: "Leave trip" })); expect(B.ravi.text()).toContain("cannot leave while you still owe or are owed money");
    expect((await B.ravi.get(`/trips/${T}/expenses`)).status).toBe(200);
    await signUp(B.kabir, "Kabir"); await joinVia(B.kabir, code4);
    await B.asha.get(`/trips/${T}/members`); await B.asha.submit(B.asha.form({ button: "Approve" }), {}, { name: "decision", value: "approve" }); expect(B.asha.text()).toContain("Member approved");
    await B.kabir.get(`/trips/${T}/private/new`); await B.kabir.submit(B.kabir.form({ field: "title" }), { title: "Kabir secret", amount: "42" });
    await B.kabir.get(`/trips/${T}/members`); await B.kabir.submit(B.kabir.form({ button: "Leave trip" })); expect(B.kabir.text()).toContain("You left the trip");
    expect((await B.kabir.get(`/trips/${T}/expenses`)).status).toBe(404);
    await joinVia(B.kabir, code4); expect(B.kabir.text()).toContain("Request sent");
    await B.asha.get(`/trips/${T}/members`); await B.asha.submit(B.asha.form({ button: "Approve" }), {}, { name: "decision", value: "approve" }); expect(B.asha.text()).toContain("Member approved");
    await B.kabir.get(`/trips/${T}/private`); expect(B.kabir.last.html).toContain("Kabir secret");        // private data survived leaving and rejoining
    await B.asha.get(`/trips/${T}/private`); expect(B.asha.last.html).not.toContain("Kabir secret");
    await B.asha.get(`/trips/${T}/members`); await B.asha.submit(B.asha.forms().find(f => f.querySelector('button[aria-label="Remove Kabir"]'))!); expect(B.asha.text()).toContain("Member removed");
    expect((await B.kabir.get(`/trips/${T}/expenses`)).status).toBe(404); await B.asha.get(`/trips/${T}/balances`); expect(Object.keys(balanceRows(B.asha))).not.toContain("Kabir");   // no history -> not listed
  });

  it("link audit (anonymous visitor): every public link and footer link resolves", async () => {
    const a = new Browser(); const seen = new Set<string>(), queue = ["/"], bad: string[] = [];
    while (queue.length && seen.size < 40) { const u = queue.shift()!; if (seen.has(u)) continue; seen.add(u); const r = await a.get(u); if (r.status >= 400) bad.push(`${r.status} ${u}`);
      if (r.type.includes("text/html")) for (const h of link(a, /^\//)) { const c = h.split("#")[0]!.split("?")[0]!; if (c && !seen.has(c)) queue.push(c); } }
    expect(bad).toEqual([]); for (const must of ["/privacy", "/terms", "/contact", "/signup", "/login"]) expect(seen.has(must), must).toBe(true);
  });

  it("link audit: every link a signed-in user can see resolves (no 404/500, no framework error page)", async () => {
    for (const k of ["asha", "meera"] as const) {
      const seen = new Set<string>(), queue = [`/trips`, `/reminders`, `/settings`, `/join`, `/trips/${T}`], bad: string[] = [];
      while (queue.length && seen.size < 80) {
        const u = queue.shift()!; if (seen.has(u)) continue; seen.add(u);
        const r = await B[k].get(u); if (r.status >= 400 || /Application error|Internal Server Error/.test(r.html)) bad.push(`${r.status} ${u}`);
        if (r.type.includes("text/html")) for (const h of link(B[k], /^\//)) { const clean = h.split("#")[0]!; if (clean && !seen.has(clean)) queue.push(clean); }
      }
      expect(bad, `${k}: ${[...seen].length} pages crawled`).toEqual([]); expect(seen.size).toBeGreaterThan(15);
    }
  });

  it("an invited visitor who is not signed in is taken through sign-up and straight back to the invitation (page link AND header button)", async () => {
    const p = new Browser(); await p.get(`/join?code=${CODE}`);
    expect(p.last.url).toContain("/login?next="); expect(p.text()).toContain("continue to your trip invitation");
    const foot = p.doc().querySelectorAll("main a").map(a => a.getAttribute("href") ?? "").find(h => h.startsWith("/signup"))!; await p.get(foot); expect(p.text()).toContain("You were invited to a trip");
    await p.submit(p.form({ field: "name" }), { name: "Priya", email: `priya.${run}@example.test`, password: PW });
    expect(p.last.url).toContain(`/join?code=${CODE}`); expect(p.text()).toContain("Goa Weekend"); expect(p.text()).toContain("Invited by Asha");
    await p.submit(p.form({ button: "Ask to join this trip" })); expect(p.text()).toContain("Request sent");
    // a visitor who clicks the header "Create account" button (no next in the link) still lands on the invitation: the destination is remembered
    const q = new Browser(); await q.get(`/join?code=${CODE}`); const head = q.doc().querySelectorAll("a").map(a => a.getAttribute("href") ?? "").find(h => h === "/signup")!; await q.get(head);
    await q.submit(q.form({ field: "name" }), { name: "Dev", email: `dev.${run}@example.test`, password: PW }); expect(q.last.url).toContain(`/join?code=${CODE}`); expect(q.text()).toContain("Invited by Asha");
    await B.asha.get(`/trips/${T}/members`); expect(B.asha.text()).toContain("Priya"); await B.asha.submit(B.asha.form({ button: "Decline" }), {}, { name: "decision", value: "reject" });
  });

  it("email confirmation and password reset complete through the callback route (PKCE)", async () => {
    const c = new Browser(); const email = `confirm.carol.${run}@example.test`;
    await c.get("/signup"); await c.submit(c.form({ field: "name" }), { name: "Carol", email, password: PW }); expect(c.text()).toContain("Check your email"); expect(c.text()).toContain(email);
    await c.get("/dashboard"); expect(c.last.url).toMatch(/\/login/);                                                      // not signed in until the link is used
    await c.get(`/auth/callback?code=${await mintCode(email)}&next=%2Fdashboard`); expect(c.last.url).toMatch(/\/dashboard$/); expect(c.text()).toContain("Welcome, Carol");
    const bad = new Browser(); await bad.get("/auth/callback?code=bogus"); expect(bad.last.url).toMatch(/\/login/); expect(bad.text()).toContain("invalid or has expired");
    await bad.get("/auth/callback?error=access_denied&error_code=otp_expired"); expect(bad.text()).toContain("invalid or has expired");
    const dup = new Browser(); await dup.get("/signup"); await dup.submit(dup.form({ field: "name" }), { name: "Asha 2", email: `asha.${run}@example.test`, password: PW }); expect(dup.text()).toContain("If this email can be used"); expect(dup.text()).not.toContain("already exists");
    const r = new Browser(); await r.get("/forgot-password"); await r.submit(r.form({ field: "email" }), { email: `ravi.${run}@example.test` }); expect(r.text()).toContain("reset link is on its way");
    const r2 = new Browser(); await r2.get("/forgot-password"); await r2.submit(r2.form({ field: "email" }), { email: `nobody.${run}@example.test` }); expect(r2.text()).toContain("reset link is on its way");   // same answer: no account enumeration
    await r.get(`/auth/callback?code=${await mintCode(`ravi.${run}@example.test`)}&next=%2Freset-password`); expect(r.last.url).toMatch(/\/reset-password$/); expect(r.text()).toContain("Choose a new password");
    await r.submit(r.form({ field: "password2" }), { password: "short", password2: "short" }); expect(r.text()).toContain("at least 8");
    await r.submit(r.form({ field: "password2" }), { password: "new-password-456", password2: "different-password" }); expect(r.text()).toContain("do not match");
    await r.submit(r.form({ field: "password2" }), { password: "new-password-456", password2: "new-password-456" }); expect(r.last.url).toMatch(/\/dashboard/); expect(r.text()).toContain("password was changed");
    const old = new Browser(); await old.get("/login"); await old.submit(old.form({ field: "email", button: "Sign in" }), { email: `ravi.${run}@example.test`, password: PW }); expect(old.text()).toContain("not correct");
    await old.submit(old.form({ field: "email", button: "Sign in" }), { email: `ravi.${run}@example.test`, password: "new-password-456" }); expect(old.last.url).toMatch(/\/dashboard$/);
    await B.ravi.get("/login"); await B.ravi.submit(B.ravi.form({ field: "email", button: "Sign in" }), { email: `ravi.${run}@example.test`, password: "new-password-456" });   // the change signed this older session out
    const anon = new Browser(); await anon.get("/reset-password"); expect(anon.last.url).toMatch(/\/login/);                // a reset page without a valid link is not available
  });

  it("security: open-redirect, bot trap, HTTPS redirect, headers, cookie flags", async () => {
    for (const evil of ["//evil.example/x", "https://evil.example", "/\\evil.example", "javascript:alert(1)"]) {
      const o = new Browser(); await o.get("/login?next=" + encodeURIComponent(evil)); await o.submit(o.form({ field: "email", button: "Sign in" }), { email: `asha.${run}@example.test`, password: PW });
      expect(new URL(o.last.url).origin, evil).toBe(BASE); expect(new URL(o.last.url).pathname, evil).toBe("/dashboard");
    }
    const hp = new Browser(); await hp.get("/signup"); await hp.submit(hp.form({ field: "name" }), { name: "Bot", email: `bot.${run}@example.test`, password: PW, company_website: "http://spam.example" });
    expect((await pool.query("select count(*)::int c from auth.users where email=$1", [`bot.${run}@example.test`])).rows[0].c).toBe(0);   // bots are ignored (and told nothing)
    const h = await fetch(BASE + "/", { redirect: "manual" }); expect(h.headers.get("x-content-type-options")).toBe("nosniff"); expect(h.headers.get("x-frame-options")).toBe("DENY"); expect(h.headers.get("referrer-policy")).toBeTruthy();
    expect(h.headers.get("strict-transport-security")).toContain("max-age="); expect(h.headers.get("x-powered-by")).toBeNull(); expect(h.headers.get("permissions-policy")).toContain("camera=()");
    const http = await fetch(BASE + "/login", { redirect: "manual", headers: { "x-forwarded-proto": "http", "x-forwarded-host": "tripsplit.example" } }); expect(http.status).toBe(308); expect(http.headers.get("location")).toMatch(/^https:\/\/tripsplit\.example/);
    expect((await fetch(BASE + "/login", { redirect: "manual", headers: { "x-forwarded-proto": "http" } })).status).toBe(200);   // local addresses are never forced to https
    const sc = new Browser(); await sc.get("/login"); await sc.submit(sc.form({ field: "email", button: "Sign in" }), { email: `asha.${run}@example.test`, password: PW });
    const auth = sc.cookieLog.filter(c => c.startsWith("sb-")); expect(auth.length).toBeGreaterThan(0); for (const c of auth) { expect(c).toMatch(/HttpOnly/i); expect(c).toMatch(/SameSite=lax/i); expect(c).toMatch(/Secure/i); }
  });

  it("public pages: landing content, metadata, legal pages, SEO files, icons, social image, custom 404; no invented numbers or testimonials", async () => {
    const v = new Browser(); await v.get("/"); expect(v.last.status).toBe(200); const doc = v.doc();
    expect(doc.querySelector("h1")!.text.trim()).toBe("Plan the trip together. Split the expenses fairly."); expect(v.text()).toContain("Keep track of group spending, manage personal expenses privately, and see exactly who owes whom. Spend less time calculating and more time enjoying your trip.");
    const ctas = doc.querySelectorAll("a").map(a => a.text.trim()); expect(ctas).toContain("Create Your Trip"); expect(ctas).toContain("Join a Trip"); expect(v.text()).toContain("Example, not real data");
    expect(doc.querySelector("title")!.text).toContain("TripSplit"); expect(doc.querySelector('meta[name="description"]')!.getAttribute("content")).toMatch(/group spending/); expect(doc.querySelector('link[rel="canonical"]')).toBeTruthy();
    expect(v.last.html).toMatch(/property="og:image"/); expect(v.last.html).toMatch(/name="twitter:card"/); expect(v.last.html).toMatch(/rel="icon"/); expect(v.last.html).toMatch(/rel="manifest"/);
    expect(v.last.html).not.toMatch(/testimonial|\u2605|★|\d[\d,]*\+? (users|travellers|trips)\b|rated \d|as seen on/i); expect(v.last.html).not.toMatch(/—/);                // no fake social proof, no em dashes in copy
    for (const f of ["Privacy policy", "Terms and conditions", "Contact"]) expect(ctas).toContain(f);
    for (const [path, h1] of [["/privacy", "Privacy policy"], ["/terms", "Terms and conditions"], ["/contact", "Contact"], ["/signup", "Create your account"], ["/login", "Welcome back"]] as const) { await v.get(path); expect(v.last.status, path).toBe(200); expect(v.doc().querySelector("h1")!.text.trim(), path).toBe(h1); expect(v.doc().querySelector("title")!.text, path).toContain("TripSplit"); }
    await v.get("/privacy"); expect(v.text()).toMatch(/only you/i); expect(v.text()).toMatch(/not the trip admin/i); expect(v.text()).toContain("no cookie consent banner");
    await v.get("/robots.txt"); expect(v.last.html).toContain("Sitemap:"); expect(v.last.html).toContain("Disallow: /trips"); await v.get("/sitemap.xml"); expect(v.last.html).toContain("/privacy"); expect(v.last.html).not.toContain("/trips");
    await v.get("/manifest.webmanifest"); expect(JSON.parse(v.last.html).name).toBe("TripSplit");
    await v.get("/icon.svg"); expect(v.last.type).toContain("image/svg"); await v.get("/apple-icon"); expect(v.last.type).toContain("image/png"); expect(v.last.buf.subarray(1, 4).toString()).toBe("PNG");
    await v.get("/opengraph-image"); expect(v.last.type).toContain("image/png"); expect(v.last.buf.length).toBeGreaterThan(2000); expect(v.last.buf.subarray(1, 4).toString()).toBe("PNG");
    await v.get("/definitely-not-a-page"); expect(v.last.status).toBe(404); expect(v.text()).toContain("We could not find that page");
    await B.asha.get(`/trips/${"1".repeat(8)}-1111-1111-1111-${"1".repeat(12)}`); expect(B.asha.last.status).toBe(404);
  });

  it("accessibility: automated axe-core scan (WCAG A/AA rules that do not need layout) of every page type, desktop HTML", async () => {
    const pages: [Browser, string][] = [[new Browser(), "/"], [new Browser(), "/login"], [new Browser(), "/signup"], [new Browser(), "/forgot-password"], [new Browser(), "/privacy"], [new Browser(), "/terms"], [new Browser(), "/contact"], [new Browser(), "/missing-page"],
      ...["/dashboard", "/trips", "/trips/new", `/join?code=${CODE}`, "/join", "/inbox", "/reminders", "/settings", `/trips/${T}`, `/trips/${T}/expenses`, `/trips/${T}/expenses/new`, `/trips/${T}/balances`, `/trips/${T}/settlements`, `/trips/${T}/members`, `/trips/${T}/settings`, `/trips/${T}/inbox`, `/trips/${T}/review`, `/trips/${T}/private`, `/trips/${T}/private/new`].map(p => [B.asha, p] as [Browser, string]),
      [B.ravi, `/trips/${T}/pay?to=${ids.Asha}`]];
    const found: string[] = [];
    for (const [b, path] of pages) {
      await b.get(path); if (!b.last.type.includes("html")) continue;
      const dom = new JSDOM(b.last.html, { runScripts: "outside-only", pretendToBeVisual: true }); dom.window.eval(axe.source);
      const res = await (dom.window as unknown as { axe: typeof axe }).axe.run(dom.window.document as unknown as Element, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] }, rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
      for (const vio of res.violations) found.push(`${path.split("?")[0]!.replace(T, ":trip")} -> ${vio.id}: ${vio.help} [${vio.nodes.map(n => n.target.join(" ")).slice(0, 2).join(" | ")}]`);
    }
    expect(found, found.join("\n")).toEqual([]);
  });

  it("brute-force protection: repeated failed sign-ins are slowed down (last, so it cannot affect other tests)", async () => {
    const rl = new Browser(); let limited = false;
    for (let i = 0; i < 22 && !limited; i++) { await rl.get("/login"); await rl.submit(rl.form({ field: "email", button: "Sign in" }), { email: `nobody${i}.${run}@example.test`, password: "wrong-password" }); limited = rl.text().includes("Too many attempts"); }
    expect(limited).toBe(true);
  });
});
