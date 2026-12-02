export interface Cand { title: string; amountMinor: number; payerId: string; at: Date }
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** Warn-only signals: same amount+payer within 6h, or same amount+title within 24h. */
export function findLikelyDuplicates<T extends Cand>(c: Cand, existing: T[]): T[] {
  return existing.filter(e => {
    if (e.amountMinor !== c.amountMinor) return false;
    const dt = Math.abs(e.at.getTime() - c.at.getTime());
    return (e.payerId === c.payerId && dt <= 6 * 36e5) || (norm(e.title) === norm(c.title) && dt <= 24 * 36e5);
  });
}
