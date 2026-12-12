import { describe, it, expect } from "vitest";
import { buildUpiUri } from "../src/lib/upi";
import { csvText } from "../src/lib/csv";
import { suggestTransfers } from "../src/lib/balances";
import { parseMinor } from "../src/lib/money";

describe("audit regressions", () => {
  it("UPI: truncating a name/note in the middle of an emoji must not throw or emit a lone surrogate", () => {
    const u = buildUpiUri({ pa: "ravi@okhdfc", pn: "a".repeat(49) + "😀", amountMinor: 100, note: "b".repeat(79) + "😀" });
    expect(u).toMatch(/^upi:\/\/pay\?pa=ravi%40okhdfc&pn=a{49}/);
    expect(() => decodeURIComponent(u.slice(u.indexOf("pn=")))).not.toThrow();
  });
  it("UPI: refuses a zero/negative/fractional amount (no empty-amount payment links)", () => {
    for (const a of [0, -1, 10.5, NaN]) expect(() => buildUpiUri({ pa: "ab@upi", pn: "x", amountMinor: a })).toThrow();
  });
  it("UPI: parameter injection through the VPA is impossible", () => {
    for (const pa of ["a@upi&am=1", "a@upi?x=1", "a@upi#", "a b@upi", "a@upi\n"]) expect(() => buildUpiUri({ pa, pn: "x", amountMinor: 100 })).toThrow();
  });
  it("UPI: user-controlled name/note are encoded (&, =, #, newline, unicode)", () => {
    const u = buildUpiUri({ pa: "ab@upi", pn: "A&B=C", amountMinor: 100, note: "x\ny#z" });
    expect(u).toContain("pn=A%26B%3DC"); expect(u).toContain("tn=x%0Ay%23z"); expect(u.split("&")).toHaveLength(5);
  });
  it("CSV: formula prefixes are neutralised even after leading whitespace", () => {
    for (const s of ["=1+1", " =1+1", "  +cmd", "\t=1", "\r=1", "-2+3", "@SUM(1)", " @x"]) expect(csvText(s).replace(/^"/, "").startsWith("'") || csvText(s).startsWith("\"'")).toBe(true);
  });
  it("settlement: non-integer or non-finite balances are rejected", () => {
    expect(() => suggestTransfers({ a: 0.5, b: -0.5 })).toThrow();
    expect(() => suggestTransfers({ a: NaN, b: 0 })).toThrow();
  });
  it("money: locale-formatted or exponent input is rejected", () => {
    for (const s of ["1,000", "1_000", "１２", "1e2", "0x10", "٣"]) expect(() => parseMinor(s)).toThrow();
  });
});
