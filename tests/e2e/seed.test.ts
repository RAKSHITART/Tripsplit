import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { Pool } from "pg";
const d = process.env.TRIPSPLIT_E2E ? describe : describe.skip;
const env = { ...process.env, SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_ANON_KEY: "anon-placeholder", SUPABASE_SERVICE_ROLE_KEY: "test-service-key" };
const seed = (e: Record<string, string | undefined>) => spawnSync("node", ["scripts/seed-demo.mjs"], { env: e as NodeJS.ProcessEnv, encoding: "utf8" });
d("demo seed", () => {
  it("is disabled by default and in production unless explicitly allowed", () => {
    expect(seed({ ...env, ALLOW_DEMO_SEED: undefined }).status).toBe(1);
    const p = seed({ ...env, ALLOW_DEMO_SEED: "true", NODE_ENV: "production" }); expect(p.status).toBe(1); expect(p.stderr).toContain("production");
  });
  it("creates 4 fictional users, one trip with realistic data; is idempotent; admin sees only her own private data", async () => {
    const r = seed({ ...env, ALLOW_DEMO_SEED: "true" }); expect(r.status, r.stderr + r.stdout).toBe(0); expect(r.stdout).toContain("Privacy self-check passed");
    const r2 = seed({ ...env, ALLOW_DEMO_SEED: "true" }); expect(r2.status, r2.stderr + r2.stdout).toBe(0); expect(r2.stdout).toContain("already exists");
    const pool = new Pool({ connectionString: process.env.TRIPSPLIT_E2E_DB ?? "postgres://postgres:pw@localhost:5432/tripsplit_e2e" });
    const q = async (sql: string) => (await pool.query(sql)).rows[0].c as number;
    expect(await q("select count(*)::int c from auth.users where email like '%.demo@example.test'")).toBe(4);
    expect(await q("select count(*)::int c from trips where name='Goa Weekend (demo)'")).toBe(1);
    expect(await q("select count(*)::int c from shared_expenses e join trips t on t.id=e.trip_id where t.name='Goa Weekend (demo)'")).toBe(5);
    expect(await q("select count(*)::int c from trip_members m join trips t on t.id=m.trip_id where t.name='Goa Weekend (demo)' and m.status='pending'")).toBe(1);
    expect(await q("select count(*)::int c from private_expenses where title like '%(demo private)'")).toBe(3);
    expect(await q("select count(*)::int c from settlements where status='submitted' and idempotency_key='demo-payment-0001'")).toBe(1);
    await pool.end();
  });
});
