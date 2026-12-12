/**
 * Model: net = paid - assigned shares + repayments sent - repayments received.
 * Positive => should receive; negative => owes. Shared expenses only (private never enters).
 * Callers pass only non-deleted expenses and CONFIRMED repayments.
 */
export interface ExpenseRec { id: string; payers: Record<string, number>; splits: Record<string, number> }
export interface Repayment { from: string; to: string; amount: number }
export interface Transfer { from: string; to: string; amount: number; explanation: string }
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

export function computeNet(expenses: ExpenseRec[], repayments: Repayment[]): Record<string, number> {
  const net: Record<string, number> = {};
  const add = (u: string, n: number) => { net[u] = (net[u] ?? 0) + n; };
  for (const e of expenses) {
    if (sum(e.payers) !== sum(e.splits)) throw new Error(`Expense ${e.id}: paid total != split total`);
    for (const [u, a] of Object.entries(e.payers)) add(u, a);
    for (const [u, a] of Object.entries(e.splits)) add(u, -a);
  }
  for (const r of repayments) {
    if (!Number.isSafeInteger(r.amount) || r.amount <= 0 || r.from === r.to) throw new Error("Invalid repayment");
    add(r.from, r.amount); add(r.to, -r.amount);
  }
  return net;
}

/** Deterministic. Exact matches first, then greedy (largest debtor -> largest creditor, ties by id). Always <= n-1 transfers; finding the true minimum is NP-hard, so this is 'as few as practical'. */
export function suggestTransfers(net: Record<string, number>): Transfer[] {
  if (Object.values(net).some(v => !Number.isSafeInteger(v))) throw new Error("Balances must be integers (minor units)");
  if (Object.values(net).reduce((a, b) => a + b, 0) !== 0) throw new Error("Balances do not sum to zero");
  const cmp = (a: [string, number], b: [string, number]) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : 1);
  const debt = Object.entries(net).filter(([, v]) => v < 0).map(([k, v]) => [k, -v] as [string, number]).sort(cmp);
  const cred = Object.entries(net).filter(([, v]) => v > 0).sort(cmp);
  const out: Transfer[] = [];
  const why = (f: string, t: string) => `${f} paid less than their share; ${t} paid more than their share.`;
  // Pass 1: a debtor whose debt equals a creditor's credit settles with ONE transfer (removes two people at once).
  for (const d of [...debt]) {
    const i = cred.findIndex(c => c[1] === d[1]);
    if (i < 0) continue;
    const c = cred[i] as [string, number];
    out.push({ from: d[0], to: c[0], amount: d[1], explanation: why(d[0], c[0]) });
    cred.splice(i, 1); debt.splice(debt.indexOf(d), 1);
  }
  // Pass 2: largest debtor pays largest creditor. Guarantees at most (remaining people - 1) transfers.
  while (debt.length && cred.length) {
    const d = debt[0] as [string, number], c = cred[0] as [string, number];
    const amt = Math.min(d[1], c[1]);
    out.push({ from: d[0], to: c[0], amount: amt, explanation: why(d[0], c[0]) });
    d[1] -= amt; c[1] -= amt;
    if (d[1] === 0) debt.shift();
    if (c[1] === 0) cred.shift();
    debt.sort(cmp); cred.sort(cmp);
  }
  return out;
}
