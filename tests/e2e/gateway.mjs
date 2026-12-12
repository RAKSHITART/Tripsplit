// TEST-ONLY mini "Supabase": /auth/v1 (password auth, JWT), /rest/v1 (proxy to PostgREST) and /storage/v1 (object API whose access control is the
// REAL storage.objects RLS policies in Postgres). Lets the real Next.js app run end to end locally. It is NOT Supabase and proves nothing about it.
import http from "node:http";
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import pg from "pg";
const { DATABASE_URL, PGRST_URL, JWT_SECRET, PORT = "54321", SERVICE_KEY = "test-service-key" } = process.env;
const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 10 });
await pool.query(`create table if not exists auth.gateway_users(id uuid primary key references auth.users on delete cascade, email text unique not null, pw text not null)`);
await pool.query(`create table if not exists storage.gateway_blobs(bucket_id text, name text, mime text, data bytea, primary key(bucket_id,name))`);
const b64 = o => Buffer.from(typeof o === "string" || Buffer.isBuffer(o) ? o : JSON.stringify(o)).toString("base64url");
const sign = (p) => { const h = b64({ alg: "HS256", typ: "JWT" }), body = b64(p); return `${h}.${body}.${createHmac("sha256", JWT_SECRET).update(`${h}.${body}`).digest("base64url")}`; };
function verify(tok) { try { const [h, p, s] = tok.split("."); const ok = createHmac("sha256", JWT_SECRET).update(`${h}.${p}`).digest("base64url"); if (s.length !== ok.length || !timingSafeEqual(Buffer.from(s), Buffer.from(ok))) return null; const c = JSON.parse(Buffer.from(p, "base64url")); return c.exp > Date.now() / 1000 ? c : null; } catch { return null; } }
const hash = pw => { const salt = randomBytes(16); return salt.toString("hex") + ":" + scryptSync(pw, salt, 32).toString("hex"); };
const check = (pw, st) => { const [s, h] = st.split(":"); return timingSafeEqual(scryptSync(pw, Buffer.from(s, "hex"), 32), Buffer.from(h, "hex")); };
const refresh = new Map();      // refresh token -> { uid, sid, aal }
const sessions = new Map();     // session id -> user id (removed = signed out)
const factors = new Map();      // factor id -> { id, user_id, status, secret, friendly_name }
const factorsOf = uid => [...factors.values()].filter(f => f.user_id === uid).map(f => ({ id: f.id, factor_type: "totp", status: f.status, friendly_name: f.friendly_name }));
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function totp(secret, step) {
  let bits = ""; for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2))); const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(msg).digest(), o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
const challenges = new Map();   // user id -> PKCE code_challenge (set at signup / recover)
const codes = new Map();        // one-time auth codes (what the email link carries)
async function session(u, aal = "aal1", sid = randomUUID()) {
  const now = Math.floor(Date.now() / 1000), exp = now + 3600;
  const user = { id: u.id, aud: "authenticated", role: "authenticated", email: u.email, user_metadata: u.raw_user_meta_data ?? {}, app_metadata: { provider: "email" }, created_at: new Date().toISOString(), factors: factorsOf(u.id) };
  const rt = randomBytes(12).toString("hex"); refresh.set(rt, { uid: u.id, sid, aal }); sessions.set(sid, u.id);
  return { access_token: sign({ sub: u.id, email: u.email, role: "authenticated", aud: "authenticated", iat: now, exp, session_id: sid, aal }), token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: rt, user };
}
async function createUser(email, password, meta) {
  const id = randomUUID();
  await pool.query("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)", [id, email, JSON.stringify(meta ?? {})]);
  await pool.query("insert into auth.gateway_users(id,email,pw) values($1,$2,$3)", [id, email, hash(password)]);
  return { id, email, raw_user_meta_data: meta ?? {} };
}
const send = (res, code, body, headers = {}) => { const isBuf = Buffer.isBuffer(body); res.writeHead(code, { "content-type": isBuf ? "application/octet-stream" : "application/json", ...headers }); res.end(isBuf ? body : body === undefined ? "" : JSON.stringify(body)); };
const readBody = req => new Promise(r => { const c = []; req.on("data", d => c.push(d)); req.on("end", () => r(Buffer.concat(c))); });
async function asUser(uid, fn) {   // run SQL exactly as PostgREST/Supabase storage would: role authenticated + JWT claims => RLS applies
  const c = await pool.connect();
  try { await c.query("begin"); await c.query("set local role authenticated"); await c.query("select set_config('request.jwt.claims',$1,true), set_config('request.jwt.claim.sub',$2,true)", [JSON.stringify({ sub: uid, role: "authenticated" }), uid]); const r = await fn(c); await c.query("commit"); return r; }
  catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
}
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x"), path = url.pathname, body = await readBody(req);
    const bearer = (req.headers.authorization ?? "").replace(/^Bearer /i, ""); const claims = bearer ? verify(bearer) : null;
    if (path === "/auth/v1/signup" && req.method === "POST") {
      const { email, password, data } = JSON.parse(body.toString() || "{}");
      if (!email || !password || password.length < 8) return send(res, 422, { code: 422, error_code: "weak_password", msg: "Password should be at least 8 characters." });
      if ((await pool.query("select 1 from auth.gateway_users where email=$1", [email])).rowCount) return send(res, 422, { code: 422, error_code: "user_already_exists", msg: "User already registered" });
      const u = await createUser(email, password, data); const jb = JSON.parse(body.toString() || "{}"); if (jb.code_challenge) challenges.set(u.id, jb.code_challenge);
      if (email.startsWith("confirm.")) return send(res, 200, { id: u.id, aud: "authenticated", role: "", email, identities: [{ id: u.id, provider: "email" }], user_metadata: data ?? {}, created_at: new Date().toISOString() });   // no session until the link is clicked
      return send(res, 200, await session(u));
    }
    if (path === "/auth/v1/recover" && req.method === "POST") {
      const jb = JSON.parse(body.toString() || "{}"); const r = (await pool.query("select id from auth.gateway_users where email=$1", [jb.email])).rows[0]; if (r && jb.code_challenge) challenges.set(r.id, jb.code_challenge);
      return send(res, 200, {});
    }
    if (path === "/test/code" && req.method === "POST") {   // TEST ONLY: stands in for "the user clicked the link in the email"
      const jb = JSON.parse(body.toString() || "{}"); const r = (await pool.query("select id from auth.gateway_users where email=$1", [jb.email])).rows[0]; if (!r) return send(res, 404, { msg: "no such user" });
      const c = randomBytes(10).toString("hex"); codes.set(c, r.id); return send(res, 200, { code: c });
    }
    if (path === "/auth/v1/token" && req.method === "POST") {
      const j = JSON.parse(body.toString() || "{}"), gt = url.searchParams.get("grant_type");
      if (gt === "password") {
        const r = (await pool.query("select u.id, u.email, u.raw_user_meta_data, g.pw from auth.users u join auth.gateway_users g on g.id=u.id where g.email=$1", [j.email])).rows[0];
        if (!r || !check(j.password ?? "", r.pw)) return send(res, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
        return send(res, 200, await session(r));
      }
      if (gt === "pkce") {
        const id = codes.get(j.auth_code); const want = challenges.get(id ?? "");
        const got = createHash("sha256").update(j.code_verifier ?? "").digest("base64url");
        if (!id || !want || want !== got) return send(res, 400, { code: 400, error_code: "flow_state_not_found", msg: "invalid flow state, no valid flow state found" });
        codes.delete(j.auth_code); const r = (await pool.query("select id,email,raw_user_meta_data from auth.users where id=$1", [id])).rows[0]; return send(res, 200, await session(r));
      }
      if (gt === "refresh_token") { const t = refresh.get(j.refresh_token); if (!t || !sessions.has(t.sid)) return send(res, 400, { code: 400, msg: "Invalid Refresh Token" }); refresh.delete(j.refresh_token); const r = (await pool.query("select id,email,raw_user_meta_data from auth.users where id=$1", [t.uid])).rows[0]; return send(res, 200, await session(r, t.aal, t.sid)); }
      return send(res, 400, { msg: "unsupported grant_type" });
    }
    if (path === "/auth/v1/user" && req.method === "GET") {
      if (!claims || !sessions.has(claims.session_id)) return send(res, 401, { code: 401, msg: "invalid JWT" });
      const r = (await pool.query("select id,email,raw_user_meta_data from auth.users where id=$1", [claims.sub])).rows[0]; if (!r) return send(res, 401, { code: 401, msg: "user not found" });
      return send(res, 200, { id: r.id, aud: "authenticated", role: "authenticated", email: r.email, user_metadata: r.raw_user_meta_data, app_metadata: { provider: "email" }, factors: factorsOf(r.id) });
    }
    if (path === "/auth/v1/user" && req.method === "PUT") {
      if (!claims) return send(res, 401, { code: 401, msg: "invalid JWT" });
      const jb = JSON.parse(body.toString() || "{}"); if (!jb.password || jb.password.length < 8) return send(res, 422, { code: 422, error_code: "weak_password", msg: "Password should be at least 8 characters." });
      await pool.query("update auth.gateway_users set pw=$2 where id=$1", [claims.sub, hash(jb.password)]);
      const r = (await pool.query("select id,email,raw_user_meta_data from auth.users where id=$1", [claims.sub])).rows[0]; return send(res, 200, { id: r.id, email: r.email, user_metadata: r.raw_user_meta_data });
    }
    if (path === "/auth/v1/logout") {   // only scope=others is emulated; other scopes leave sessions alone
      if (claims && url.searchParams.get("scope") === "others") for (const [sid, uid] of sessions) if (uid === claims.sub && sid !== claims.session_id) sessions.delete(sid);
      return send(res, 204);
    }
    const fm = path.match(/^\/auth\/v1\/factors(?:\/([^/]+)(?:\/(challenge|verify))?)?$/);
    if (fm) {
      if (!claims || !sessions.has(claims.session_id)) return send(res, 401, { code: 401, msg: "invalid JWT" });
      const j = JSON.parse(body.toString() || "{}"), [, id, step] = fm, f = factors.get(id);
      const hasVerified = factorsOf(claims.sub).some(x => x.status === "verified"), low = hasVerified && claims.aal !== "aal2";
      const deny = () => send(res, 403, { code: 403, error_code: "insufficient_aal", msg: "AAL2 required" });
      if (!id && req.method === "POST") {
        if (low) return deny();
        const fid = randomUUID(), secret = [...randomBytes(32)].map(b => B32[b % 32]).join("");
        factors.set(fid, { id: fid, user_id: claims.sub, status: "unverified", secret, friendly_name: j.friendly_name });
        return send(res, 200, { id: fid, type: "totp", friendly_name: j.friendly_name, totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'></svg>", secret, uri: "otpauth://totp/TripSplit?secret=" + secret } });
      }
      if (!f || f.user_id !== claims.sub) return send(res, 404, { code: 404, msg: "factor not found" });
      if (step === "challenge") return send(res, 200, { id: randomUUID(), type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 });
      if (step === "verify") {
        const now = Math.floor(Date.now() / 30000);
        if (![now - 1, now, now + 1].some(t => totp(f.secret, t) === j.code)) return send(res, 422, { code: 422, error_code: "mfa_verification_failed", msg: "Invalid TOTP code entered" });
        f.status = "verified"; const r = (await pool.query("select id,email,raw_user_meta_data from auth.users where id=$1", [claims.sub])).rows[0];
        return send(res, 200, await session(r, "aal2", claims.session_id));
      }
      if (req.method === "DELETE") { if (f.status === "verified" && claims.aal !== "aal2") return deny(); factors.delete(id); return send(res, 200, { id }); }
    }
    if (path === "/auth/v1/admin/users" && req.method === "POST") {   // used only by the demo seed script
      if (req.headers.apikey !== SERVICE_KEY) return send(res, 401, { msg: "bad key" });
      const j = JSON.parse(body.toString());
      if ((await pool.query("select 1 from auth.gateway_users where email=$1", [j.email])).rowCount) return send(res, 422, { code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" });
      const u = await createUser(j.email, j.password, j.user_metadata); return send(res, 200, { id: u.id, email: u.email });
    }
    if (path.startsWith("/rest/v1/")) {
      const headers = {}; for (const k of ["authorization", "content-type", "prefer", "range", "range-unit", "accept", "accept-profile", "content-profile"]) if (req.headers[k]) headers[k] = req.headers[k];
      const up = await fetch(PGRST_URL + path.slice("/rest/v1".length) + url.search, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
      const out = Buffer.from(await up.arrayBuffer()); const h = {}; for (const k of ["content-type", "content-range"]) if (up.headers.get(k)) h[k] = up.headers.get(k);
      res.writeHead(up.status, h); return res.end(req.method === "HEAD" ? undefined : out);
    }
    const so = path.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)(?:\/(.+))?$/);
    if (so) {
      if (!claims) return send(res, 400, { statusCode: "400", error: "Unauthorized", message: "invalid JWT" });
      const [, bucket, name] = so, objName = name ? decodeURIComponent(name) : null;
      if (req.method === "POST" && objName) {
        const mime = req.headers["content-type"] ?? "application/octet-stream";
        try { await asUser(claims.sub, c => c.query("insert into storage.objects(bucket_id,name) values($1,$2)", [bucket, objName])); }
        catch (e) { return e.code === "23505" ? send(res, 409, { statusCode: "409", error: "Duplicate", message: "The resource already exists" }) : send(res, 403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" }); }
        await pool.query("insert into storage.gateway_blobs values($1,$2,$3,$4)", [bucket, objName, mime, body]); return send(res, 200, { Key: `${bucket}/${objName}` });
      }
      if (req.method === "GET" && objName) {
        const r = await asUser(claims.sub, c => c.query("select name from storage.objects where bucket_id=$1 and name=$2", [bucket, objName]));
        if (!r.rowCount) return send(res, 404, { statusCode: "404", error: "not_found", message: "Object not found" });
        const b = (await pool.query("select mime,data from storage.gateway_blobs where bucket_id=$1 and name=$2", [bucket, objName])).rows[0];
        res.writeHead(200, { "content-type": b?.mime ?? "application/octet-stream" }); return res.end(b?.data ?? Buffer.alloc(0));
      }
      if (req.method === "DELETE" && !objName) {
        const names = JSON.parse(body.toString()).prefixes ?? [];
        const r = await asUser(claims.sub, c => c.query("delete from storage.objects where bucket_id=$1 and name = any($2) returning name", [bucket, names]));
        await pool.query("delete from storage.gateway_blobs where bucket_id=$1 and name = any($2)", [bucket, r.rows.map(x => x.name)]);
        return send(res, 200, r.rows.map(x => ({ name: x.name, bucket_id: bucket })));
      }
    }
    send(res, 404, { message: "gateway: not found " + path });
  } catch (e) { console.error("gateway error", e); send(res, 500, { message: String(e) }); }
}).listen(Number(PORT), "127.0.0.1", () => console.log("gateway on", PORT));
