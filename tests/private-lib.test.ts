import { describe, it, expect } from "vitest";
import { sniffImage } from "../lib/receipt";
import { parsePrivateForm } from "../lib/private-form";
import { privateCsv } from "../lib/private-csv";
import { snapshot } from "../lib/form-state";
const fd = (o: Record<string, string | undefined>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) if (v !== undefined) f.set(k, v); return f; };
describe("receipt sniffing (by bytes, not by name or MIME)", () => {
  const pad = (a: number[]) => Uint8Array.from([...a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  it("accepts jpeg, png, webp", () => {
    expect(sniffImage(pad([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    expect(sniffImage(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.ext).toBe("png");
    expect(sniffImage(Uint8Array.from([...Buffer.from("RIFF"), 1, 2, 3, 4, ...Buffer.from("WEBPVP8 ")]))?.ext).toBe("webp");
  });
  it("rejects html/svg/pdf/exe disguised as images, and empty or tiny input", () => {
    for (const s of ["<html><script>alert(1)</script>", "<svg xmlns='http://www.w3.org/2000/svg'>", "%PDF-1.7 ........", "MZ\x90\x00 executable.."]) expect(sniffImage(Uint8Array.from(Buffer.from(s)))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull(); expect(sniffImage(Uint8Array.from([0xff, 0xd8]))).toBeNull();
    expect(sniffImage(Uint8Array.from([...Buffer.from("RIFF"), 1, 2, 3, 4, ...Buffer.from("WAVEfmt ")]))).toBeNull();
  });
});
describe("parsePrivateForm", () => {
  const ok = { title: "Souvenir", amount: "250.5", category: "shopping", date: "2026-10-24" };
  it("parses to minor units", () => { const r = parsePrivateForm(fd(ok)); expect(r.ok && r.value.amountMinor).toBe(25050); });
  it("rejects bad input", () => {
    for (const o of [{ ...ok, amount: "0" }, { ...ok, amount: "1.234" }, { ...ok, title: "" }, { ...ok, category: "x" }, { ...ok, date: "yesterday" }, { ...ok, notes: "n".repeat(2001) }]) expect(parsePrivateForm(fd(o)).ok).toBe(false);
  });
});
describe("privateCsv", () => {
  it("is formula-injection safe, quotes properly and uses decimal amounts", () => {
    const csv = privateCsv([{ spent_at: "2026-10-24T12:00:00Z", title: "=HYPERLINK(\"http://evil\")", category: "food", amount_minor: 45050, notes: "a,b\nc" }], "INR");
    expect(csv).toContain("'=HYPERLINK"); expect(csv).toContain("450.50"); expect(csv).toContain('"a,b\nc"'); expect(csv.split("\r\n")[0]).toContain("Amount (INR)");
  });
  it("contains only the rows it is given (no hidden shared data)", () => { expect(privateCsv([], "INR").trim().split("\r\n")).toHaveLength(1); });
});
describe("snapshot keeps text fields only (files are never echoed back)", () => {
  it("drops File values", () => { const f = new FormData(); f.set("title", "x"); f.set("receipt", new File(["abc"], "r.png")); expect(snapshot(f)).toEqual({ title: "x" }); });
});
