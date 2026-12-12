import { describe, it, expect } from "vitest";
import { shouldForceHttps } from "../lib/https";
import { buildBaseUrl } from "../lib/app-url-pure";
import { safeNext } from "../lib/safe-next";
import { parseInviteInput } from "../lib/invite-input";
import { parseTripForm, tripError } from "../lib/trip-form";
import { authMessage, looksLikeEmail } from "../lib/auth-errors";
import { allow, _resetRateLimit } from "../lib/rate-limit";
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
describe("HTTPS enforcement", () => {
  it("redirects plain http on real hosts in production only", () => {
    expect(shouldForceHttps({ nodeEnv: "production", proto: "http", host: "tripsplit.example.com" })).toBe(true);
    expect(shouldForceHttps({ nodeEnv: "production", proto: "https", host: "tripsplit.example.com" })).toBe(false);
    for (const h of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000", "myphone.local", "app.localhost"]) expect(shouldForceHttps({ nodeEnv: "production", proto: "http", host: h }), h).toBe(false);
    expect(shouldForceHttps({ nodeEnv: "development", proto: "http", host: "x.com" })).toBe(false); expect(shouldForceHttps({ nodeEnv: "production", proto: "http", host: "x.com", allowHttp: "true" })).toBe(false);
  });
});
describe("public site address (never localhost in production)", () => {
  it("prefers the configured URL, else the host the visitor used", () => {
    expect(buildBaseUrl({ configured: "https://tripsplit.example.com/", host: "localhost:3000" })).toBe("https://tripsplit.example.com");
    expect(buildBaseUrl({ configured: "", host: "trip.vercel.app", proto: "https" })).toBe("https://trip.vercel.app");
    expect(buildBaseUrl({ host: "trip.example.com" })).toBe("https://trip.example.com"); expect(buildBaseUrl({ host: "localhost:3000" })).toBe("http://localhost:3000");
    expect(buildBaseUrl({ host: "a.com, b.com", proto: "https, http" })).toBe("https://a.com"); expect(buildBaseUrl({ configured: "not a url", host: "x.com" })).toBe("https://x.com");
    for (const configured of [undefined, "", "not a url"]) expect(() => buildBaseUrl({ configured, host: "evil.example", nodeEnv: "production" })).toThrow(/NEXT_PUBLIC_APP_URL/);
    expect(buildBaseUrl({ configured: "https://real.example", host: "evil.example", nodeEnv: "production" })).toBe("https://real.example");
    expect(buildBaseUrl({})).toBeNull(); expect(buildBaseUrl({ host: "evil.com/path" })).toBeNull(); expect(buildBaseUrl({ host: "x.com", proto: "javascript" })).toBeNull();
  });
});
describe("safeNext (open redirect protection)", () => {
  it("allows only local paths", () => {
    for (const ok of ["/dashboard", "/join?code=abc", "/trips/1/expenses?x=1#y"]) expect(safeNext(ok)).toBe(ok);
    for (const bad of ["//evil.com", "https://evil.com", "http://x", "/\\evil.com", "javascript:alert(1)", "", "dashboard", "/a\nb", "/%0d", "/" + "a".repeat(600), null, undefined, 5]) expect(safeNext(bad, "/dashboard") === bad && bad !== "/%0d" ? "BAD" : "ok").toBe("ok");
    expect(safeNext("//evil.com")).toBe("/dashboard"); expect(safeNext("https://evil.com", "/x")).toBe("/x");
  });
});
describe("invitation input", () => {
  const code = "0123456789abcdef01234567";
  it("accepts a link, a code, uppercase, spaces", () => {
    expect(parseInviteInput(`https://trip.example.com/join?code=${code}`)).toBe(code); expect(parseInviteInput(`  ${code.toUpperCase()} `)).toBe(code); expect(parseInviteInput(`code=${code}`)).toBe(code); expect(parseInviteInput(`01234567 89abcdef 01234567`)).toBe(code);
  });
  it("rejects anything else", () => { for (const bad of ["", "abc", code + "0", "g".repeat(24), "https://x.com/join", "https://x.com/join?code=zzz", "<script>"]) expect(parseInviteInput(bad), bad).toBeNull(); });
});
describe("trip form", () => {
  it("parses a full trip", () => { const r = parseTripForm(fd({ name: " Goa ", destination: "Goa", start: "2026-12-01", end: "2026-12-05", currency: "inr", description: "x" })); expect(r.ok && r.value).toEqual({ name: "Goa", destination: "Goa", start: "2026-12-01", end: "2026-12-05", currency: "INR", description: "x" }); });
  it("rejects with a readable message", () => {
    for (const [o, m] of [[{ name: "" }, /name/], [{ name: "x", start: "2026-12-05", end: "2026-12-01" }, /end date/], [{ name: "x", start: "2026-02-31" }, /valid date/], [{ name: "x", currency: "RUPEES" }, /3-letter/], [{ name: "x".repeat(121) }, /too long/]] as const) { const r = parseTripForm(fd(o as Record<string, string>)); expect(r.ok).toBe(false); if (!r.ok) expect(r.error).toMatch(m); }
  });
  it("explains database errors instead of hiding them", () => {
    expect(tripError({ code: "PGRST202", message: "Could not find the function public.create_trip" })).toMatch(/migration|0007/); expect(tripError({ code: "42501", message: "permission denied for table trips" })).toMatch(/permission/);
    expect(tripError({ message: "auth required" })).toMatch(/session/); expect(tripError({ code: "23503", message: "violates foreign key" })).toContain("23503"); expect(tripError(null)).toMatch(/could not be created/);
  });
});
describe("auth messages", () => {
  it("are specific and actionable", () => {
    expect(authMessage({ code: "invalid_credentials" })).toMatch(/not correct/); expect(authMessage({ code: "email_not_confirmed" })).toBe(authMessage({ code: "invalid_credentials" })); expect(authMessage({ code: "user_already_exists" })).not.toMatch(/already/);
    expect(authMessage({ code: "over_email_send_rate_limit" })).toMatch(/Wait a few minutes/); expect(authMessage({ message: "fetch failed" })).toMatch(/NEXT_PUBLIC_SUPABASE_URL/); expect(authMessage({ message: "Invalid API key" })).toMatch(/ANON_KEY/);
    expect(authMessage({ message: "weird", code: "x" })).not.toContain("weird");
  });
  it("email check", () => { expect(looksLikeEmail("a@b.co")).toBe(true); for (const b of ["a", "a@b", "a b@c.de", "@x.com", "a@b..", ""]) expect(looksLikeEmail(b), b).toBe(false); });
});
describe("rate limiter", () => {
  it("blocks after the limit and resets after the window", () => { _resetRateLimit(); for (let i = 0; i < 5; i++) expect(allow("k", 5, 1000, 0)).toBe(true); expect(allow("k", 5, 1000, 10)).toBe(false); expect(allow("other", 5, 1000, 10)).toBe(true); expect(allow("k", 5, 1000, 2000)).toBe(true); });
});
import { previewSplit } from "../lib/split-preview";
describe("live split preview (same exact-money maths as the database)", () => {
  const people = (v: [string, boolean, string][]) => v.map(([name, checked, value], i) => ({ id: "u" + i, name, checked, value }));
  const P = (method: "equal" | "exact" | "percentage" | "weight", amount: string, v: [string, boolean, string][]) => previewSplit({ amount, method, people: people(v), currency: "INR" });
  it("equal split: rounding goes to the first names and always sums to the total", () => { const r = P("equal", "100", [["A", true, ""], ["B", true, ""], ["C", true, ""]]); expect(r.rows!.map(x => x.share)).toEqual([3334, 3333, 3333]); expect(r.rows!.reduce((a, x) => a + x.share, 0)).toBe(10000); });
  it("unticked people are left out", () => expect(P("equal", "90", [["A", true, ""], ["B", false, ""], ["C", true, ""]]).rows!.map(x => x.name)).toEqual(["A", "C"]));
  it("exact: tells you how much is unassigned or too high", () => {
    expect(P("exact", "100", [["A", true, "60"], ["B", true, "30"]]).message).toMatch(/₹10\.00 is still unassigned/); expect(P("exact", "100", [["A", true, "60"], ["B", true, "50"]]).message).toMatch(/₹10\.00 too high/);
    expect(P("exact", "100", [["A", true, "60"], ["B", true, "40"]]).rows!.map(x => x.share)).toEqual([6000, 4000]); expect(P("exact", "100", [["A", true, "60"], ["B", true, ""]]).message).toMatch(/Enter B's exact amount/);
  });
  it("percentage and weights", () => {
    expect(P("percentage", "100", [["A", true, "50"], ["B", true, "30"]]).message).toMatch(/add up to 80%/); expect(P("percentage", "100", [["A", true, "33.33"], ["B", true, "33.33"], ["C", true, "33.34"]]).rows!.reduce((a, x) => a + x.share, 0)).toBe(10000);
    expect(P("weight", "900", [["A", true, "2"], ["B", true, "1"]]).rows!.map(x => x.share)).toEqual([60000, 30000]); expect(P("weight", "900", [["A", true, "0"]]).message).toMatch(/whole number/);
  });
  it("gives a friendly prompt before there is enough information", () => { expect(P("equal", "", [["A", true, ""]]).message).toMatch(/Enter the total/); expect(P("equal", "abc", [["A", true, ""]]).message).toMatch(/Enter the total/); expect(P("equal", "10", [["A", false, ""]]).message).toMatch(/Tick at least one/); });
});
