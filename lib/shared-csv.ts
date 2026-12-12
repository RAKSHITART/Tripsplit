import { csvRow } from "@/src/lib/csv";
import { minorToDecimalString } from "@/src/lib/money";
export type SharedRow = { spent_at: string; title: string; category: string; amount_minor: number | string; split_method: string; notes: string | null;
  payer: { display_name: string } | null; shared_expense_splits: { share_minor: number | string; profiles: { display_name: string } | null }[] };
/** Shared expenses only (callers query shared_expenses under RLS). Every text cell is formula-injection safe. */
export function sharedCsv(rows: SharedRow[], currency: string): string {
  const head = csvRow(["Date", "Title", "Category", `Amount (${currency})`, "Paid by", "Split method", "Shares", "Notes"]);
  const body = rows.map(r => csvRow([r.spent_at.slice(0, 10), r.title, r.category, minorToDecimalString(Number(r.amount_minor)), r.payer?.display_name ?? "",
    r.split_method, r.shared_expense_splits.map(s => `${s.profiles?.display_name ?? "Traveller"}: ${minorToDecimalString(Number(s.share_minor))}`).join("; "), r.notes ?? ""]));
  return "\uFEFF" + [head, ...body].join("\r\n") + "\r\n";
}
