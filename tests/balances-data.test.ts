import { describe, it, expect } from "vitest";
import { netConfirmed, netWithPending, suggestionsFor, maxPayable, signLabel, type BalanceRow } from "../lib/balances-data";
const row = (u: string, paid: number, share: number, sc = 0, rc = 0, sp = 0, rp = 0): BalanceRow => ({ user_id: u, display_name: u, member_status: "approved", paid, share, sent_confirmed: sc, received_confirmed: rc, sent_pending: sp, received_pending: rp });
// Same fixture as the database tests (hand-calculated): A -240001, B -160000, C +715000, D -314999
const rows = [row("A", 100000, 340001), row("B", 30000, 190000), row("C", 900000, 185000), row("D", 10001, 325000)];
describe("balances view maths", () => {
  it("net = paid - share (+ confirmed sent - received); pending is separate", () => {
    expect(rows.map(netConfirmed)).toEqual([-240001, -160000, 715000, -314999]);
    const r2 = [...rows.slice(0, 1), row("B", 30000, 190000, 20000, 0, 5000), row("C", 900000, 185000, 0, 20000, 0, 5000), rows[3]!];
    expect([netConfirmed(r2[1]!), netWithPending(r2[1]!), netConfirmed(r2[2]!), netWithPending(r2[2]!)]).toEqual([-140000, -135000, 695000, 690000]);
  });
  it("suggestions settle everyone and reflect pending payments (no double suggestion)", () => {
    const t = suggestionsFor(rows); expect(t.reduce((a, x) => a + x.amount, 0)).toBe(715000); expect(t.every(x => x.to === "C")).toBe(true);
    const pending = rows.map(r => (r.user_id === "D" ? row("D", 10001, 325000, 0, 0, 314999) : r.user_id === "C" ? row("C", 900000, 185000, 0, 0, 0, 314999) : r));
    expect(suggestionsFor(pending).some(x => x.from === "D")).toBe(false);
  });
  it("maxPayable is the smaller of what I owe and what they are owed; zero otherwise", () => {
    expect(maxPayable(rows, "B", "C")).toBe(160000); expect(maxPayable(rows, "B", "A")).toBe(0); expect(maxPayable(rows, "C", "B")).toBe(0); expect(maxPayable(rows, "B", "nobody")).toBe(0);
  });
  it("text labels do not rely on colour", () => { expect([signLabel(5), signLabel(-5), signLabel(0)]).toEqual(["gets back", "owes", "settled up"]); });
});
