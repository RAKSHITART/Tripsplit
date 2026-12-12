import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { categoryTotals, outstandingTotal, sharedTotal } from "../lib/overview";
import { sharedCsv } from "../lib/shared-csv";
import type { BalanceRow } from "../lib/balances-data";
const br = (u: string, paid: number, share: number): BalanceRow => ({ user_id: u, display_name: u, member_status: "approved", paid, share, sent_confirmed: 0, received_confirmed: 0, sent_pending: 0, received_pending: 0 });
describe("overview maths (shared data only)", () => {
  const ex = [{ amount_minor: 45050, category: "food" }, { amount_minor: "30000", category: "transport" }, { amount_minor: 4950, category: "food" }];
  it("totals and category shares", () => {
    expect(sharedTotal(ex)).toBe(80000);
    expect(categoryTotals(ex)).toEqual([{ category: "food", total: 50000, pct: 63 }, { category: "transport", total: 30000, pct: 38 }]);
    expect(categoryTotals([])).toEqual([]);
  });
  it("outstanding = sum of what creditors are still owed", () => expect(outstandingTotal([br("a", 100, 30), br("b", 0, 40), br("c", 0, 30)])).toBe(70));
});
describe("sharedCsv", () => {
  const row = { spent_at: "2026-10-24T12:00:00Z", title: "=cmd|' /C calc'!A0", category: "food", amount_minor: 45050, split_method: "equal", notes: "+SUM(1)", payer: { display_name: "@evil" },
    shared_expense_splits: [{ share_minor: 22525, profiles: { display_name: "-Bob" } }, { share_minor: 22525, profiles: null }] };
  it("neutralises formulas in every user-controlled cell and keeps decimals exact", () => {
    const csv = sharedCsv([row], "INR"); const line = csv.split("\r\n")[1]!;
    expect(line).toContain("'=cmd"); expect(line).toContain("'@evil"); expect(line).toContain("'+SUM(1)"); expect(line).toContain("450.50");
    expect(line).toContain("-Bob: 225.25; Traveller: 225.25");
  });
  it("header only when empty", () => expect(sharedCsv([], "INR").trim().split("\r\n")).toHaveLength(1));
});
describe("static guards on the app's database queries", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : []; });
  const files = [...walk("app"), ...walk("lib")];
  it("trip_members -> profiles embeds always name the foreign key (trip_members has TWO links to profiles; unhinted embeds return HTTP 300)", () => {
    for (const f of files) { const src = readFileSync(f, "utf8"); expect(/from\("trip_members"\)\s*\.select\("[^"]*profiles\(/.test(src), f).toBe(false); }
  });
  it("shared_expenses -> profiles embeds name the foreign key (payer_id / created_by)", () => {
    for (const f of files) { const src = readFileSync(f, "utf8"); expect(/from\("shared_expenses"\)\s*\.select\("[^"]*(?<![!\w])payer:profiles\(/.test(src), f).toBe(false); }
  });
  it("only private pages (and the owner-filtered review page) may query private_expenses; the service-role key is never referenced", () => {
    const allowed = (f: string) => /[\\/]private[\\/]|private-|[\\/]review[\\/]page\.tsx$/.test(f);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      if (/private_expenses/.test(src)) { expect(allowed(f), `${f} must not read private_expenses`).toBe(true); expect(/eq\("owner_id", user\.id\)/.test(src) || /private-csv|private-form/.test(f), `${f} must filter by owner`).toBe(true); }
      expect(/service_role/i.test(src), f).toBe(false);
    }
  });
});
