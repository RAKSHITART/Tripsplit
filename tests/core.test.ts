import { describe, it, expect } from "vitest";
import { computeSplits } from "../src/lib/splits";
import { computeNet, suggestTransfers, type ExpenseRec } from "../src/lib/balances";
import { parseMinor, minorToDecimalString } from "../src/lib/money";
import { buildUpiUri, isValidUpiId } from "../src/lib/upi";
import { csvText, csvRow } from "../src/lib/csv";
import { findLikelyDuplicates } from "../src/lib/duplicates";

const P = (...ids: string[]) => ids.map(userId => ({ userId }));
describe("money", () => {
  it("parses exactly", () => { expect(parseMinor("10.5")).toBe(1050); expect(parseMinor("0.07")).toBe(7); });
  it("rejects bad input", () => { for (const s of ["", "-1", "1.234", "abc", "0", "1e5"]) expect(() => parseMinor(s)).toThrow(); });
  it("formats", () => expect(minorToDecimalString(5)).toBe("0.05"));
});
describe("splits", () => {
  it("equal with rounding sums exactly, deterministic", () => {
    expect(computeSplits(100, "equal", P("c", "a", "b"))).toEqual({ a: 34, b: 33, c: 33 });
  });
  it("exact must match total", () => {
    expect(() => computeSplits(100, "exact", [{ userId: "a", value: 60 }, { userId: "b", value: 30 }])).toThrow();
    expect(computeSplits(100, "exact", [{ userId: "a", value: 60 }, { userId: "b", value: 40 }])).toEqual({ a: 60, b: 40 });
  });
  it("percentage (bp) must total 100%", () => {
    expect(() => computeSplits(100, "percentage", [{ userId: "a", value: 5000 }, { userId: "b", value: 4000 }])).toThrow();
    const r = computeSplits(10001, "percentage", [{ userId: "a", value: 3333 }, { userId: "b", value: 3333 }, { userId: "c", value: 3334 }]);
    expect(Object.values(r).reduce((a, b) => a + b, 0)).toBe(10001);
  });
  it("weights", () => expect(computeSplits(900000, "weight", [{ userId: "a", value: 2 }, { userId: "b", value: 1 }])).toEqual({ a: 600000, b: 300000 }));
  it("rejects invalid", () => {
    expect(() => computeSplits(0, "equal", P("a"))).toThrow();
    expect(() => computeSplits(10.5, "equal", P("a"))).toThrow();
    expect(() => computeSplits(10, "equal", [])).toThrow();
    expect(() => computeSplits(10, "equal", P("a", "a"))).toThrow();
    expect(() => computeSplits(10, "weight", [{ userId: "a", value: 0 }])).toThrow();
  });
});
describe("balances & settlement (fixture: 4 members, unequal, subset, partial repayment)", () => {
  const e: ExpenseRec[] = [
    { id: "e1", payers: { A: 100000 }, splits: computeSplits(100000, "equal", P("A", "B", "C", "D")) },
    { id: "e2", payers: { B: 30000 }, splits: computeSplits(30000, "equal", P("A", "B", "C")) },
    { id: "e3", payers: { C: 900000 }, splits: computeSplits(900000, "weight", [{ userId: "A", value: 2 }, { userId: "B", value: 1 }, { userId: "C", value: 1 }, { userId: "D", value: 2 }]) },
    { id: "e4", payers: { D: 10001 }, splits: computeSplits(10001, "equal", P("A", "B")) }, // payer not a participant
  ];
  const net = computeNet(e, [{ from: "B", to: "A", amount: 20000 }]);
  it("nets", () => expect(net).toEqual({ A: -260001, B: -140000, C: 715000, D: -314999 }));
  it("sums to zero", () => expect(Object.values(net).reduce((a, b) => a + b, 0)).toBe(0));
  it("transfers settle everyone to zero", () => {
    const t = suggestTransfers(net);
    expect(t.length).toBeLessThanOrEqual(3);
    const after = { ...net };
    for (const x of t) { after[x.from]! += x.amount; after[x.to]! -= x.amount; }
    expect(Object.values(after).every(v => v === 0)).toBe(true);
    expect(suggestTransfers(net)).toEqual(t); // deterministic
  });
  it("rejects inconsistent expense and bad repayment", () => {
    expect(() => computeNet([{ id: "x", payers: { A: 10 }, splits: { A: 9 } }], [])).toThrow();
    expect(() => computeNet([], [{ from: "A", to: "A", amount: 5 }])).toThrow();
  });
});
describe("UPI", () => {
  it("encodes and prefills", () => {
    const u = buildUpiUri({ pa: "ravi.k@okhdfc", pn: "Ravi & Co", amountMinor: 12345, note: "Goa trip #1" });
    expect(u).toBe("upi://pay?pa=ravi.k%40okhdfc&pn=Ravi%20%26%20Co&am=123.45&cu=INR&tn=Goa%20trip%20%231");
  });
  it("rejects missing/invalid id and non-INR", () => {
    expect(() => buildUpiUri({ pa: "", pn: "x", amountMinor: 100 })).toThrow();
    expect(isValidUpiId("a b@upi")).toBe(false);
    expect(() => buildUpiUri({ pa: "ab@upi", pn: "x", amountMinor: 100, currency: "USD" })).toThrow();
  });
});
describe("CSV", () => {
  it("neutralises formulas", () => { for (const s of ["=1+1", "+1", "-1", "@SUM(A1)"]) expect(csvText(s).startsWith("'")).toBe(true); });
  it("quotes", () => expect(csvRow(['a,"b"', 5])).toBe('"a,""b""",5'));
});
describe("duplicates", () => {
  const ex = [{ title: "Dinner", amountMinor: 5000, payerId: "A", at: new Date("2026-01-01T19:00:00Z") }];
  it("flags similar", () => expect(findLikelyDuplicates({ title: "dinner ", amountMinor: 5000, payerId: "B", at: new Date("2026-01-01T20:00:00Z") }, ex)).toHaveLength(1));
  it("ignores different amount", () => expect(findLikelyDuplicates({ title: "Dinner", amountMinor: 5001, payerId: "A", at: ex[0]!.at }, ex)).toHaveLength(0));
});

describe("transfer minimisation", () => {
  const settle = (net: Record<string, number>) => { const t = suggestTransfers(net); const after = { ...net }; for (const x of t) { after[x.from]! += x.amount; after[x.to]! -= x.amount; } return { t, after }; };
  it("exact matches are paired first: 3 transfers where plain greedy needs 5", () => {
    const { t, after } = settle({ a: -30, b: -20, c: -20, d: 40, e: 30 });
    expect(t).toHaveLength(3); expect(Object.values(after).every(v => v === 0)).toBe(true);
    expect(t.find(x => x.from === "a")).toMatchObject({ to: "e", amount: 30 });
  });
  it("random balanced groups: always settles to zero with <= (people-1) transfers, deterministically, never paying yourself", () => {
    let seed = 7; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (let k = 0; k < 500; k++) {
      const n = 2 + Math.floor(r() * 8); const net: Record<string, number> = {}; let sum = 0;
      for (let i = 0; i < n - 1; i++) { const v = Math.floor(r() * 20001) - 10000; net["u" + i] = v; sum += v; }
      net["u" + (n - 1)] = -sum;
      const { t, after } = settle(net);
      expect(Object.values(after).every(v => v === 0)).toBe(true);
      expect(t.length).toBeLessThanOrEqual(Math.max(0, Object.values(net).filter(v => v !== 0).length - 1));
      expect(t.every(x => x.amount > 0 && x.from !== x.to)).toBe(true);
      expect(suggestTransfers(net)).toEqual(t);
    }
  });
  it("already settled -> no transfers", () => expect(suggestTransfers({ a: 0, b: 0 })).toEqual([]));
});
