export type Method = "equal" | "exact" | "percentage" | "weight";
export interface Part { userId: string; value?: number }
/**
 * Rounding strategy: largest-remainder. Each share = floor(total*w/W); leftover
 * minor units go to the largest fractional remainders, ties broken by userId asc.
 * Shares always sum EXACTLY to total. Percentages are integer basis points (10000 = 100%).
 * Exact splits get NO tolerance: they must sum to the total.
 */
export function computeSplits(total: number, method: Method, parts: Part[]): Record<string, number> {
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error("Total must be a positive integer (minor units)");
  if (parts.length === 0) throw new Error("At least one participant required");
  if (new Set(parts.map(p => p.userId)).size !== parts.length) throw new Error("Duplicate participant");
  const vals = parts.map(p => p.value);
  const ints = () => vals.map(v => { if (v === undefined || !Number.isSafeInteger(v) || v < 0) throw new Error("Invalid split value"); return v; });
  if (method === "exact") {
    const v = ints();
    if (v.reduce((a, b) => a + b, 0) !== total) throw new Error("Exact shares must add up to the total");
    return Object.fromEntries(parts.map((p, i) => [p.userId, v[i] as number]));
  }
  let w: number[];
  if (method === "equal") w = parts.map(() => 1);
  else if (method === "percentage") {
    w = ints();
    if (w.reduce((a, b) => a + b, 0) !== 10000) throw new Error("Percentages must total 100%");
  } else {
    w = ints();
    if (w.some(x => x <= 0)) throw new Error("Weights must be positive");
  }
  const W = w.reduce((a, b) => a + b, 0);
  const T = BigInt(total), BW = BigInt(W);
  const rows = parts.map((p, i) => {
    const num = T * BigInt(w[i] as number);
    return { id: p.userId, base: Number(num / BW), rem: num % BW };
  });
  let left = total - rows.reduce((a, r) => a + r.base, 0);
  const order = [...rows].sort((a, b) => (a.rem === b.rem ? (a.id < b.id ? -1 : 1) : a.rem > b.rem ? -1 : 1));
  for (const r of order) { if (left <= 0) break; r.base += 1; left -= 1; }
  return Object.fromEntries(rows.map(r => [r.id, r.base]));
}
