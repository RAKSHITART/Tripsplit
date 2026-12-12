import { csvRow } from "@/src/lib/csv";
import { minorToDecimalString } from "@/src/lib/money";
export type PrivateRow = { spent_at: string; title: string; category: string; amount_minor: number | string; notes: string | null };
/** Owner-only export. Text cells are formula-injection safe (csvRow). Built only from rows the caller's own RLS-checked query returned. */
export function privateCsv(rows: PrivateRow[], currency: string): string {
  const head = csvRow(["Date", "Title", "Category", `Amount (${currency})`, "Notes"]);
  return "\uFEFF" + [head, ...rows.map(r => csvRow([r.spent_at.slice(0, 10), r.title, r.category, minorToDecimalString(Number(r.amount_minor)), r.notes ?? ""]))].join("\r\n") + "\r\n";
}
