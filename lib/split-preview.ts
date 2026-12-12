import { computeSplits, type Method } from "@/src/lib/splits";
import { parseMinor, formatMinor } from "@/src/lib/money";
export type Person = { id: string; name: string; checked: boolean; value: string };
export type Preview = { rows: { id: string; name: string; share: number }[]; message?: undefined } | { rows?: undefined; message: string };
/** What each person would pay, computed with the SAME exact-money code the database uses. Shown while typing; the database re-checks on save. */
export function previewSplit(o: { amount: string; method: Method; people: Person[]; currency: string }): Preview {
  let total: number; try { total = parseMinor(o.amount); } catch { return { message: "Enter the total amount to see how it will be split." }; }
  const chosen = o.people.filter(p => p.checked); if (chosen.length === 0) return { message: "Tick at least one person who shares this expense." };
  const money = (n: number) => formatMinor(n, o.currency);
  try {
    if (o.method === "equal") return { rows: rowsOf(chosen, computeSplits(total, "equal", chosen.map(p => ({ userId: p.id })))) };
    if (o.method === "exact") {
      const vals: number[] = []; for (const p of chosen) { try { vals.push(parseMinor(p.value)); } catch { return { message: `Enter ${p.name}'s exact amount, or untick them.` }; } }
      const sum = vals.reduce((a, b) => a + b, 0);
      if (sum !== total) return { message: sum < total ? `${money(total - sum)} is still unassigned. The amounts must add up to ${money(total)}.` : `The amounts are ${money(sum - total)} too high. They must add up to ${money(total)}.` };
      return { rows: rowsOf(chosen, computeSplits(total, "exact", chosen.map((p, i) => ({ userId: p.id, value: vals[i] })))) };
    }
    if (o.method === "percentage") {
      const bps: number[] = []; for (const p of chosen) { if (!/^\d{1,3}(\.\d{1,2})?$/.test(p.value.trim())) return { message: `Enter ${p.name}'s percentage (for example 33.33), or untick them.` }; const [i = "", f = ""] = p.value.trim().split("."); const bp = Number(i + f.padEnd(2, "0")); if (bp <= 0) return { message: "A percentage must be above 0. Untick people who do not share the cost." }; bps.push(bp); }
      const sum = bps.reduce((a, b) => a + b, 0);
      if (sum !== 10000) return { message: `The percentages add up to ${(sum / 100).toFixed(2).replace(/\.?0+$/, "")}%. They must add up to 100%.` };
      return { rows: rowsOf(chosen, computeSplits(total, "percentage", chosen.map((p, i) => ({ userId: p.id, value: bps[i] })))) };
    }
    const ws: number[] = []; for (const p of chosen) { if (!/^\d{1,4}$/.test(p.value.trim()) || Number(p.value) < 1 || Number(p.value) > 1000) return { message: `Enter ${p.name}'s share as a whole number from 1 to 1000 (for example 2).` }; ws.push(Number(p.value)); }
    return { rows: rowsOf(chosen, computeSplits(total, "weight", chosen.map((p, i) => ({ userId: p.id, value: ws[i] })))) };
  } catch { return { message: "Check the amounts." }; }
}
const rowsOf = (people: Person[], shares: Record<string, number>) => people.map(p => ({ id: p.id, name: p.name, share: shares[p.id] ?? 0 }));
