#!/usr/bin/env node
// Demo data: FICTIONAL users, one trip, unequal splits, a subset expense, a pending payment, private expenses and an inbox draft.
// Safety: disabled unless ALLOW_DEMO_SEED=true, and refuses NODE_ENV=production unless ALLOW_DEMO_SEED_IN_PRODUCTION=true.
// The service-role key is used ONLY by this script to create the demo accounts. Never put it in .env.local or in the app.
//   ALLOW_DEMO_SEED=true SUPABASE_URL=https://xxxx.supabase.co SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed-demo.mjs
const { ALLOW_DEMO_SEED, ALLOW_DEMO_SEED_IN_PRODUCTION, NODE_ENV, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, DEMO_PASSWORD = "demo-password-123" } = process.env;
const die = m => { console.error("seed-demo: " + m); process.exit(1); };
if (ALLOW_DEMO_SEED !== "true") die("disabled. Set ALLOW_DEMO_SEED=true to create fictional demo data.");
if (NODE_ENV === "production" && ALLOW_DEMO_SEED_IN_PRODUCTION !== "true") die("refusing to seed with NODE_ENV=production (set ALLOW_DEMO_SEED_IN_PRODUCTION=true only if you really mean it).");
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) die("set SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.");
const J = { "content-type": "application/json" };
async function call(method, path, { token, body, headers = {} } = {}) {
  const r = await fetch(SUPABASE_URL + path, { method, headers: { ...J, apikey: SUPABASE_ANON_KEY, ...(token ? { authorization: "Bearer " + token } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* non-JSON */ } return { ok: r.ok, status: r.status, json: j };
}
const rpc = async (token, fn, args) => { const r = await call("POST", `/rest/v1/rpc/${fn}`, { token, body: args }); if (!r.ok) die(`${fn} failed: ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
const people = [["Asha Demo", "asha.demo@example.test"], ["Ravi Demo", "ravi.demo@example.test"], ["Meera Demo", "meera.demo@example.test"], ["Kabir Demo", "kabir.demo@example.test"]];
const tokens = {}, ids = {};
for (const [name, email] of people) {
  const c = await fetch(SUPABASE_URL + "/auth/v1/admin/users", { method: "POST", headers: { ...J, apikey: SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + SUPABASE_SERVICE_ROLE_KEY }, body: JSON.stringify({ email, password: DEMO_PASSWORD, email_confirm: true, user_metadata: { display_name: name } }) });
  if (!c.ok && c.status !== 422) die(`could not create ${email}: ${c.status}`);          // 422 = already exists (fine)
  const s = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password: DEMO_PASSWORD } });
  if (!s.ok) die(`could not sign in ${email}`); tokens[name.split(" ")[0]] = s.json.access_token; ids[name.split(" ")[0]] = s.json.user.id;
}
const { Asha, Ravi, Meera, Kabir } = tokens;
const existing = await call("GET", "/rest/v1/trips?select=id&name=eq.Goa%20Weekend%20(demo)", { token: Asha });
if (existing.json?.length) { console.log("Demo trip already exists - nothing to do."); } else {
  const T = await rpc(Asha, "create_trip", { p_name: "Goa Weekend (demo)", p_dest: "Goa", p_currency: "INR" });
  const code = await rpc(Asha, "get_invite_code", { p_trip: T });
  for (const t of [Ravi, Meera, Kabir]) await rpc(t, "request_join", { p_code: code });
  for (const u of ["Ravi", "Meera"]) await rpc(Asha, "decide_member", { p_trip: T, p_user: ids[u], p_approve: true });   // Kabir stays pending on purpose
  const add = (tok, title, amt, cat, method, payer, parts) => rpc(tok, "add_shared_expense", { p_trip: T, p_title: title, p_amount: amt, p_category: cat, p_method: method, p_payer: ids[payer], p_spent_at: null, p_notes: null, p_parts: parts.map(([n, v]) => ({ user_id: ids[n], ...(v === undefined ? {} : { value: v }) })) });
  await add(Ravi, "Beach shack dinner", 320000, "food", "equal", "Ravi", [["Asha"], ["Ravi"], ["Meera"]]);
  await add(Asha, "Hotel (2 nights)", 900000, "accommodation", "weight", "Asha", [["Asha", 2], ["Ravi", 1], ["Meera", 1]]);
  await add(Meera, "Airport taxi", 60000, "transport", "equal", "Meera", [["Asha"], ["Ravi"]]);
  await add(Asha, "Scooter rental", 150000, "transport", "exact", "Asha", [["Asha", 60000], ["Meera", 90000]]);
  await add(Ravi, "Snacks & chai", 45000, "food", "percentage", "Ravi", [["Ravi", 5000], ["Asha", 3000], ["Meera", 2000]]);
  await call("PATCH", `/rest/v1/profiles?id=eq.${ids.Asha}`, { token: Asha, body: { upi_id: "asha.demo@okhdfc" } });
  await rpc(Ravi, "record_payment", { p_trip: T, p_to: ids.Asha, p_amount: 15000, p_key: "demo-payment-0001", p_paid_on: null, p_method: "upi", p_note: "demo: waiting for Asha to confirm" });
  for (const [tok, title, amt] of [[Asha, "Gift for family (demo private)", 210000], [Ravi, "Souvenirs (demo private)", 180000], [Meera, "Spa day (demo private)", 350000]])
    await call("POST", "/rest/v1/private_expenses", { token: tok, body: { trip_id: T, title, amount_minor: amt, category: "shopping" }, headers: { prefer: "return=minimal" } });
  await call("POST", "/rest/v1/expense_drafts", { token: Meera, body: { trip_id: T, title: "Auto ride (forgot to add)", amount_minor: 15000, category: "transport", intended: "shared" }, headers: { prefer: "return=minimal" } });
  console.log("Demo trip created.");
}
// Self-check: the admin must see ONLY her own private expenses.
const mine = await call("GET", "/rest/v1/private_expenses?select=title", { token: Asha });
if (!mine.ok || mine.json.some(r => !r.title.startsWith("Gift for family"))) die("PRIVACY SELF-CHECK FAILED: the admin can see someone else's private expense!");
console.log("Privacy self-check passed (admin sees only her own private expenses).");
console.log(`\nSign in at your app with any of these (password: ${DEMO_PASSWORD}):\n  asha.demo@example.test (admin)\n  ravi.demo@example.test\n  meera.demo@example.test\n  kabir.demo@example.test (join request still pending)`);
