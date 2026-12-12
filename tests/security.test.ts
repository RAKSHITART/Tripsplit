import { describe, it, expect, vi, afterEach } from "vitest";
import { clientIp, hit, forget, _resetRateLimit } from "../lib/rate-limit";
import { checkImage } from "../lib/receipt";
import { buildCsp } from "../lib/csp";
import { mfaGuardedFetch } from "../lib/mfa";
import { pngBytes } from "./e2e/driver";

const H = (o: Record<string, string>) => new Headers(o);
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); _resetRateLimit(); });

describe("client IP and rate limit", () => {
  it("ignores what the visitor typed on the left of X-Forwarded-For, and x-real-ip outside Vercel", () => {
    vi.stubEnv("VERCEL", "");
    expect(clientIp(H({ "x-forwarded-for": "6.6.6.6, 203.0.113.9", "x-real-ip": "7.7.7.7" }))).toBe("203.0.113.9");
    expect(clientIp(H({}))).toBe("local");
    vi.stubEnv("VERCEL", "1");
    expect(clientIp(H({ "x-forwarded-for": "6.6.6.6", "x-real-ip": "203.0.113.9" }))).toBe("203.0.113.9");
  });
  it("uses the shared store when configured, and memory when it is missing or down", async () => {
    vi.stubEnv("RATE_LIMIT_REST_URL", "https://kv.example"); vi.stubEnv("RATE_LIMIT_REST_TOKEN", "t");
    let n = 0;
    const f = vi.fn(async () => new Response(JSON.stringify([{ result: "OK" }, { result: ++n }])));
    vi.stubGlobal("fetch", f);
    expect([await hit("a", 2, 1000), await hit("a", 2, 1000), await hit("a", 2, 1000)]).toEqual([true, true, false]);
    expect(f).toHaveBeenCalledWith("https://kv.example/pipeline", expect.objectContaining({ method: "POST" }));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect([await hit("b", 1, 1000), await hit("b", 1, 1000)]).toEqual([true, false]);
    await forget("b"); expect(await hit("b", 1, 1000)).toBe(true);
  });
});

describe("receipt structure check", () => {
  const png = pngBytes();
  const seg = (m: number, data: number[]) => [0xff, m, 0, data.length + 2, ...data];
  const exif = (orientation: number) => seg(0xe1, [...Buffer.from("Exif\0\0"), 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0, ...Buffer.from("GPS-SECRET")]);
  const jpeg = Uint8Array.from([0xff, 0xd8, ...exif(6), ...seg(0xfe, [...Buffer.from("comment")]), ...seg(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]), ...seg(0xda, [1, 1, 0, 0, 63, 0]), 0x12, 0xff, 0x00, 0x34, 0xff, 0xd9]);
  const webp = Uint8Array.from([...Buffer.from("RIFF"), 14, 0, 0, 0, ...Buffer.from("WEBPVP8 "), 1, 0, 0, 0, 1, 0]);
  const html = [...Buffer.from("<html><script>alert(1)</script></html>")];
  const latin = (b: Uint8Array) => Buffer.from(b).toString("latin1");
  it("accepts complete PNG, JPEG and WebP", () => {
    expect(checkImage(png)?.kind.ext).toBe("png"); expect(checkImage(jpeg)?.kind.ext).toBe("jpg"); expect(checkImage(webp)?.kind.ext).toBe("webp");
  });
  it("rejects a PNG header followed by HTML, HTML appended to a PNG, and truncated files", () => {
    expect(checkImage(Uint8Array.from([...png.slice(0, 8), ...html]))).toBeNull();
    expect(checkImage(Uint8Array.from([...png, ...html]))).toBeNull();
    for (const b of [png, jpeg, webp]) expect(checkImage(b.slice(0, -2))).toBeNull();
    expect(checkImage(Uint8Array.from([0xff, 0xd8, 0xff, ...html, 0xff, 0xd9]))).toBeNull();
  });
  it("strips EXIF/GPS, comments and trailing data from JPEG but keeps the orientation", () => {
    const out = checkImage(Uint8Array.from([...jpeg, ...html]))!.bytes;
    expect(latin(out)).not.toMatch(/GPS-SECRET|comment|<html>/);
    expect(latin(out)).toContain("Exif"); expect(out[31]).toBe(6);
    expect(checkImage(out)?.bytes).toEqual(out);
  });
});

describe("CSP and MFA guard", () => {
  it("has the required directives and no eval in production", () => {
    const c = buildCsp("abc", "https://x.supabase.co/rest");
    expect(c).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic';"); expect(c).toContain("connect-src 'self' https://x.supabase.co;"); expect(c).not.toContain("unsafe-eval");
  });
  it("blocks data and storage calls from a password-only session of an enrolled user", async () => {
    const jwt = (aal: string) => `Bearer x.${Buffer.from(JSON.stringify({ sub: "u", aal })).toString("base64url")}.y`;
    let factors = [{ id: "f", status: "verified", factor_type: "totp" }];
    const f = mfaGuardedFetch("https://s.example", (async (u: RequestInfo | URL) => new Response(JSON.stringify(String(u).includes("/auth/v1/user") ? { factors } : {}))) as typeof fetch);
    const call = async (path: string, aal: string) => (await f("https://s.example" + path, { headers: { authorization: jwt(aal) } })).status;
    expect(await call("/rest/v1/trips", "aal1")).toBe(403); expect(await call("/storage/v1/object/a/b", "aal1")).toBe(403);
    expect(await call("/rest/v1/trips", "aal2")).toBe(200);
    factors = []; const g = mfaGuardedFetch("https://s.example", (async () => new Response(JSON.stringify({ factors }))) as typeof fetch);
    expect((await g("https://s.example/rest/v1/trips", { headers: { authorization: jwt("aal1") } })).status).toBe(200);
  });
});
