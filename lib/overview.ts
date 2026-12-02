import { netConfirmed, type BalanceRow } from "@/lib/balances-data";
export type ExpenseLite = { amount_minor: number | string; category: string };
/** Shared expenses ONLY. Never pass private expenses to these helpers. */
export const sharedTotal = (rows: ExpenseLite[]) => rows.reduce((a, r) => a + Number(r.amount_minor), 0);
export function categoryTotals(rows: ExpenseLite[]): { category: string; total: number; pct: number }[] {
  const m = new Map<string, number>(); for (const r of rows) m.set(r.category, (m.get(r.category) ?? 0) + Number(r.amount_minor));
  const sum = sharedTotal(rows);
  return [...m.entries()].map(([category, total]) => ({ category, total, pct: sum ? Math.round((total * 100) / sum) : 0 })).sort((a, b) => b.total - a.total || (a.category < b.category ? -1 : 1));
}
/** Total still owed to members who are owed money (confirmed payments only). */
export const outstandingTotal = (rows: BalanceRow[]) => rows.reduce((a, r) => a + Math.max(0, netConfirmed(r)), 0);
export const ACTION_LABEL: Record<string, string> = {
  "expense.created": "added a shared expense", "expense.edited": "edited a shared expense", "expense.deleted": "deleted a shared expense",
  "settlement.submitted": "recorded a payment (pending)", "settlement.confirmed": "confirmed a payment", "settlement.rejected": "rejected a payment", "settlement.cancelled": "cancelled a payment",
  "member.approved": "approved a member", "member.rejected": "rejected a join request", "member.removed": "removed a member", "member.left": "left the trip" };
