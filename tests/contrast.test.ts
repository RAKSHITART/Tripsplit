import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
// WCAG 2.x contrast of the design tokens in app/globals.css (light theme and dark theme). Text needs 4.5:1.
const css = readFileSync("app/globals.css", "utf8");
const block = (re: RegExp) => { const m = css.match(re)!; return Object.fromEntries([...m[1]!.matchAll(/--([a-z-]+):(#[0-9a-fA-F]{6})/g)].map(x => [x[1]!, x[2]!])) as Record<string, string>; };
const light = block(/:root\{([^}]*)\}/), dark = block(/prefers-color-scheme:dark\)\{:root\{([^}]*)\}/);
const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
const PAIRS: [string, string][] = [["ink", "bg"], ["ink", "surface"], ["muted", "bg"], ["muted", "surface"], ["brand-ink", "brand"], ["link", "surface"], ["link", "bg"], ["accent", "surface"], ["ok", "surface"], ["warn", "surface"], ["bad", "surface"], ["ink", "soft"], ["brand", "soft"], ["muted", "soft"]];
describe("colour contrast (WCAG AA)", () => {
  for (const [name, t] of [["light", light], ["dark", dark]] as const) it(`${name} theme: every text pair is at least 4.5:1`, () => {
    for (const [fg, bg] of PAIRS) { expect(t[fg], `${fg} defined`).toBeTruthy(); expect(ratio(t[fg]!, t[bg]!), `${name}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5); }
  });
  it("tokens are all defined in both themes", () => { for (const k of Object.keys(light)) expect(dark[k], k).toBeTruthy(); });
});
